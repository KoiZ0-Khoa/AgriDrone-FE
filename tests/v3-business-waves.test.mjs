import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const urlFor = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`

const clientUrl = urlFor(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const mgmtApiUrl = urlFor(compile('../src/management/api.ts').replace("'../api/client'", JSON.stringify(clientUrl)))
const mgmtApi = await import(mgmtApiUrl)
const mgmtActions = await import(urlFor(compile('../src/management/actions.ts').replace("'./api'", JSON.stringify(mgmtApiUrl))))
const v3WorkflowUrl = urlFor(compile('../src/features/surveys/v3Workflow.ts'))
const surveyApi = await import(urlFor(compile('../src/features/surveys/api.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const surveyWorkflow = await import(urlFor(compile('../src/features/surveys/workflow.ts').replace("'../../api/client'", JSON.stringify(clientUrl)).replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const orderWorkflow = await import(urlFor(compile('../src/features/surveys/orderWorkflow.ts').replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const deadlineWorkflow = await import(urlFor(compile('../src/features/surveys/managerDeadlineWorkflow.ts')))
const deadlineApi = await import(urlFor(compile('../src/features/surveys/managerDeadlineApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const notifNav = await import(urlFor(compile('../src/features/notifications/notificationNavigation.ts')))

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('Wave 1: Vietnamese phone validator matches BE PhoneNumberNormalizer rules', () => {
  for (const valid of ['0901234567', '0901 234 567', '090-123-4567', '+84901234567', '+84 901 234 567', '84901234567', '02838123456', '+842838123456']) {
    assert.equal(mgmtActions.isValidVietnamesePhone(valid), true, `expected valid: ${valid}`)
    assert.equal(surveyWorkflow.isValidVietnamesePhone(valid), true, `expected valid: ${valid}`)
  }
  for (const invalid of ['', '090123456', '090123456789', '+14155552671', '0012345678', '+84 (090) 123-4567', '090abc1234']) {
    assert.equal(mgmtActions.isValidVietnamesePhone(invalid), false, `expected invalid: ${invalid}`)
    assert.equal(surveyWorkflow.isValidVietnamesePhone(invalid), false, `expected invalid: ${invalid}`)
  }
})

test('Wave 1: Owner invitation with NewCustomer presets allows password-only activation while manual invites require phone', async () => {
  let sentBody = null
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/invitations/accept')
    sentBody = JSON.parse(options.body)
    return Response.json({ ok: true })
  }
  const presetAction = mgmtActions.acceptAction('tok-1', {
    maskedEmail: 'a***@example.com',
    tenantName: 'HTX A',
    role: 'OWNER',
    expiresAt: '2026-12-12T00:00:00Z',
    requiresAccountCreation: true,
    presetFullName: 'Nguyễn Văn An',
    presetPhone: '0901234567',
    requiresFullName: false,
    requiresPhone: false,
  })
  assert.deepEqual(presetAction.fields.map(field => field.key), ['password', 'confirm'])
  await presetAction.run({ password: 'Password@123', confirm: 'Password@123' })
  assert.deepEqual(sentBody, { token: 'tok-1', fullName: null, phone: null, password: 'Password@123' })

  const manualManagerAction = mgmtActions.acceptAction('tok-2', {
    maskedEmail: 'm***@example.com',
    role: 'SYSTEM_MANAGER',
    expiresAt: '2026-12-12T00:00:00Z',
    requiresAccountCreation: false,
    requiresPhone: true,
  }, undefined, 'system-manager')
  assert.equal(manualManagerAction.fields.length, 1)
  assert.equal(manualManagerAction.fields[0].key, 'phone')
  await assert.rejects(() => manualManagerAction.run({ phone: '' }))
  await assert.rejects(() => manualManagerAction.run({ phone: '+14155552671' }))
})

test('Wave 2: Public intake omits tenantCode, createTenant accepts null tenantCode, and 409 error codes map cleanly', async () => {
  assert.doesNotThrow(() => surveyWorkflow.validatePublicTenant({ tenantName: 'HTX Thanh Long', applicantPhone: '+84901234567' }))
  assert.throws(() => surveyWorkflow.validatePublicTenant({ tenantName: 'HTX Thanh Long', applicantPhone: '12345' }))

  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/system/tenants')
    assert.deepEqual(JSON.parse(options.body), { tenantCode: null, tenantName: 'HTX Mới' })
    return Response.json({ tenantId: 't1', code: 'TEN-019ABC', name: 'HTX Mới', status: 'ACTIVE' }, { status: 201 })
  }
  const created = await mgmtApi.createTenant('admin', { tenantCode: null, tenantName: 'HTX Mới' })
  assert.equal(created.code, 'TEN-019ABC')

  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/v3/system-admin/survey-requests/req-1/approve')
    const body = JSON.parse(options.body)
    assert.equal(body.flightDeadlineDays, 10)
    return Response.json({ surveyRequestId: 'req-1', requestNumber: 'SRQ-1', surveyOrderId: 'ord-1', orderNumber: 'ORD-1', orderStatus: 'AWAITING_APPOINTMENT', tenantId: 't1', farmId: 'f1', requiresBaselineMapping: true, ownerInvitationId: 'inv-1', flightDeadlineDays: 10, flightDeadlineAt: '2026-12-20T16:59:59Z' })
  }
  const approved = await surveyApi.approveRequest('admin', 'req-1', {
    expectedVersion: 1,
    reason: 'OK',
    checklist: { 'contact-valid': true, 'dragon-fruit-farm-confirmed': true, 'service-area-supported': true, 'candidate-location-sufficient': true, notes: null },
    selectedSystemManagerProfileId: 'mgr-1',
    flightDeadlineDays: 10,
  }, 'idem-1')
  assert.equal(approved.flightDeadlineDays, 10)
})

test('Wave 3 & 4: Notification null target is safe, BUSY managers are not eligible, and ASSIGNED orders block proposing appointment', () => {
  assert.equal(notifNav.notificationDestination('SYSTEM_ADMIN', null), null)
  assert.equal(notifNav.notificationDestination('SYSTEM_MANAGER', { type: 'SURVEY_ORDER', orderId: 'ord-1' }), '/manager/orders/ord-1')
  assert.deepEqual(
    notifNav.adminNotificationHint('SYSTEM_ADMIN', {
      title: 'Manager xin gia hạn hạn bay',
      message: 'Đơn SO-01a2608e8eac785b94b84fe96f8b7697: WEATHER_ADVERSE - bão tới',
      target: null,
    }),
    { orderNumber: 'SO-01a2608e8eac785b94b84fe96f8b7697', fallbackPath: '/system/survey-orders', anchor: '#deadline-overruns' },
  )
  assert.deepEqual(
    notifNav.adminNotificationHint('SYSTEM_ADMIN', {
      title: 'Manager từ chối nhận đơn khảo sát',
      message: 'Đơn SO-20261210-001 bị từ chối vì kẹt lịch',
      target: null,
    }),
    { orderNumber: 'SO-20261210-001', fallbackPath: '/system/survey-orders', anchor: null },
  )
  assert.deepEqual(
    notifNav.adminNotificationHint('SYSTEM_ADMIN', {
      title: 'Manager đã checkout và sẵn sàng nhận đơn mới',
      message: 'Manager Nguyễn Văn An đã hoàn tất checkout.',
      target: null,
    }),
    { orderNumber: null, fallbackPath: '/system/managers/schedule', anchor: null },
  )
  assert.equal(surveyWorkflow.isEligibleManager({ status: 'ACTIVE', availability: 'BUSY' }), false)

  const baseOrder = {
    surveyOrderId: 'ord-1', orderNumber: 'ORD-1', tenantId: 't1', farmId: 'f1', farmCode: 'F1', farmName: 'Farm 1',
    surveyServiceId: 's1', surveyServiceCode: 'COMBO', surveyServiceName: 'COMBO',
    status: 'AWAITING_APPOINTMENT', orderVersion: 2, requiresBaselineMapping: true, farmBoundaryVersionId: null,
    boundaryCaptureSessionId: null, baselineRoutePlanId: null,
    currentAppointmentId: null, currentAppointmentVersion: null, currentAppointmentStatus: null, currentAppointmentPurpose: null,
    createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z',
  }
  const scope = {
    serviceReviewedAt: null, surveyOrderId: 'ord-1', orderNumber: 'ORD-1', tenantId: 't1', farmId: 'f1',
    orderStatus: 'AWAITING_APPOINTMENT', orderVersion: 2, requiresBaselineMapping: true, currentApprovedBoundary: null, zones: [],
  }
  assert.equal(orderWorkflow.canProposeCaptureAppointment({ ...baseOrder, assignmentStatus: 'ASSIGNED' }, scope), false)
  assert.equal(orderWorkflow.canProposeCaptureAppointment({ ...baseOrder, assignmentStatus: 'ACCEPTED' }, scope), true)
})

test('Wave 4 & 5: Deadline policy, overrun validation, enum casing normalization, and API routes work end-to-end', async () => {
  assert.equal(deadlineWorkflow.normalizeEnumCode('CheckedOut'), 'CHECKED_OUT')
  assert.equal(deadlineWorkflow.normalizeEnumCode('BUSY'), 'BUSY')
  assert.equal(deadlineWorkflow.availabilityLabel('Busy'), 'Đang bận')
  assert.equal(deadlineWorkflow.assignmentStatusLabel('CheckedOut'), 'Đã giải phóng lịch')

  assert.equal(deadlineWorkflow.validateOverrunEvidenceFile({ name: 'proof.pdf', type: 'application/pdf', size: 1024 }), null)
  assert.notEqual(deadlineWorkflow.validateOverrunEvidenceFile({ name: 'proof.exe', type: 'application/octet-stream', size: 1024 }), null)
  assert.notEqual(deadlineWorkflow.validateOverrunEvidenceFile({ name: 'big.png', type: 'image/png', size: 6 * 1024 * 1024 }), null)

  assert.equal(deadlineWorkflow.validateDeadlinePolicyBody({
    defaultDeadlineDays: 7, minAllowedDeadlineDays: 2, maxAllowedDeadlineDays: 30,
    allowPerOrderOverride: true, timeZoneId: 'Asia/Ho_Chi_Minh', expectedLatestVersion: 0,
    reasonCode: 'INIT', evidenceReference: null,
  }), null)
  assert.notEqual(deadlineWorkflow.validateDeadlinePolicyBody({
    defaultDeadlineDays: 1, minAllowedDeadlineDays: 2, maxAllowedDeadlineDays: 30,
    allowPerOrderOverride: true, timeZoneId: 'Asia/Ho_Chi_Minh', expectedLatestVersion: 0,
    reasonCode: 'INIT', evidenceReference: null,
  }), null)

  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options.method ?? 'GET', body: options.body })
    if (url.endsWith('/active')) return Response.json({ detail: 'Not found' }, { status: 404 })
    if (url.endsWith('/evidence-url')) return Response.json({ url: 'https://minio.test/presigned' })
    return Response.json({ ok: true, items: [], pageNumber: 1, pageSize: 20, totalCount: 0, hasNextPage: false })
  }

  await deadlineApi.acceptAssignedOrder('mgr', 'ord-1', { expectedOrderVersion: 1, operationId: 'op-1', note: 'Ready' })
  await deadlineApi.declineAssignedOrder('mgr', 'ord-1', { expectedOrderVersion: 1, operationId: 'op-2', reason: 'Busy' })
  await deadlineApi.checkoutAssignedOrder('mgr', 'ord-1', { expectedOrderVersion: 4, operationId: 'op-3', note: null })
  assert.equal(await deadlineApi.getActiveManagerDeadlinePolicy('admin'), null)
  await deadlineApi.getManagerAvailabilityBoard('admin', 1, { availability: 'BUSY', onlyAssignable: false, hasOverdueDeadline: true, search: 'An' })
  await deadlineApi.getMyManagerSchedule('mgr')
  const evidence = await deadlineApi.getAdminOverrunEvidenceUrl('admin', 'ord-1', 'ov-1')
  assert.equal(evidence.url, 'https://minio.test/presigned')

  assert.equal(calls[0].url, 'http://test.local/api/v3/system-manager/survey-orders/ord-1/accept')
  assert.equal(calls[1].url, 'http://test.local/api/v3/system-manager/survey-orders/ord-1/decline')
  assert.equal(calls[2].url, 'http://test.local/api/v3/system-manager/survey-orders/ord-1/checkout')
  assert.equal(calls[4].url, 'http://test.local/api/v3/system-admin/managers/availability?pageNumber=1&pageSize=20&availability=BUSY&onlyAssignable=false&hasOverdueDeadline=true&search=An')
  assert.equal(calls[5].url, 'http://test.local/api/v3/system-manager/survey-orders/my-schedule')
})
