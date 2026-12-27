import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const urlFor = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const client = urlFor(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const api = await import(urlFor(compile('../src/features/surveys/api.ts').replace("'../../api/client'", JSON.stringify(client))))
const v3WorkflowUrl = urlFor(compile('../src/features/surveys/v3Workflow.ts'))
const workflow = await import(urlFor(compile('../src/features/surveys/workflow.ts').replace("'../../api/client'", JSON.stringify(client)).replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const navigation = await import(urlFor(compile('../src/features/auth/navigation.ts')))
const storage = await import(urlFor(compile('../src/features/auth/authStorage.ts')))
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('System Manager system sessions are accepted without tenant and routed separately', () => {
  for (const system_role of ['SYSTEM_MANAGER', ['SYSTEM_MANAGER'], ['SYSTEM_MANAGER', 'SYSTEM_ADMIN']]) {
    const token = `header.${Buffer.from(JSON.stringify({ system_role })).toString('base64url')}.signature`
    const session = storage.toAuthSession({ email: 'manager@example.test', fullName: 'Manager', phone: null, session: { accessToken: token, expiresAt: '2099-01-01T00:00:00Z', tenant: null }, tenantSelection: null })
    assert.equal(session.role, Array.isArray(system_role) && system_role.includes('SYSTEM_ADMIN') ? 'SYSTEM_ADMIN' : 'SYSTEM_MANAGER')
    assert.equal(session.tenant, null)
  }
  assert.equal(navigation.loginDestination('SYSTEM_MANAGER', '/farms'), '/manager')
  assert.equal(navigation.loginDestination('SYSTEM_MANAGER', '/system/users'), '/manager')
  assert.equal(navigation.loginDestination('SYSTEM_MANAGER', '/manager/account'), '/manager/account')
  assert.equal(navigation.loginDestination('OWNER', '/manager'), '/dashboard')
  assert.equal(navigation.loginDestination('OWNER', '//example.test'), '/dashboard')
  assert.equal(navigation.loginDestination('SYSTEM_ADMIN', '/system/managers'), '/system/managers')
})

test('eligible Managers require active and available, without a qualification field', () => {
  const manager = { status: 'ACTIVE', availability: 'AVAILABLE' }
  assert.equal(workflow.isEligibleManager(manager), true)
  for (const changes of [{ status: 'SUSPENDED' }, { availability: 'UNAVAILABLE' }]) assert.equal(workflow.isEligibleManager({ ...manager, ...changes }), false)
})

test('Manager directory filters and detail preserve server version, paging and cancellation', async () => {
  const controller = new AbortController()
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(url)
    assert.equal(parsed.pathname, '/api/system/managers')
    assert.equal(parsed.searchParams.get('pageNumber'), '3')
    assert.equal(parsed.searchParams.get('status'), 'ACTIVE')
    assert.equal(parsed.searchParams.has('qualificationStatus'), false)
    assert.equal(parsed.searchParams.has('availability'), false)
    assert.equal(options.signal, controller.signal)
    assert.equal(options.headers.Authorization, 'Bearer admin')
    return Response.json({ items: [{ id: 'manager', version: 23 }], totalCount: 41 })
  }
  assert.equal((await api.getManagers('admin', 3, { status: 'ACTIVE', availability: '' }, controller.signal)).items[0].version, 23)
  globalThis.fetch = async (url, options) => { assert.equal(url, 'http://test.local/api/system/managers/m%2F1'); assert.equal(options.signal, controller.signal); return Response.json({ version: 24 }) }
  assert.equal((await api.getManager('admin', 'm/1', controller.signal)).version, 24)
})

test('Manager mutations use stable string enums, reviewed version and correct methods', async () => {
  const calls = [
    [() => api.inviteManager('admin', 'manager@example.test'), '/api/system/managers/invitations', 'POST', { email: 'manager@example.test' }],
    [() => api.createManager('admin', 'user'), '/api/system/managers', 'POST', { userId: 'user' }],
    [() => api.changeManagerState('admin', 'm/id', 'activate', { reason: 'Verified', expectedVersion: 18 }), '/api/system/managers/m%2Fid/activate', 'PUT', { reason: 'Verified', expectedVersion: 18 }],
    [() => api.changeManagerState('admin', 'm/id', 'suspend', { reason: 'Paused', expectedVersion: 19 }), '/api/system/managers/m%2Fid/suspend', 'PUT', { reason: 'Paused', expectedVersion: 19 }],
    [() => api.changeManagerAvailability('admin', 'm', { availability: 'AVAILABLE', reason: 'Ready', expectedVersion: 20 }), '/api/system/managers/m/availability', 'PUT', { availability: 'AVAILABLE', reason: 'Ready', expectedVersion: 20 }],
  ]
  for (const [run, path, method, body] of calls) {
    globalThis.fetch = async (url, options) => { assert.equal(url, `http://test.local${path}`); assert.equal(options.method, method); assert.equal(options.headers.Authorization, 'Bearer admin'); assert.deepEqual(JSON.parse(options.body), body); return Response.json({ version: 22 }) }
    await run()
  }
})

test('manual Farm assignment uses the profile ID and a null assignment version for first assignment only', async () => {
  const receipt = { assignmentId: 'assignment', tenantId: 'tenant', farmId: 'farm/id', systemManagerProfileId: 'profile', managerUserId: 'user', assignedAt: '2026-10-17T00:00:00Z', version: 31 }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/system/farms/farm%2Fid/primary-manager')
    assert.equal(options.method, 'PUT')
    assert.equal(options.headers.Authorization, 'Bearer admin')
    assert.deepEqual(JSON.parse(options.body), { systemManagerProfileId: 'profile', reason: 'Assign the existing Farm', expectedCurrentAssignmentVersion: null })
    return Response.json(receipt)
  }
  assert.deepEqual(await api.assignFarmManager('admin', 'farm/id', { systemManagerProfileId: 'profile', reason: 'Assign the existing Farm' }), receipt)
})

test('manual assignment never retries with a guessed version or overwrites an existing Manager after conflict', async () => {
  for (const code of ['SystemManager.ConcurrentUpdate', 'SystemManager.ActiveAssignmentConflict']) {
    let calls = 0
    globalThis.fetch = async (_url, options) => {
      calls++
      assert.equal(JSON.parse(options.body).expectedCurrentAssignmentVersion, null)
      return Response.json({ detail: 'An assignment already exists.', errorCode: code, traceId: 'assignment-trace' }, { status: 409 })
    }
    await assert.rejects(api.assignFarmManager('admin', 'farm', { systemManagerProfileId: 'profile', reason: 'First assignment' }), error => error.status === 409 && error.code === code && error.traceId === 'assignment-trace')
    assert.equal(calls, 1)
  }
})

test('manual assignment preserves missing Farm, ineligible Manager and permission failures', async () => {
  for (const [status, code] of [[404, 'SystemManager.FarmNotFound'], [409, 'SystemManager.NotAssignable'], [403, 'Authorization.Forbidden']]) {
    globalThis.fetch = async () => Response.json({ detail: 'Assignment refused.', errorCode: code }, { status })
    await assert.rejects(api.assignFarmManager('admin', 'farm', { systemManagerProfileId: 'profile', reason: 'First assignment' }), error => error.status === status && error.code === code)
  }
})

test('service pricing sends both component rates, their sum and the observed server version', async () => {
  const body = api.componentServicePriceBody('1500', '1000', 37)
  assert.equal(body.amountPerPole, 2500)
  for (const value of ['', '0', '-1', '1.5', 'NaN', '1e3', '9007199254740992']) {
    assert.throws(() => api.componentServicePriceBody(value, '1000', 37))
    assert.throws(() => api.componentServicePriceBody('1500', value, 37))
  }
  for (const version of [undefined, 0, -1, 1.2, 4294967296]) assert.throws(() => api.componentServicePriceBody('1500', '1000', version))
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/system-admin/survey-services/s%2F1/prices')
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), { amountPerPole: 2500, mappingPricePerPole: 1500, plantHealthPricePerPole: 1000, currency: 'VND', expectedServiceVersion: 37 })
    return Response.json({ serviceVersion: 38, effectiveFrom: '2026-10-16T00:00:00Z' })
  }
  assert.equal((await api.createServicePrice('admin', 's/1', body)).serviceVersion, 38)
})

