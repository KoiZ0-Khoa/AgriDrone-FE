import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

test('Admin V3 uses the commercial-policy API and sends versioned configuration', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalFetch = globalThis.fetch
  try {
    const { getCommercialPolicies, getCommercialServicePricing } = await server.ssrLoadModule('/src/features/surveys/commercialPoliciesApi.ts')
    const { activationAction, bundleAction, createServiceAction, policyActions, priceAction, revisionAction } =
      await server.ssrLoadModule('/src/features/surveys/commercialPolicyActions.ts')

    const root = '/api/v3/system-admin/commercial-policies/'
    const requests = []
    const reads = []
    let hasReadApi = true
    globalThis.fetch = async (input, options) => {
      const url = new URL(input, 'http://test.local')
      assert.ok(url.pathname.startsWith(root))
      assert.equal(options.headers.Authorization, 'Bearer admin-token')
      const resource = url.pathname.slice(root.length)
      if (options.method === 'POST') {
        requests.push([resource, JSON.parse(options.body)])
        return Response.json({})
      }
      reads.push(resource)
      if (resource === 'activations') return new Response(null, { status: 404 })
      if (!hasReadApi) return new Response(null, { status: 405 })
      if (resource === 'bundle-versions') assert.equal(url.searchParams.get('streamKey'), 'DEFAULT_BUNDLE')
      const offset = url.searchParams.get('offset')
      assert.equal(url.searchParams.get('limit'), '100')
      return Response.json(resource === 'prices' && offset === '0'
        ? Array.from({ length: 100 }, (_, i) => ({ id: `price-${i}` }))
        : resource === 'prices' ? [{ id: 'last-price' }] : [])
    }

    const token = 'admin-token'
    const [, pricing] = await getCommercialServicePricing(token, new AbortController().signal)
    assert.equal(pricing.length, 101)
    assert.deepEqual(reads.sort(), ['prices', 'prices', 'services'])
    const empty = await getCommercialPolicies(token, new AbortController().signal)
    assert.equal(empty.activation, null)
    assert.equal(empty.prices.length, 101)
    assert.equal(empty.prices.at(-1).id, 'last-price')
    hasReadApi = false
    await assert.rejects(getCommercialPolicies(token, new AbortController().signal), { status: 405 })
    const service = { id: 'service', code: 'COMBO', status: 'ACTIVE', name: 'Combo', description: 'Bản đồ và khảo sát' }
    const revision = { id: 'revision', surveyServiceId: service.id, versionNumber: 4, effectiveFrom: '2020-01-01T00:00:00Z' }
    const effective = { effectiveFrom: '2020-01-01T00:00:00Z', effectiveTo: null }
    const price = { id: 'price', versionNumber: 7, surveyServiceId: service.id, ...effective }
    const bundle = { id: 'bundle', versionNumber: 6, ...effective }
    const data = {
      ...empty,
      services: [service], revisions: [revision], prices: [price],
      deposits: [{ id: 'deposit', versionNumber: 2, amount: 500000, currency: 'VND', ...effective }],
      claims: [{ id: 'claim', versionNumber: 3, ...effective }],
      cancellations: [{ id: 'cancel', versionNumber: 5, ...effective }],
      bundles: [bundle],
    }
    const audit = { reason: 'TEST' }
    const details = { name: service.name, description: service.description }
    await createServiceAction(token, 'COMBO').run(details)
    await revisionAction(token, service, revision).run({ ...details, ...audit })
    const comboPrice = priceAction(token, service, { ...price, pricePerPole: 1100 })
    assert.deepEqual(comboPrice.fields.slice(0, 2).map(field => [field.key, field.value]), [['mappingPrice', undefined], ['plantHealthPrice', undefined]])
    assert.throws(() => comboPrice.run({ ...audit, mappingPrice: '2.5', plantHealthPrice: '800' }), /số nguyên/)
    assert.throws(() => comboPrice.run({ ...audit, mappingPrice: '1000000000', plantHealthPrice: '1' }), /Tổng đơn giá COMBO/)
    const configuredCombo = priceAction(token, service, { ...price, mappingPricePerPole: 1700, plantHealthPricePerPole: 800 })
    assert.deepEqual(configuredCombo.fields.slice(0, 2).map(field => field.value), ['1700', '800'])
    await comboPrice.run({ ...audit, mappingPrice: '1700', plantHealthPrice: '800' })
    await priceAction(token, { ...service, id: 'map', code: 'MAP' }).run({ ...audit, price: '1200' })
    const policies = policyActions(token, data)
    await policies.deposit.run({ ...audit, amount: '500000' })
    await policies.claim.run({ ...audit, days: '7', timeZone: 'Asia/Ho_Chi_Minh', excludeNoticeDate: 'true' })
    // Cờ hoàn cọc bị bỏ khỏi form: dù có giá trị cũ vẫn gửi cố định giữ cọc, không hoàn.
    await policies.cancellation.run({ ...audit, before: 'true', after: 'false', noShow: '1', postponement: 'true', failure: 'true' })
    const now = Date.parse('2026-11-26T00:00:00Z')
    assert.equal(bundleAction(token, { ...data, prices: [] }, now), null)
    await bundleAction(token, data, now).run({ ...audit, services: revision.id })
    const activation = activationAction(token, bundle, null)
    assert.deepEqual(activation.fields.slice(0, 3).map(field => field.value), ['false', 'false', 'false'])
    await activation.run({ ...audit, intake: 'true', capture: 'true', release: 'true' })
    const notes = { reasonCode: 'TEST', evidenceReference: null }
    assert.deepEqual(requests, [
      ['services', { code: 'COMBO', activateImmediately: true, ...details }],
      ['revisions', { surveyServiceId: 'service', mapsPoles: true, screensDisease: true, expectedLatestVersionNumber: 4, ...details, ...notes }],
      ['prices', { surveyServiceId: 'service', pricePerPole: 2500, mappingPricePerPole: 1700, plantHealthPricePerPole: 800, currency: 'VND', expectedLatestPriceVersion: 7, ...notes }],
      ['prices', { surveyServiceId: 'map', pricePerPole: 1200, currency: 'VND', expectedLatestPriceVersion: 0, ...notes }],
      ['deposit-policies', { amount: 500000, currency: 'VND', expectedLatestVersion: 2, ...notes }],
      ['claim-policies', { calendarWindowDays: 7, timeZoneId: 'Asia/Ho_Chi_Minh', excludeNoticeDate: true, expectedLatestVersion: 3, ...notes }],
      ['cancellation-policies', { refundableBeforeCapture: false, retainDepositAfterCapture: true, allowedFreeNoShowReschedules: 1, ownerCancellationCutoffHours: 24, operationalPostponementRefundable: false, serviceFailureRefundable: false, expectedLatestVersion: 5, ...notes }],
      ['bundle-versions', { streamKey: 'DEFAULT_BUNDLE', serviceRevisionIds: ['revision'], depositPolicyId: 'deposit', claimPolicyId: 'claim', cancellationPolicyId: 'cancel', pricingCurrency: 'VND', expectedLatestVersion: 6, ...notes }],
      ['activations', { targetPolicyVersionId: 'bundle', publicIntakeEnabled: true, captureEnabled: true, releaseEnabled: true, expectedLastDecisionId: '00000000-0000-0000-0000-000000000000', decisionReasonCode: 'TEST', decisionEvidenceReference: null }],
    ])
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
})

