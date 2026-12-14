import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

async function withModules(run) {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalFetch = globalThis.fetch
  try {
    const workflow = await server.ssrLoadModule('/src/features/surveys/pricingWorkflow.ts')
    const api = await server.ssrLoadModule('/src/features/surveys/pricingApi.ts')
    const { ApiError } = await server.ssrLoadModule('/src/api/client.ts')
    await run({ workflow, api, ApiError })
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
}

const baseConfig = {
  configId: 'c1', versionNumber: 1, source: 'DATABASE', changedSection: 'ALL', createdByName: 'Admin A',
  hubLatitude: 10.7769, hubLongitude: 106.7009,
  pricePerPole: 8500, minTripFeeMap: 2_260_000, minTripFeeCombo: 4_520_000, depositRateOnFloor: 0.3,
  freeRadiusKm: 20, travelRatePerKm: 10_000, longDistanceThresholdKm: 150, longDistanceSurcharge: 400_000, maxServiceRadiusKm: 400,
  cancellationCutoffHours: 24, healthClaimWindowDays: 7, mapClaimWindowDays: 7, rawImageRetentionDays: 7, reflightScheduleWindowDays: 7,
  managerCommissionRate: 0.1, localCarFuelAllowance: 150_000, monthlyFixedCost: 1_940_000, reflightReservePerFlight: 30_000,
  currency: 'VND', effectiveFrom: '2026-12-13T00:00:00Z', effectiveTo: null, createdBy: 'u1', createdAt: '2026-12-13T00:00:00Z',
  reasonCode: 'INIT', evidenceReference: null,
}

test('rate and percent conversion matches BE numeric(5,4)', async () => {
  await withModules(({ workflow }) => {
    assert.equal(workflow.rateToPercent(0.3), 30)
    assert.equal(workflow.rateToPercent(0.1234), 12.34)
    assert.equal(workflow.percentToRate(30), 0.3)
    assert.equal(workflow.percentToRate(12.5), 0.125)
    assert.throws(() => workflow.percentToRate(12.345), /2 chữ số thập phân/)
    assert.throws(() => workflow.percentToRate(Number.NaN), /hợp lệ/)
  })
})

test('section validators mirror BE ranges and ordering rules', async () => {
  await withModules(({ workflow }) => {
    assert.doesNotThrow(() => workflow.validateServicePricing(baseConfig))
    assert.throws(() => workflow.validateServicePricing({ ...baseConfig, pricePerPole: 8500.5 }), /VNĐ nguyên/)
    assert.throws(() => workflow.validateServicePricing({ ...baseConfig, depositRateOnFloor: 0 }), /1% đến 100%/)

    assert.doesNotThrow(() => workflow.validateTravel(baseConfig))
    assert.doesNotThrow(() => workflow.validateTravel({ ...baseConfig, freeRadiusKm: 150, longDistanceThresholdKm: 150, maxServiceRadiusKm: 150 }))
    assert.throws(() => workflow.validateTravel({ ...baseConfig, freeRadiusKm: 200 }), /Bán kính miễn phí/)
    assert.throws(() => workflow.validateTravel({ ...baseConfig, longDistanceThresholdKm: 500 }), /Ngưỡng công tác xa không được lớn hơn/)
    assert.throws(() => workflow.validateTravel({ ...baseConfig, freeRadiusKm: 20.555 }), /2 chữ số thập phân/)
    assert.throws(() => workflow.validateTravel({ ...baseConfig, travelRatePerKm: -1 }), /VNĐ nguyên/)
    assert.throws(() => workflow.validateTravel({ ...baseConfig, hubLatitude: 91 }), /Tọa độ trạm/)

    assert.doesNotThrow(() => workflow.validateOperationalWindows(baseConfig))
    assert.throws(() => workflow.validateOperationalWindows({ ...baseConfig, cancellationCutoffHours: 169 }), /0 đến 168 giờ/)
    assert.throws(() => workflow.validateOperationalWindows({ ...baseConfig, reflightScheduleWindowDays: 91 }), /1 đến 90 ngày/)
    assert.throws(() => workflow.validateOperationalWindows({ ...baseConfig, mapClaimWindowDays: 0 }), /1 đến 365 ngày/)

    assert.doesNotThrow(() => workflow.validateOperatingCosts(baseConfig))
    assert.throws(() => workflow.validateOperatingCosts({ ...baseConfig, managerCommissionRate: 1.1 }), /0% đến 100%/)
    assert.throws(() => workflow.validateOperatingCosts({ ...baseConfig, monthlyFixedCost: 1.5 }), /VNĐ nguyên/)

    assert.doesNotThrow(() => workflow.validateSaveAudit({ reasonCode: ' UPDATE ' }))
    assert.throws(() => workflow.validateSaveAudit({ reasonCode: '   ' }), /lý do/)
    assert.throws(() => workflow.validateSaveAudit({ reasonCode: 'x'.repeat(101) }), /100 ký tự/)
    assert.throws(() => workflow.validateSaveAudit({ reasonCode: 'OK', evidenceReference: 'x'.repeat(501) }), /500 ký tự/)

    assert.equal(workflow.rawRetentionDays({ healthClaimWindowDays: 3, mapClaimWindowDays: 7 }), 7)
  })
})

test('estimate request key only forms with package and valid coordinates', async () => {
  await withModules(({ workflow }) => {
    assert.equal(workflow.estimateRequestKey({ packageKind: 'COMBO', latitude: 10.92891, longitude: 108.10214, estimatedPoleCount: 300 }), 'COMBO|10.9289|108.1021|300')
    assert.equal(workflow.estimateRequestKey({ packageKind: 'MAP', latitude: 10.9289, longitude: 108.1021, estimatedPoleCount: 0 }), 'MAP|10.9289|108.1021|')
    assert.equal(workflow.estimateRequestKey({ packageKind: null, latitude: 10, longitude: 106 }), null)
    assert.equal(workflow.estimateRequestKey({ packageKind: 'MAP', latitude: 95, longitude: 106 }), null)
    assert.equal(workflow.estimateRequestKey({ packageKind: 'MAP', latitude: null, longitude: 106 }), null)
    assert.equal(workflow.distanceSourceLabel('FALLBACK_HAVERSINE'), 'Ước tính (đường chim bay × 1,3)')
    assert.equal(workflow.distanceSourceLabel(null), 'Chưa xác định')
    assert.match(workflow.travelRateNote(10_000), /10\.000 đ\/km \(tính theo km một chiều/)
  })
})

test('history diff lists changed fields per consecutive version', async () => {
  await withModules(({ workflow }) => {
    const v2 = { ...baseConfig, versionNumber: 2, changedSection: 'SERVICE_PRICING', pricePerPole: 9000, depositRateOnFloor: 0.35 }
    const v3 = { ...v2, versionNumber: 3, changedSection: 'TRAVEL', freeRadiusKm: 25 }
    assert.deepEqual(workflow.diffPricingVersions(null, baseConfig), [])
    assert.deepEqual(workflow.diffPricingVersions(baseConfig, v2), [
      { field: 'pricePerPole', label: 'Đơn giá mỗi trụ/lượt', before: '8.500 đ', after: '9.000 đ' },
      { field: 'depositRateOnFloor', label: 'Tỷ lệ cọc trên phí sàn', before: '30%', after: '35%' },
    ])
    const rows = workflow.pricingHistoryWithChanges([baseConfig, v3, v2])
    assert.deepEqual(rows.map(row => row.version.versionNumber), [3, 2, 1])
    assert.deepEqual(rows[0].changes.map(change => change.field), ['freeRadiusKm'])
    assert.equal(rows[2].changes, null)
    // Thiếu phiên bản liền trước (limit cắt ngang) thì không so sánh nhầm với bản cũ hơn.
    assert.equal(workflow.pricingHistoryWithChanges([v3, baseConfig])[0].changes, null)
    assert.equal(workflow.changedSectionLabels.OPERATING_COSTS, 'Chi phí nội bộ')
  })
})

test('pricing errors map by BE error code, not by status', async () => {
  await withModules(({ workflow, ApiError }) => {
    assert.match(workflow.pricingError(new ApiError(409, 'Expected policy predecessor version 1, but found 2.', 'BusinessPolicy.PredecessorMismatch')), /người khác thay đổi/)
    assert.ok(workflow.isPricingConflict(new ApiError(409, 'x', 'BusinessPolicy.ConcurrentUpdate')))
    assert.match(workflow.pricingError(new ApiError(429, 'Không thể xử lý yêu cầu.')), /quá nhanh/)
    const outOfRange = new ApiError(422, 'Khoảng cách 1700 km (GEOAPIFY) vượt quá bán kính phục vụ tối đa (400 km). Hệ thống không tiếp nhận đơn ngoài phạm vi này.', 'SurveyRequest.OutOfServiceRange')
    assert.ok(workflow.isOutOfServiceRange(outOfRange))
    assert.equal(workflow.pricingError(outOfRange), outOfRange.message)
    assert.match(workflow.pricingError(new ApiError(422, 'x', 'SurveyPricingConfig.ConstraintViolation')), /vượt giới hạn/)
    assert.match(workflow.pricingError(new ApiError(409, 'x', 'SurveyRequest.PricingOverrideNotAllowed')), /đang chờ hoặc đang xét duyệt/)
    assert.equal(workflow.pricingError(new ApiError(403, 'Forbidden')), 'Bạn không có quyền thực hiện thao tác này.')
  })
})

test('pricing API uses V3 routes, methods and normalized bodies', async () => {
  await withModules(async ({ api }) => {
    const calls = []
    globalThis.fetch = async (input, options) => {
      const url = new URL(input)
      calls.push({ path: url.pathname + url.search, method: options.method ?? 'GET', auth: options.headers.Authorization, body: options.body ? JSON.parse(options.body) : undefined })
      return Response.json({})
    }

    await api.estimatePricing({ packageKind: 'COMBO', destinationLatitude: 10.9, destinationLongitude: 108.1, estimatedPoleCount: null })
    await api.adminEstimatePricing('t', { packageKind: 'MAP', destinationLatitude: 10.9, destinationLongitude: 108.1, estimatedPoleCount: 120, overrideDistanceKm: 200, overrideLongDistanceSurcharge: null })
    await api.getPricingConfig('t')
    await api.getPricingHistory('t', 50)
    await api.getPricingSection('t', 'operational-windows')
    await api.savePricingSection('t', 'travel', { ...baseConfig, reasonCode: '  UPDATE_TRAVEL  ', evidenceReference: '   ', expectedLatestVersion: 3 })
    await api.overrideRequestPricing('t', 'req/1', { overrideDistanceKm: 150, expectedVersion: 7, reason: ' Đo lại theo Google Maps ' })
    assert.throws(() => api.getPricingHistory('t', 101), /1 đến 100/)

    const root = '/api/v3/system-admin/commercial-policies'
    assert.deepEqual(calls.map(call => [call.method, call.path]), [
      ['POST', '/api/v3/catalog/pricing-estimate'],
      ['POST', `${root}/pricing-estimate`],
      ['GET', `${root}/pricing-config`],
      ['GET', `${root}/pricing-config/history?limit=50`],
      ['GET', `${root}/pricing-config/operational-windows`],
      ['PUT', `${root}/pricing-config/travel`],
      ['PUT', '/api/v3/system-admin/survey-requests/req%2F1/pricing-override'],
    ])
    assert.equal(calls[0].auth, undefined)
    assert.ok(calls.slice(1).every(call => call.auth === 'Bearer t'))
    assert.deepEqual(calls[0].body, { packageKind: 'COMBO', destinationLatitude: 10.9, destinationLongitude: 108.1 })
    assert.deepEqual(calls[1].body, { packageKind: 'MAP', destinationLatitude: 10.9, destinationLongitude: 108.1, estimatedPoleCount: 120, overrideDistanceKm: 200 })
    assert.deepEqual(calls[5].body, {
      hubLatitude: 10.7769, hubLongitude: 106.7009, freeRadiusKm: 20, travelRatePerKm: 10_000,
      longDistanceThresholdKm: 150, longDistanceSurcharge: 400_000, maxServiceRadiusKm: 400,
      reasonCode: 'UPDATE_TRAVEL', expectedLatestVersion: 3, evidenceReference: null,
    })
    assert.deepEqual(calls[6].body, { overrideDistanceKm: 150, expectedVersion: 7, reason: 'Đo lại theo Google Maps', overrideLongDistanceSurcharge: null, evidenceReference: null })
  })
})

test('section form converts percent and hub coordinates both ways and validates', async () => {
  await withModules(({ workflow }) => {
    const service = workflow.sectionToForm('service-pricing', baseConfig)
    assert.deepEqual(service, { pricePerPole: 8500, minTripFeeMap: 2_260_000, minTripFeeCombo: 4_520_000, depositRateOnFloor: 30 })
    assert.deepEqual(workflow.formToSection('service-pricing', { ...service, depositRateOnFloor: 35 }),
      { pricePerPole: 8500, minTripFeeMap: 2_260_000, minTripFeeCombo: 4_520_000, depositRateOnFloor: 0.35 })

    const travel = workflow.sectionToForm('travel', baseConfig)
    assert.equal(travel.latitude, '10.7769')
    assert.equal(travel.longitude, '106.7009')
    assert.equal('hubLatitude' in travel, false)
    const parsed = workflow.formToSection('travel', { ...travel, latitude: '10,8' })
    assert.equal(parsed.hubLatitude, 10.8)
    assert.equal(parsed.hubLongitude, 106.7009)
    assert.throws(() => workflow.formToSection('travel', { ...travel, freeRadiusKm: 200 }), /Bán kính miễn phí không được lớn hơn ngưỡng/)
    assert.throws(() => workflow.formToSection('travel', { ...travel, latitude: '' }), /Vĩ độ/)

    const costs = workflow.sectionToForm('operating-costs', baseConfig)
    assert.equal(costs.managerCommissionRate, 10)
    assert.throws(() => workflow.formToSection('operating-costs', { ...costs, monthlyFixedCost: null }), /chi phí cố định/)
    assert.throws(() => workflow.formToSection('operational-windows', { ...workflow.sectionToForm('operational-windows', baseConfig), cancellationCutoffHours: 200 }), /0 đến 168/)
  })
})

test('section changes, expected version and field errors', async () => {
  await withModules(({ workflow, ApiError }) => {
    const next = { ...baseConfig, travelRatePerKm: 12_000 }
    assert.deepEqual(workflow.sectionChanges('travel', baseConfig, next).map(change => [change.field, change.before, change.after]),
      [['travelRatePerKm', '10.000 đ', '12.000 đ']])
    assert.deepEqual(workflow.sectionChanges('service-pricing', baseConfig, next), [])

    assert.equal(workflow.expectedVersionOf({ versionNumber: 0, source: 'DEFAULT_CONFIG' }), 0)
    assert.equal(workflow.expectedVersionOf({ versionNumber: 3, source: 'DATABASE' }), 3)

    const error = new ApiError(400, 'Invalid', undefined, undefined, { FreeRadiusKm: ['quá lớn'], 'body.HubLatitude': ['sai'], PricePerPole: ['x'] })
    assert.deepEqual(workflow.pricingFieldErrors('travel', error), [{ name: 'freeRadiusKm', errors: ['quá lớn'] }, { name: 'latitude', errors: ['sai'] }])
    assert.deepEqual(workflow.pricingFieldErrors('travel', new Error('x')), [])
  })
})

// Ca tham chiếu §2: COMBO, 300 trụ, 200 km, giá mặc định.
const referenceEstimate = {
  packageKind: 'COMBO', distanceKm: 200, distanceSource: 'MANUAL_OVERRIDE', estimatedDriveDurationMinutes: null,
  isServiceable: true, outOfRangeMessage: null, pricePerPolePerService: 8500, minimumTripFee: 4_520_000,
  travelFee: 2_200_000, depositServicePart: 1_356_000, depositAmount: 3_556_000, estimatedPoleCount: 300,
  estimatedServiceFee: 5_100_000, estimatedTotalInvoice: 7_300_000, estimatedRemainingBalance: 3_744_000,
  currency: 'VND', taxAndPaymentNote: 'Giá chưa bao gồm thuế VAT',
}

test('simulation request mirrors BE admin estimate limits', async () => {
  await withModules(({ workflow }) => {
    assert.deepEqual(workflow.simulationRequest({ packageKind: 'COMBO', latitude: '10,7769', longitude: '106.7009', estimatedPoleCount: 300, overrideDistanceKm: 200, overrideLongDistanceSurcharge: null }),
      { packageKind: 'COMBO', destinationLatitude: 10.7769, destinationLongitude: 106.7009, estimatedPoleCount: 300, overrideDistanceKm: 200 })
    assert.deepEqual(workflow.simulationRequest({ packageKind: 'MAP', latitude: 10, longitude: 106, estimatedPoleCount: '', overrideDistanceKm: undefined, overrideLongDistanceSurcharge: 0 }),
      { packageKind: 'MAP', destinationLatitude: 10, destinationLongitude: 106, overrideLongDistanceSurcharge: 0 })
    assert.throws(() => workflow.simulationRequest({ latitude: 10, longitude: 106 }), /Chọn gói/)
    assert.throws(() => workflow.simulationRequest({ packageKind: 'MAP', latitude: 95, longitude: 106 }), /Vĩ độ/)
    assert.throws(() => workflow.simulationRequest({ packageKind: 'MAP', latitude: 10, longitude: 106, estimatedPoleCount: 1.5 }), /Số trụ/)
    assert.throws(() => workflow.simulationRequest({ packageKind: 'MAP', latitude: 10, longitude: 106, overrideDistanceKm: 5001 }), /5\.000 km/)
    assert.throws(() => workflow.simulationRequest({ packageKind: 'MAP', latitude: 10, longitude: 106, overrideLongDistanceSurcharge: 1.5 }), /Phụ phí/)
  })
})

test('estimate explanation matches the reference case and floor rules', async () => {
  await withModules(({ workflow }) => {
    const explained = workflow.explainEstimate(referenceEstimate, baseConfig, 0.3)
    assert.equal(explained.unitRate, 17_000)
    assert.equal(explained.floorApplied, false)
    assert.equal(explained.serviceFeeNote, 'max(phí sàn 4.520.000 đ; 300 trụ × 17.000 đ)')
    assert.equal(explained.travelFeeNote, '(200 − 20) km × 10.000 đ + phụ phí công tác xa 400.000 đ')
    assert.equal(explained.depositNote, '30% × phí sàn 4.520.000 đ')

    const floor = workflow.explainEstimate({ ...referenceEstimate, estimatedPoleCount: 100, estimatedServiceFee: 4_520_000 }, baseConfig, 0.3)
    assert.equal(floor.floorApplied, true)
    assert.match(floor.serviceFeeNote, /áp dụng phí sàn$/)
    assert.equal(workflow.explainEstimate({ ...referenceEstimate, estimatedPoleCount: null }, null, null).serviceFeeNote, 'Chưa nhập số trụ: tạm tính bằng phí sàn')

    // Override phụ phí xa = 0; khoảng cách dưới ngưỡng không có phụ phí; trong bán kính miễn phí.
    assert.equal(workflow.explainEstimate({ ...referenceEstimate, travelFee: 1_800_000 }, baseConfig, 0.3, 0).travelFeeNote, '(200 − 20) km × 10.000 đ')
    assert.equal(workflow.explainEstimate({ ...referenceEstimate, distanceKm: 150, travelFee: 1_300_000 }, baseConfig, 0.3).travelFeeNote, '(150 − 20) km × 10.000 đ')
    assert.equal(workflow.explainEstimate({ ...referenceEstimate, distanceKm: 12.5, travelFee: 0 }, baseConfig, 0.3).travelFeeNote, 'Trong bán kính miễn phí 20 km')
    // Số không khớp (bảng giá vừa đổi) thì không hiện diễn giải, chỉ hiện số của BE.
    assert.equal(workflow.explainEstimate({ ...referenceEstimate, travelFee: 2_000_000 }, baseConfig, 0.3).travelFeeNote, null)
  })
})

test('intake estimate helpers: farm center, coordinate parsing and submit blocking', async () => {
  await withModules(({ workflow }) => {
    assert.deepEqual(workflow.farmCenter({ type: 'Point', coordinates: [106.7, 10.8] }), { latitude: 10.8, longitude: 106.7 })
    assert.equal(workflow.farmCenter(null), null)
    assert.equal(workflow.farmCenter({ type: 'Point', coordinates: [200, 10] }), null)
    assert.equal(workflow.coordinateOrNull('10,5', 'latitude'), 10.5)
    assert.equal(workflow.coordinateOrNull('', 'latitude'), null)
    assert.equal(workflow.coordinateOrNull('abc', 'longitude'), null)
    assert.equal(workflow.coordinateOrNull('95', 'latitude'), null)
    const outside = { isServiceable: false }
    assert.equal(workflow.estimateBlocksSubmit(outside, 'k1', 'k1'), true)
    // Kết quả cũ (thông số đã đổi, đang chờ debounce/tải) không được khóa nút.
    assert.equal(workflow.estimateBlocksSubmit(outside, 'k1', 'k2'), false)
    assert.equal(workflow.estimateBlocksSubmit(outside, null, 'k1'), false)
    assert.equal(workflow.estimateBlocksSubmit({ isServiceable: true }, 'k1', 'k1'), false)
    assert.equal(workflow.estimateBlocksSubmit(undefined, 'k1', 'k1'), false)
  })
})

test('pricing override body mirrors BE limits and keeps the opened request version', async () => {
  await withModules(({ workflow }) => {
    assert.equal(workflow.canOverrideRequestPricing('SUBMITTED'), true)
    assert.equal(workflow.canOverrideRequestPricing('UNDER_REVIEW'), true)
    assert.equal(workflow.canOverrideRequestPricing('APPROVED'), false)
    assert.deepEqual(workflow.pricingOverrideBody({ overrideDistanceKm: 150, reason: '  Đo lại bằng Google Maps ', evidenceReference: ' ' }, 7),
      { overrideDistanceKm: 150, overrideLongDistanceSurcharge: null, expectedVersion: 7, reason: 'Đo lại bằng Google Maps', evidenceReference: null })
    assert.equal(workflow.pricingOverrideBody({ overrideDistanceKm: 0, overrideLongDistanceSurcharge: 0, reason: 'x' }, 0).overrideLongDistanceSurcharge, 0)
    assert.throws(() => workflow.pricingOverrideBody({ reason: 'x' }, 1), /khoảng cách thực tế/)
    assert.throws(() => workflow.pricingOverrideBody({ overrideDistanceKm: 5000.5, reason: 'x' }, 1), /5\.000 km/)
    assert.throws(() => workflow.pricingOverrideBody({ overrideDistanceKm: 10, overrideLongDistanceSurcharge: 10.5, reason: 'x' }, 1), /Phụ phí/)
    assert.throws(() => workflow.pricingOverrideBody({ overrideDistanceKm: 10, reason: '  ' }, 1), /lý do/)
    assert.throws(() => workflow.pricingOverrideBody({ overrideDistanceKm: 10, reason: 'x'.repeat(501) }, 1), /lý do/)
  })
})

test('invoice breakdown follows BE CalculateTotal: floor, travel fee and zero poles', async () => {
  await withModules(({ workflow }) => {
    // Ca §2: COMBO 300 trụ / 200 km (đơn giá 8.500 × 2), tổng 7.300.000.
    const combo = { verifiedBillablePoleCount: 300, pricePerPole: 17_000, totalAmount: 7_300_000, minimumTripFee: 4_520_000, travelFee: 2_200_000,
      comboPricing: { mappingSubtotal: 2_550_000, plantHealthSubtotal: 2_550_000 } }
    const reference = workflow.invoiceBreakdown(combo)
    assert.deepEqual([reference.poleTotal, reference.serviceFee, reference.floorApplied, reference.consistent, reference.hasDynamicLines], [5_100_000, 5_100_000, false, true, true])
    // 100 trụ: tiền theo trụ 1.700.000 < phí sàn → áp dụng phí sàn.
    const floor = workflow.invoiceBreakdown({ ...combo, verifiedBillablePoleCount: 100, comboPricing: { mappingSubtotal: 850_000, plantHealthSubtotal: 850_000 }, totalAmount: 6_720_000 })
    assert.deepEqual([floor.serviceFee, floor.floorApplied, floor.consistent], [4_520_000, true, true])
    // 0 trụ: phí dịch vụ 0, chỉ còn T(d).
    const zero = workflow.invoiceBreakdown({ ...combo, verifiedBillablePoleCount: 0, comboPricing: { mappingSubtotal: 0, plantHealthSubtotal: 0 }, totalAmount: 2_200_000 })
    assert.deepEqual([zero.serviceFee, zero.zeroPoles, zero.floorApplied, zero.consistent], [0, true, false, true])
    // Hóa đơn chỉ theo trụ (không có trường mới).
    const legacy = workflow.invoiceBreakdown({ verifiedBillablePoleCount: 400, pricePerPole: 5000, totalAmount: 2_000_000 })
    assert.deepEqual([legacy.hasDynamicLines, legacy.consistent], [false, true])
    // Không khớp tổng BE → không diễn giải.
    assert.equal(workflow.invoiceBreakdown({ ...combo, totalAmount: 7_000_000 }).consistent, false)
  })
})

test('cancellation preview follows BE CancellationSettlementCalculator', async () => {
  await withModules(({ workflow }) => {
    // Đơn COMBO 200 km đã thu đủ cọc 3.556.000 (phần sàn 1.356.000 + T(d) 2.200.000).
    const order = { depositAmount: 3_556_000, depositServicePart: 1_356_000, paidAmount: 3_556_000 }
    const pick = preview => [preview.retained, preview.refund]
    assert.deepEqual(pick(workflow.cancellationPreview('CUSTOMER_BEFORE_CAPTURE', order)), [1_356_000, 2_200_000])
    assert.deepEqual(pick(workflow.cancellationPreview('SERVICE_FAILURE', order)), [0, 3_556_000])
    assert.deepEqual(pick(workflow.cancellationPreview('CUSTOMER_VIOLATION', order)), [3_556_000, 0])
    assert.deepEqual(pick(workflow.cancellationPreview('OPERATIONAL_POSTPONEMENT', order)), [3_556_000, 0])
    assert.deepEqual(pick(workflow.cancellationPreview('OPERATIONAL_POSTPONEMENT', order, true)), [0, 3_556_000])
    // Chưa thu cọc / đơn cũ không có phần sàn / thu vượt cọc.
    assert.deepEqual(pick(workflow.cancellationPreview('CUSTOMER_BEFORE_CAPTURE', { ...order, paidAmount: 0 })), [0, 0])
    assert.deepEqual(pick(workflow.cancellationPreview('SERVICE_FAILURE', { ...order, depositServicePart: null })), [3_556_000, 0])
    assert.equal(workflow.cancellationPreview('CUSTOMER_VIOLATION', { ...order, paidAmount: 4_000_000 }).blocked, true)
    const text = workflow.cancellationPreviewText(workflow.cancellationPreview('CUSTOMER_BEFORE_CAPTURE', order))
    assert.match(text, /giữ lại 1\.356\.000.*hoàn 2\.200\.000/)
    assert.match(workflow.cancellationPreviewText(workflow.cancellationPreview('CUSTOMER_VIOLATION', order)), /giữ lại và không hoàn tiền/)
    assert.match(workflow.cancellationPreviewText(workflow.cancellationPreview('CUSTOMER_VIOLATION', { ...order, paidAmount: 0 })), /chưa thu tiền cọc/)
    assert.match(workflow.cancellationResultText({ refundAmount: 2_200_000, retainedAmount: 1_356_000 }), /Giữ lại 1\.356\.000.*hoàn 2\.200\.000/)
    assert.equal(workflow.cancellationResultText({ success: true }), 'Đã hủy đơn khảo sát')
  })
})