test('catalogue reads use separate admin and price history routes', async () => {
  assert.equal(api.getPublicServices, undefined)
  const cases = [[() => api.getServices('admin'), '/api/system-admin/survey-services', 'Bearer admin'], [() => api.getPriceHistory('admin', 'service'), '/api/system-admin/survey-services/service/prices', 'Bearer admin']]
  for (const [run, path, auth] of cases) { globalThis.fetch = async (url, options) => { assert.equal(url, `http://test.local${path}`); assert.equal(options.headers.Authorization, auth); return Response.json([]) }; await run() }
})

test('service metadata and lifecycle mutations retain the reviewed concurrency version', async () => {
  const changes = [[() => api.updateService('admin', 's/id', { name: 'Plant Health', description: 'Survey', expectedVersion: 48 }), '', 'PUT', { name: 'Plant Health', description: 'Survey', expectedVersion: 48 }], ...['activate', 'experimental', 'retire'].map(state => [() => api.changeServiceState('admin', 's/id', state, { reason: 'Reviewed', expectedVersion: 49 }), `/${state}`, 'POST', { reason: 'Reviewed', expectedVersion: 49 }])]
  for (const [run, suffix, method, body] of changes) { globalThis.fetch = async (url, options) => { assert.equal(url, `http://test.local/api/system-admin/survey-services/s%2Fid${suffix}`); assert.equal(options.method, method); assert.deepEqual(JSON.parse(options.body), body); return Response.json({ version: 50 }) }; await run() }
})