test('quickBootstrapCommercialPolicies initializes empty DB idempotently and opens booking with 2-step activation', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalFetch = globalThis.fetch
  try {
    const { computeQuickBootstrapPreview, quickBootstrapCommercialPolicies, syncServiceContentBundle } =
      await server.ssrLoadModule('/src/features/surveys/commercialPolicyActions.ts')

    const preview = computeQuickBootstrapPreview(
      { pricePerPole: 8500, minTripFeeMap: 2_260_000, minTripFeeCombo: 4_520_000, depositRateOnFloor: 0.3 },
      { healthClaimWindowDays: 7, mapClaimWindowDays: 14, cancellationCutoffHours: 24 },
    )
    assert.deepEqual(preview, {
      mapPricePerPole: 8500,
      comboPricePerPole: 17000,
      depositAmount: 678000,
      depositRatePercent: 30,
      mapFloorDeposit: 678000,
      comboFloorDeposit: 1356000,
      claimWindowDays: 14,
      cancellationCutoffHours: 24,
    })

    const scaledPreview = computeQuickBootstrapPreview(
      { pricePerPole: 85, minTripFeeMap: 22_600, minTripFeeCombo: 45_200, depositRateOnFloor: 0.3 },
      { healthClaimWindowDays: 7, mapClaimWindowDays: 14, cancellationCutoffHours: 24 },
    )
    assert.equal(scaledPreview.depositRatePercent, 30)
    assert.equal(scaledPreview.mapFloorDeposit, 6780)
    assert.equal(scaledPreview.comboFloorDeposit, 13560)
    assert.equal(scaledPreview.depositAmount, 6780)

    const root = '/api/v3/system-admin/commercial-policies/'
    const effective = { effectiveFrom: '2020-01-01T00:00:00Z', effectiveTo: null }
    const db = { services: [], revisions: [], prices: [], deposits: [], claims: [], cancellations: [], bundles: [], activation: null }
    const posts = []
    let seq = 0

    globalThis.fetch = async (input, options = {}) => {
      const url = new URL(input, 'http://test.local')
      const resource = url.pathname.slice(root.length)
      if (options.method === 'POST') {
        const body = JSON.parse(options.body)
        posts.push([resource, body])
        seq += 1
        if (resource === 'services') {
          const item = { id: `svc-${body.code}`, code: body.code, name: body.name, description: body.description, status: 'ACTIVE' }
          db.services.push(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'revisions') {
          const item = { id: `rev-${seq}`, versionNumber: body.expectedLatestVersionNumber + 1, ...effective, ...body }
          db.revisions.unshift(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'prices') {
          const item = { id: `price-${seq}`, versionNumber: body.expectedLatestPriceVersion + 1, ...effective, ...body }
          db.prices.unshift(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'deposit-policies') {
          const item = { id: `dep-${seq}`, versionNumber: body.expectedLatestVersion + 1, ...effective, ...body }
          db.deposits.unshift(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'claim-policies') {
          const item = { id: `claim-${seq}`, versionNumber: body.expectedLatestVersion + 1, ...effective, ...body }
          db.claims.unshift(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'cancellation-policies') {
          assert.equal(body.ownerCancellationCutoffHours, 24)
          const item = { id: `cancel-${seq}`, versionNumber: body.expectedLatestVersion + 1, ...effective, ...body }
          db.cancellations.unshift(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'bundle-versions') {
          const item = {
            id: `bundle-${seq}`,
            versionNumber: body.expectedLatestVersion + 1,
            serviceRevisionIds: body.serviceRevisionIds,
            surveyDepositPolicyId: body.depositPolicyId,
            claimPolicyId: body.claimPolicyId,
            cancellationPolicyId: body.cancellationPolicyId,
            ...effective,
          }
          db.bundles.unshift(item)
          return Response.json(item, { status: 201 })
        }
        if (resource === 'activations') {
          // Simulate BE CreateInitial: first activation forces all 3 flags false!
          if (!db.activation) {
            assert.equal(body.expectedLastDecisionId, '00000000-0000-0000-0000-000000000000')
            db.activation = {
              activeBusinessPolicyVersionId: body.targetPolicyVersionId,
              publicIntakeEnabled: false,
              captureEnabled: false,
              releaseEnabled: false,
              lastDecisionId: 'dec-initial',
            }
          } else {
            assert.equal(body.expectedLastDecisionId, db.activation.lastDecisionId)
            db.activation = {
              activeBusinessPolicyVersionId: body.targetPolicyVersionId,
              publicIntakeEnabled: body.publicIntakeEnabled,
              captureEnabled: body.captureEnabled,
              releaseEnabled: body.releaseEnabled,
              lastDecisionId: `dec-${seq}`,
            }
          }
          return Response.json(db.activation)
        }
      }
      if (resource === 'activations') return db.activation ? Response.json(db.activation) : new Response(null, { status: 404 })
      const map = {
        services: db.services,
        revisions: db.revisions,
        prices: db.prices,
        'deposit-policies': db.deposits,
        'claim-policies': db.claims,
        'cancellation-policies': db.cancellations,
        'bundle-versions': db.bundles,
      }
      return Response.json(map[resource] ?? [])
    }

    await quickBootstrapCommercialPolicies('admin-token', preview)
    assert.deepEqual(posts.map(([r]) => r), [
      'services', 'services',
      'revisions', 'prices',
      'revisions', 'prices',
      'deposit-policies', 'claim-policies', 'cancellation-policies',
      'bundle-versions',
      'activations', 'activations',
    ])
    assert.equal(db.activation.publicIntakeEnabled, true)
    assert.equal(db.activation.captureEnabled, true)
    assert.equal(db.activation.releaseEnabled, true)

    // Re-running quick bootstrap skips all already-created resources and only touches activation.
    posts.length = 0
    await quickBootstrapCommercialPolicies('admin-token', preview)
    assert.deepEqual(posts.map(([r]) => r), ['activations'])

    // Editing MAP revision + syncing creates bundle v2 and activates with preserved flags.
    posts.length = 0
    db.revisions.unshift({
      id: 'rev-map-v2',
      surveyServiceId: 'svc-MAP',
      versionNumber: 2,
      name: 'MAP mới',
      description: 'Mô tả mới',
      mapsPoles: true,
      screensDisease: false,
      ...effective,
    })
    await syncServiceContentBundle('admin-token', db, Date.now())
    assert.deepEqual(posts.map(([r]) => r), ['bundle-versions', 'activations'])
    assert.ok(posts[0][1].serviceRevisionIds.includes('rev-map-v2'))
    assert.equal(posts[0][1].expectedLatestVersion, 1)
    assert.equal(posts[1][1].targetPolicyVersionId, db.bundles[0].id)
    assert.equal(posts[1][1].publicIntakeEnabled, true)
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
})