test('survey inbox uses server filters/paging and detail keeps checklist version', async () => {
  const controller = new AbortController()
  globalThis.fetch = async (url, options) => { const parsed = new URL(url); assert.equal(parsed.pathname, '/api/system-admin/survey-requests'); assert.equal(parsed.searchParams.get('status'), 'UNDER_REVIEW'); assert.equal(parsed.searchParams.get('kind'), 'NEW_CUSTOMER'); assert.equal(parsed.searchParams.get('pageNumber'), '2'); assert.equal(options.signal, controller.signal); return Response.json({ items: [], totalCount: 21 }) }
  await api.getRequests('admin', 2, { status: 'UNDER_REVIEW', kind: 'NEW_CUSTOMER' }, controller.signal)
  globalThis.fetch = async (url, options) => { assert.equal(url, 'http://test.local/api/system-admin/survey-requests/r%2F1'); assert.equal(options.headers.Authorization, 'Bearer admin'); return Response.json({ checklistVersion: 'survey-request-review.v7', version: 513 }) }
  assert.equal((await api.getRequest('admin', 'r/1')).version, 513)
})

const checklist = { 'contact-valid': true, 'dragon-fruit-farm-confirmed': true, 'service-area-supported': true, 'candidate-location-sufficient': true, notes: null }
test('v7 review sends exactly four hyphenated answers; rejection can record failed conditions', () => {
  assert.deepEqual(workflow.reviewChecklist('survey-request-review.v7', { ...checklist, notes: '  Reviewed  ', contactValid: true, 'eligible-manager-available': true, version: 'old' }, true), { ...checklist, notes: 'Reviewed' })
  for (const code of Object.keys(checklist).filter(key => key !== 'notes')) {
    assert.throws(() => workflow.reviewChecklist('survey-request-review.v7', { ...checklist, [code]: false }, true), /bốn điều kiện/)
    assert.equal(workflow.reviewChecklist('survey-request-review.v7', { ...checklist, [code]: false }, false)[code], false)
    const missing = { ...checklist }; delete missing[code]
    assert.throws(() => workflow.reviewChecklist('survey-request-review.v7', missing, true), /bốn điều kiện/)
  }
  assert.throws(() => workflow.reviewChecklist('survey-request-review.v3', checklist, true), /Checklist/)
  assert.throws(() => workflow.reviewChecklist('survey-request-review.v5', checklist, true), /Checklist/)
  assert.throws(() => workflow.reviewChecklist('survey-request-review.v6', checklist, false), /Checklist/)
})

test('request review sends actual checklist/version and approval idempotency key', async () => {
  const body = { expectedVersion: 419, reason: 'Reviewed', checklist, selectedSystemManagerProfileId: 'manager' }
  // Phê duyệt đi route V3; nhận duyệt / từ chối chưa có bản V3 riêng nên vẫn dùng route chung.
  globalThis.fetch = async (url, options) => { assert.equal(url, 'http://test.local/api/v3/system-admin/survey-requests/r%2F1/approve'); assert.equal(options.method, 'POST'); assert.equal(options.headers['Idempotency-Key'], 'same-operation'); assert.deepEqual(JSON.parse(options.body), body); return Response.json({ orderNumber: 'SO-1' }) }
  assert.equal((await api.approveRequest('admin', 'r/1', body, 'same-operation')).orderNumber, 'SO-1')
  globalThis.fetch = async (url, options) => { assert.equal(url, 'http://test.local/api/system-admin/survey-requests/r%2F1/start-review'); assert.deepEqual(JSON.parse(options.body), { expectedVersion: 418 }); return Response.json({ version: 419 }) }
  await api.startReview('admin', 'r/1', 418)
  const rejected = { expectedVersion: 419, reason: 'Outside service area', checklist: { ...checklist, 'service-area-supported': false } }
  globalThis.fetch = async (url, options) => { assert.equal(url, 'http://test.local/api/system-admin/survey-requests/r%2F1/reject'); assert.deepEqual(JSON.parse(options.body), rejected); assert.equal(options.headers['Idempotency-Key'], undefined); return Response.json({ status: 'REJECTED' }) }
  await api.rejectRequest('admin', 'r/1', rejected)
})

test('retries keep the operation key, edits create a new key', () => {
  const first = workflow.operationFor(null, { amount: 1 })
  assert.deepEqual(workflow.operationFor(first, { amount: 1 }), first)
  assert.notEqual(workflow.operationFor(first, { amount: 2 }).key, first.key)
})

test('legacy intake routes are gone: only the V3 public and Owner submissions remain', () => {
  for (const name of ['submitPublicRequest', 'submitNewFarmRequest', 'submitExistingFarmRequest']) assert.equal(api[name], undefined, name)
  assert.equal(typeof api.submitPublicRequestV3, 'function')
  assert.equal(typeof api.submitOwnerRequestV3, 'function')
})

test('Intake offers MAP and COMBO only for a bookable V3 catalogue and never falls back to the legacy catalogue', async () => {
  const calls = []
  const controller = new AbortController()
  const sharedDeposit = { amount: 100000, currency: 'VND' }
  const pricingConfig = { versionNumber: 2, source: 'DATABASE', hubLatitude: 10.7769, hubLongitude: 106.7009, depositRateOnFloor: 0.3 }
  const service = { name: 'Orthophoto Mapping', description: 'High-resolution orthophoto and pole mapping for dragon fruit farms.', pricePerPole: 1000, currency: 'VND', preliminaryLimitations: ['Boundary and pole mapping baseline only.'] }
  const services = [
    { ...service, surveyServiceId: 'v3-map', code: 'MAP' },
    { ...service, surveyServiceId: 'v3-combo', code: 'COMBO', name: 'Comprehensive Health & Mapping', pricePerPole: 5000, mappingPricePerPole: 3000, plantHealthPricePerPole: 2000,
      description: 'Integrated orthophoto pole mapping with multi-spectral disease screening.',
      preliminaryLimitations: ['Screening suspected findings for configured conditions only (2-3 labels).', 'Findings require expert agronomist review before confirmation.'] },
    { ...service, surveyServiceId: 'other', code: 'OTHER' },
  ]
  let status = 200
  let isBookable = true
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname
    calls.push(path)
    assert.equal(options.signal, controller.signal)
    if (path.startsWith('/api/v3/')) return Response.json({ isBookable, sharedDeposit, pricingConfig, services }, { status })
    return Response.json([{ surveyServiceId: 'legacy', indicativePrice: { amountPerPole: 2000, currency: 'VND' } }])
  }
  const v3 = await api.getSurveyIntakeCatalogue(controller.signal)
  assert.equal(v3.version, undefined)
  // sharedDeposit deprecated (chưa gồm T(d)): không đưa lên trang đăng ký; giữ tóm tắt bảng giá để diễn giải dự toán.
  assert.equal('sharedDeposit' in v3, false)
  assert.deepEqual(v3.pricingConfig, pricingConfig)
  assert.deepEqual(v3.services.map(service => service.code), ['MAP', 'COMBO'])
  assert.deepEqual(v3.services.map(service => service.surveyServiceId), ['v3-map', 'v3-combo'])
  const [mapping, combo] = v3.services
  assert.equal(mapping.name, 'Chỉ bay bản đồ')
  assert.match(mapping.description, /bản đồ trực giao/)
  assert.match(mapping.preliminaryLimitations.join(' '), /không bao gồm sàng lọc bệnh/)
  assert.equal(combo.name, 'Gói bản đồ và khảo sát sức khỏe cây')
  assert.match(combo.description, /ảnh đa phổ/)
  assert.match(combo.preliminaryLimitations.join(' '), /chuyên gia nông học kiểm tra/)
  assert.doesNotMatch(JSON.stringify(v3), /orthophoto|findings|mapping for/i)
  // BE caf5003: đơn giá COMBO tách bản đồ + sàng lọc bệnh được giữ lại để trang đăng ký hiển thị.
  assert.deepEqual([v3.services[1].mappingPricePerPole, v3.services[1].plantHealthPricePerPole], [3000, 2000])
  assert.deepEqual(calls, ['/api/v3/catalog/survey-services'])

  // Admin đổi tên và mô tả: trang đăng ký hiện đúng nội dung đã ban hành; từng trường xét riêng.
  services[0] = { ...services[0], name: 'Bay lập bản đồ vườn', description: 'Mô tả mới' }
  services[1] = { ...services[1], name: 'Combo sức khỏe cây' }
  const renamed = await api.getSurveyIntakeCatalogue(controller.signal)
  assert.deepEqual(renamed.services.map(service => service.name), ['Bay lập bản đồ vườn', 'Combo sức khỏe cây'])
  assert.equal(renamed.services[0].description, 'Mô tả mới')
  assert.match(renamed.services[1].description, /ảnh đa phổ/)

  // Danh mục V3 đóng đăng ký: không có dịch vụ nào, không gọi danh mục cũ.
  isBookable = false
  calls.length = 0
  assert.deepEqual(await api.getSurveyIntakeCatalogue(controller.signal), { services: [] })
  assert.deepEqual(calls, ['/api/v3/catalog/survey-services'])

  // Lỗi của danh mục V3 (kể cả 404) được báo ra, không còn quay về danh mục cũ.
  isBookable = true
  for (const failing of [404, 500]) {
    status = failing
    await assert.rejects(api.getSurveyIntakeCatalogue(controller.signal), { status: failing })
  }
  assert.ok(!calls.includes('/api/public/survey-services'))
})

test('V3 booking uses the catalogue service ID and sends the correct Owner or public credentials', async () => {
  const common = { surveyServiceId: 'v3-map', estimatedPoleCount: 20, preferredStartAt: null, preferredEndAt: null, notes: null }
  const newFarm = { ...common, farmName: 'Farm', farmAddress: 'Address', approximateAreaHa: 1, longitude: 108, latitude: 10 }
  const publicBody = { ...newFarm, tenantCode: 'ANPHU', tenantName: 'An Phu', applicantName: 'Customer', applicantEmail: 'customer@example.test', applicantPhone: '0901234567' }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/v3/public/survey-requests')
    assert.equal(options.credentials, 'include')
    assert.equal(options.headers.Authorization, undefined)
    assert.equal(options.headers['Idempotency-Key'], 'public-key')
    assert.deepEqual(JSON.parse(options.body), publicBody)
    return Response.json({ requestNumber: 'SR-1', trackingToken: 'trk_test' }, { status: 201 })
  }
  assert.equal((await api.submitPublicRequestV3(publicBody, 'public-key')).trackingToken, 'trk_test')
  for (const body of [{ ...newFarm, farmId: null }, { ...common, farmId: 'existing-farm' }]) {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'http://test.local/api/v3/tenant-owner/survey-requests')
      assert.equal(options.headers.Authorization, 'Bearer owner')
      assert.equal(options.headers['Idempotency-Key'], 'owner-key')
      assert.deepEqual(JSON.parse(options.body), body)
      return Response.json({ requestNumber: 'SR-2' }, { status: 201 })
    }
    assert.equal((await api.submitOwnerRequestV3('owner', body, 'owner-key')).requestNumber, 'SR-2')
  }
})

test('Refund pole validation explains an out-of-order plant without treating it as a version conflict', async () => {
  const { ApiError } = await import(client)
  const error = new ApiError(400, 'Invalid pole', 'QualityRefund.PoleOutsideReleasedResult')
  assert.match(workflow.workflowError(error), /Kiểm tra lại mã trụ và gửi lại/)
})

test('intake rejects invalid coordinates, pole count and incomplete/reversed time windows', () => {
  const body = { longitude: 108, latitude: 10, approximateAreaHa: 1, estimatedPoleCount: null, preferredStartAt: null, preferredEndAt: null }
  assert.doesNotThrow(() => workflow.validateIntake(body))
  for (const change of [{ longitude: NaN }, { latitude: 91 }, { approximateAreaHa: 0 }, { estimatedPoleCount: 1.5 }, { estimatedPoleCount: 2147483648 }, { preferredStartAt: '2026-10-17T00:00:00Z' }, { preferredStartAt: 'invalid', preferredEndAt: 'invalid' }, { preferredStartAt: '2026-10-18T00:00:00Z', preferredEndAt: '2026-10-17T00:00:00Z' }]) assert.throws(() => workflow.validateIntake({ ...body, ...change }))
})

test('preferredWindowForDate turns the single preferred day into a whole Asia/Ho_Chi_Minh day, or no preference at all', () => {
  assert.deepEqual(workflow.preferredWindowForDate(''), [null, null])
  assert.deepEqual(workflow.preferredWindowForDate('2026-11-03'), ['2026-11-02T17:00:00.000Z', '2026-11-03T17:00:00.000Z'])
  for (const invalid of ['invalid', '2026-13-40']) assert.throws(() => workflow.preferredWindowForDate(invalid))
})

test('public intake validates tenant name & VN phone without tenantCode and preserves actionable 409 errors', async () => {
  assert.doesNotThrow(() => workflow.validatePublicTenant({ tenantName: 'An Phu', applicantPhone: '0901234567' }))
  for (const body of [{ tenantName: '' }, { tenantName: ' ' }, { tenantName: 'A'.repeat(151) }, { tenantName: 'An Phu', applicantPhone: '+14155552671' }]) assert.throws(() => workflow.validatePublicTenant(body))
  globalThis.fetch = async () => Response.json({ errorCode: 'SurveyRequest.EmailAlreadyBelongsToActiveTenantOwner' }, { status: 409 })
  await assert.rejects(api.submitPublicRequestV3({}, 'key'), error => /đăng nhập/.test(workflow.workflowError(error)))
  globalThis.fetch = async () => Response.json({ errorCode: 'SurveyRequest.OpenNewCustomerRequestAlreadyExists' }, { status: 409 })
  await assert.rejects(api.submitPublicRequestV3({}, 'key'), error => /chờ xét duyệt/.test(workflow.workflowError(error)))
})

test('conflict responses propagate without retry or false approval success', async () => {
  let count = 0
  globalThis.fetch = async () => { count++; return Response.json({ detail: 'Version conflict', errorCode: 'SurveyRequest.VersionConflict' }, { status: 409 }) }
  await assert.rejects(api.approveRequest('admin', 'request', { expectedVersion: 2, checklist }, 'operation'), error => error.status === 409 && /Tải lại/.test(workflow.workflowError(error)))
  assert.equal(count, 1)
})

test('incomplete Farm profile conflicts explain the prerequisite instead of asking for a version reload', async () => {
  globalThis.fetch = async () => Response.json({ detail: 'The farm must contain a valid name, address, area and center point before submitting a survey request.', errorCode: 'SurveyRequest.FarmProfileIncomplete' }, { status: 409 })
  await assert.rejects(api.submitOwnerRequestV3('owner', { farmId: 'farm', surveyServiceId: 'service' }, 'operation'), error => {
    const message = workflow.workflowError(error)
    assert.match(message, /địa chỉ/)
    assert.match(message, /diện tích/)
    assert.match(message, /tọa độ tâm/)
    assert.doesNotMatch(message, /Dữ liệu.*đã.*thay đổi|Tải lại/)
    return true
  })
})

test('unknown conflict details from BE remain visible instead of being replaced by a generic version message', async () => {
  globalThis.fetch = async () => Response.json({ detail: 'A specific business requirement was not satisfied.', errorCode: 'SurveyRequest.OtherConflict' }, { status: 409 })
  await assert.rejects(api.submitOwnerRequestV3('owner', { farmId: 'farm', surveyServiceId: 'service' }, 'operation'), error => workflow.workflowError(error) === 'A specific business requirement was not satisfied.')
})
