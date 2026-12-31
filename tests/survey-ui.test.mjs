import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('survey screens render real BE response shapes for public, Admin, Owner and Manager', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  try {
    const { AuthProvider } = await server.ssrLoadModule('/src/features/auth/AuthContext.tsx')
    const { ManagersPage } = await server.ssrLoadModule('/src/features/surveys/ManagersPage.tsx')
    const { PricingConfigPage } = await server.ssrLoadModule('/src/features/surveys/PricingConfigPage.tsx')
    const { SurveyIntakePage } = await server.ssrLoadModule('/src/features/surveys/SurveyIntakePage.tsx')
    const { SurveyReceiptQuote } = await server.ssrLoadModule('/src/features/surveys/SurveyReceiptQuote.tsx')
    const { RequestsPage, RequestDetailPage } = await server.ssrLoadModule('/src/features/surveys/RequestsPage.tsx')
    const { readableCode } = await server.ssrLoadModule('/src/components/RecordReference.tsx')
    assert.equal(readableCode('FARM-01A17D91FC96732ABAFF93FB21B78D89'), null)
    assert.equal(readableCode('8394b473-54c7-44b9-84c7-b25f95127d2a'), null)
    for (const code of ['TAN AN', 'ANPHU', 'SR-20261027-001', 'tree_r1_c2']) assert.equal(readableCode(code), code)
    const { SystemOrdersPage } = await server.ssrLoadModule('/src/features/surveys/SystemOrdersPage.tsx')
    const { ManagerFarmsPage } = await server.ssrLoadModule('/src/features/surveys/ManagerFarmsPage.tsx')
    const { ManagerFarmDetailPage } = await server.ssrLoadModule('/src/features/surveys/ManagerFarmDetailPage.tsx')
    const { ManagerOrdersPage, ManagerOrderDetailPage } = await server.ssrLoadModule('/src/features/surveys/ManagerOrdersPage.tsx')
    const { V3CaptureFlightActions } = await server.ssrLoadModule('/src/features/missions/V3CaptureFlightActions.tsx')
    const { PlantHealthPage } = await server.ssrLoadModule('/src/features/surveys/PlantHealthPage.tsx')
    const { ApiError } = await server.ssrLoadModule('/src/api/client.ts')
    const adminToken = 'header.' + Buffer.from(JSON.stringify({ sub: '8394b473-54c7-44b9-84c7-b25f95127d2a' })).toString('base64url') + '.signature'
    const sessionFor = role => ({ role, fullName: 'Test user', email: 'test@example.test', phone: null, accessToken: role === 'SYSTEM_ADMIN' ? adminToken : 'test-token', expiresAt: '2099-01-01T00:00:00Z', tenant: role === 'OWNER' || role === 'MEMBER' ? { id: 'tenant', code: 'TEST', name: 'Test tenant' } : null })
    const clients = []
    function render(Component, role, data, props = {}, path = '/') {
      Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => role ? JSON.stringify(sessionFor(role)) : null } })
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity, staleTime: Infinity } } })
      clients.push(client)
      for (const [key, value] of data) {
        if (value instanceof Error) client.getQueryCache().build(client, { queryKey: key }).setState({ status: 'error', error: value, fetchStatus: 'idle' })
        else client.setQueryData(key, value)
      }
      return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [path] }, h(AuthProvider, null, h(Routes, null, h(Route, { path: path.startsWith('/system/survey-requests/') ? '/system/survey-requests/:requestId' : path.startsWith('/manager/farms/') ? '/manager/farms/:farmId' : path.startsWith('/manager/orders/') ? '/manager/orders/:orderId' : '*', element: h(Component, props) }))))))
    }
    const manager = { id: 'manager', userId: 'user', email: 'manager@example.test', fullName: 'Manager One', status: 'ACTIVE', availability: 'AVAILABLE', version: 7 }
    const managers = render(ManagersPage, 'SYSTEM_ADMIN', [[['system-managers', 1, { status: '', availability: '' }], { items: [manager], totalCount: 1 }]])
    assert.match(managers, /Manager One/)
    assert.doesNotMatch(managers, /Chứng chỉ|chứng chỉ/)
    assert.match(managers, /Mời quản lý vận hành/)
    assert.match(managers, /Phân công nông trại/)
    const policyKey = ['v3-commercial-policies']
    const pricingDefaults = [
      [['v3-pricing-config', 'service-pricing'], {
        configId: null, versionNumber: 0, source: 'DEFAULT_CONFIG', pricePerPole: 8500, minTripFeeMap: 2_260_000, minTripFeeCombo: 4_520_000, depositRateOnFloor: 0.3,
        currency: 'VND', effectiveFrom: null, reasonCode: null, evidenceReference: null,
      }],
      [['v3-pricing-config', 'operational-windows'], {
        configId: null, versionNumber: 0, source: 'DEFAULT_CONFIG', cancellationCutoffHours: 24, healthClaimWindowDays: 7, mapClaimWindowDays: 14, reflightScheduleWindowDays: 10,
        rawImageRetentionDays: 14, effectiveFrom: null, reasonCode: null, evidenceReference: null,
      }],
    ]
    const emptyPolicy = { services: [], revisions: [], prices: [], deposits: [], claims: [], cancellations: [], bundles: [], activation: null }
    const emptyCatalogue = render(PricingConfigPage, 'SYSTEM_ADMIN', [...pricingDefaults, [policyKey, emptyPolicy]], {}, '/system/pricing-config?tab=services')
    assert.match(emptyCatalogue, /Dịch vụ &amp; bảng giá/)
    assert.match(emptyCatalogue, /Khởi tạo nhanh gói hệ thống/)
    assert.match(emptyCatalogue, /Tạo dịch vụ MAP/)
    assert.match(emptyCatalogue, /Tạo dịch vụ COMBO/)
    assert.match(emptyCatalogue, /Đăng ký công khai đang đóng/)
    assert.doesNotMatch(emptyCatalogue, /Thiết lập gói hệ thống/)
    assert.doesNotMatch(emptyCatalogue, /Ban hành gói chính sách/)
    assert.doesNotMatch(emptyCatalogue, /Đơn giá khởi tạo/)
    const version = { versionNumber: 1, effectiveFrom: '2020-10-16T00:00:00Z', effectiveTo: null }
    const commercial = {
      services: [{ id: 'v3-map', code: 'MAP', name: 'Bản đồ', description: 'Mô tả', status: 'ACTIVE' }],
      revisions: [{ ...version, id: 'revision', surveyServiceId: 'v3-map', name: 'Bản đồ nền đang cung cấp', description: 'Mô tả dịch vụ bản đồ', mapsPoles: true, screensDisease: false }],
      prices: [{ ...version, id: 'price', surveyServiceId: 'v3-map', pricePerPole: 1500, currency: 'VND' }],
      deposits: [{ ...version, id: 'deposit', amount: 500000, currency: 'VND' }],
      claims: [{ ...version, id: 'claim', calendarWindowDays: 7, excludeNoticeDate: true, timeZoneId: 'Asia/Ho_Chi_Minh' }],
      cancellations: [{ ...version, id: 'cancel', refundableBeforeCapture: true, retainDepositAfterCapture: true, allowedFreeNoShowReschedules: 1, ownerCancellationCutoffHours: 24, operationalPostponementRefundable: true, serviceFailureRefundable: true }],
      bundles: [{ ...version, id: 'bundle', serviceRevisionIds: ['revision'], surveyDepositPolicyId: 'deposit', claimPolicyId: 'claim', cancellationPolicyId: 'cancel' }],
      activation: { activeBusinessPolicyVersionId: 'bundle', lastDecisionId: 'decision', publicIntakeEnabled: true, captureEnabled: true, releaseEnabled: true },
    }
    const configured = render(PricingConfigPage, 'SYSTEM_ADMIN', [...pricingDefaults, [policyKey, commercial]], {}, '/system/pricing-config?tab=services')
    assert.match(configured, /Bản đồ nền đang cung cấp/)
    assert.match(configured, /Mô tả dịch vụ bản đồ/)
    assert.match(configured, /Sửa tên &amp; mô tả/)
    assert.match(configured, /Gói đang áp dụng: v1 · MAP/)
    assert.doesNotMatch(configured, /Thiết lập gói hệ thống/)
    assert.doesNotMatch(configured, /Đơn giá khởi tạo/)
    assert.doesNotMatch(configured, /Tiền cọc cố định/)
    assert.doesNotMatch(configured, /Khởi tạo nhanh gói hệ thống/)
    assert.doesNotMatch(configured, /500\.000/)
    assert.doesNotMatch(configured, /7 ngày lịch/)
    assert.doesNotMatch(configured, /Đơn giá hiện hành/)
    assert.match(configured, /Đăng ký công khai đang mở/)
    assert.match(configured, /Cập nhật trạng thái hoạt động/)
    const pendingSyncPolicy = {
      ...commercial,
      revisions: [
        { ...version, versionNumber: 2, id: 'revision-v2', surveyServiceId: 'v3-map', name: 'Bản đồ mới v2', description: 'Mô tả v2', mapsPoles: true, screensDisease: false },
        ...commercial.revisions,
      ],
    }
    const pendingSyncView = render(PricingConfigPage, 'SYSTEM_ADMIN', [...pricingDefaults, [policyKey, pendingSyncPolicy]], {}, '/system/pricing-config?tab=services')
    assert.match(pendingSyncView, /Nội dung dịch vụ mới chưa áp dụng ra trang đăng ký/)
    assert.match(pendingSyncView, /Áp dụng ngay \(Ban hành &amp; kích hoạt gói v2\)/)
    assert.match(pendingSyncView, /Mới lưu · chờ kích hoạt gói/)
    const comboPolicy = {
      ...commercial,
      services: [...commercial.services, { id: 'v3-combo', code: 'COMBO', name: 'COMBO', description: 'Gói combo', status: 'ACTIVE' }],
      prices: [...commercial.prices, { ...version, id: 'combo-price', surveyServiceId: 'v3-combo', pricePerPole: 1100, currency: 'VND' }],
    }
    const comboPrices = render(PricingConfigPage, 'SYSTEM_ADMIN', [
      ...pricingDefaults,
      [policyKey, comboPolicy],
      [['combo-price-history', 'v3-combo'], [
        { priceVersionId: 'old-combo-price', mappingPricePerPole: 100, plantHealthPricePerPole: 500 },
        { priceVersionId: 'combo-price', mappingPricePerPole: 800, plantHealthPricePerPole: 300 },
      ]],
    ], {}, '/system/pricing-config?tab=services')
    assert.doesNotMatch(comboPrices, /Tổng 1\.100/)
    assert.doesNotMatch(comboPrices, /Bản đồ · 800/)
    const expiredBundle = { ...commercial, bundles: [{ ...commercial.bundles[0], effectiveTo: '2020-10-17T00:00:00Z' }] }
    assert.match(render(PricingConfigPage, 'SYSTEM_ADMIN', [...pricingDefaults, [policyKey, expiredBundle]], {}, '/system/pricing-config?tab=services'), /Đăng ký công khai đang đóng/)
    const policyError = render(PricingConfigPage, 'SYSTEM_ADMIN', [...pricingDefaults, [policyKey, new ApiError(405, 'Method Not Allowed')]], {}, '/system/pricing-config?tab=services')
    assert.match(policyError, /Máy chủ chưa cung cấp API đọc chính sách thương mại V3/)
    assert.doesNotMatch(policyError, /Tạo dịch vụ MAP/)
    const intakeCatalogue = { pricingConfig: null, services: [{ surveyServiceId: 'v3-map', code: 'MAP', name: 'Chỉ bay bản đồ', description: 'Bản đồ và đếm trụ', pricePerPole: 1500, currency: 'VND', minimumTripFee: 2_260_000, preliminaryLimitations: [] }] }
    const intake = render(SurveyIntakePage, null, [[['survey-intake-catalogue'], intakeCatalogue]])
    // T6: không còn "Cọc khảo sát X" cố định; khung dự toán chờ đủ gói + vị trí.
    assert.doesNotMatch(intake, /Cọc khảo sát/)
    assert.match(intake, /Dự toán tiền cọc/)
    assert.match(intake, /Chọn dịch vụ và vị trí nông trại để xem tiền cọc/)
    assert.match(intake, /Email nhận thông báo/)
    assert.match(intake, /Gửi yêu cầu khảo sát/)
    assert.match(intake, /Mã đơn vị/)
    assert.match(intake, /Tên đơn vị/)
    assert.doesNotMatch(intake, /Xác nhận mật khẩu/)
    // Giới hạn theo hợp đồng V3: địa chỉ 500, ghi chú 2000 ký tự.
    assert.match(intake, /maxLength="500"/)
    assert.match(intake, /maxLength="2000"/)
    assert.doesNotMatch(intake, /maxLength="4000"/)
    // Biên nhận: cọc đã chốt gồm phần phí sàn + T(d), ca tham chiếu COMBO 300 trụ / 200 km.
    const receipt = render(SurveyReceiptQuote, null, [], { quote: {
      pricePerPole: 8500, currency: 'VND', depositAmount: 3_556_000, estimatedPoleCount: 300, indicativeTotalAmount: 7_300_000, evaluatedAt: '2026-12-13T00:00:00Z',
      pricingConfigVersion: 4, distanceKm: 200, distanceSource: 'GEOAPIFY', minimumTripFee: 4_520_000, travelFee: 2_200_000, depositServicePart: 1_356_000, estimatedServiceFee: 5_100_000,
    } })
    for (const text of ['Tiền cọc đã được chốt theo bảng giá v4', '200 km', 'Đường ô tô \\(Geoapify\\)', '1\\.356\\.000 đ', '2\\.200\\.000 đ', '3\\.556\\.000 đ', '7\\.300\\.000 đ', '3\\.744\\.000 đ']) assert.match(receipt, new RegExp(text), text)
    const fallbackReceipt = render(SurveyReceiptQuote, null, [], { quote: { pricePerPole: 8500, currency: 'VND', depositAmount: 1_356_000, estimatedPoleCount: null, indicativeTotalAmount: null, evaluatedAt: '2026-12-13T00:00:00Z', distanceKm: 18, distanceSource: 'FALLBACK_HAVERSINE', travelFee: 0, depositServicePart: 1_356_000 } })
    assert.match(fallbackReceipt, /bảng giá hiện hành/)
    assert.match(fallbackReceipt, /Khoảng cách đang là ước tính/)
    const closedIntake = render(SurveyIntakePage, null, [[['survey-intake-catalogue'], { services: [] }]])
    assert.match(closedIntake, /Chưa có dịch vụ nhận yêu cầu/)
    const ownerIntake = render(SurveyIntakePage, 'OWNER', [[['survey-intake-catalogue'], intakeCatalogue]], { owner: true })
    assert.match(ownerIntake, /Nông trại hiện có/)
    assert.doesNotMatch(ownerIntake, /Email nhận thông báo/)
    assert.doesNotMatch(ownerIntake, /Mã đơn vị/)
    const forbidden = render(SurveyIntakePage, 'MEMBER', [], { owner: true })
    assert.match(forbidden, /Bạn không có quyền truy cập/)
    const requests = render(RequestsPage, 'SYSTEM_ADMIN', [[['survey-requests', 1, { status: '', kind: '' }], { items: [{ id: 'request', requestNumber: 'SR-TEST', kind: 'NEW_CUSTOMER', status: 'SUBMITTED', farmName: 'Farm One', applicantName: 'PrivateApplicantName', tenantCode: 'ANPHU', tenantName: 'An Phu', surveyServiceCode: 'PLANT_HEALTH', createdAt: '2026-10-16T00:00:00Z', version: 9 }], totalCount: 1 }]])
    assert.match(requests, /SR-TEST/)
    assert.match(requests, /Chờ xét duyệt/)
    assert.match(requests, /ANPHU/)
    assert.match(requests, /An Phu/)
    assert.doesNotMatch(requests, /PrivateApplicantName/)
    const generatedRequestNumber = 'SR-01a17d980ea67991a9e84f9fd7351f07'
    const generatedRequest = { id: 'request', requestNumber: generatedRequestNumber, kind: 'NEW_CUSTOMER', status: 'APPROVED', farmName: 'Tam Vu', surveyServiceName: 'Plant Health Survey', tenantName: 'Tam Vu', tenantCode: 'TAMVU2', applicantName: 'Owner', applicantEmail: 'owner@example.test', applicantPhone: '0900000000', farmAddress: '123 Tam Vu', approximateAreaHa: 2, candidateLocation: { latitude: 11, longitude: 108 }, createdAt: '2026-10-27T13:41:19Z', reviews: [] }
    const generatedRequestDetail = render(RequestDetailPage, 'SYSTEM_ADMIN', [[['survey-request', 'request'], generatedRequest]], {}, '/system/survey-requests/request')
    assert.match(generatedRequestDetail, /<h1>Yêu cầu khảo sát · Tam Vu<\/h1>/)
    assert.match(generatedRequestDetail, /Sao chép mã yêu cầu/)
    assert.doesNotMatch(generatedRequestDetail.replace(/<[^>]*>/g, ''), new RegExp(generatedRequestNumber))
    // T7: khối "Báo giá đã chốt". Đã duyệt thì không còn nút chỉnh khoảng cách.
    const lockedQuote = { pricePerPole: 8500, currency: 'VND', depositAmount: 3_556_000, estimatedPoleCount: 300, indicativeTotalAmount: 7_300_000, evaluatedAt: '2026-12-13T00:00:00Z',
      pricingConfigVersion: 4, distanceKm: 200, distanceSource: 'FALLBACK_HAVERSINE', minimumTripFee: 4_520_000, travelFee: 2_200_000, depositServicePart: 1_356_000, estimatedServiceFee: 5_100_000 }
    assert.match(generatedRequestDetail, /Yêu cầu này chưa có báo giá đã chốt/)
    const approvedQuote = render(RequestDetailPage, 'SYSTEM_ADMIN', [[['survey-request', 'request'], { ...generatedRequest, indicativeQuote: lockedQuote }]], {}, '/system/survey-requests/request')
    assert.match(approvedQuote, /Bảng giá v4/)
    assert.match(approvedQuote, /3\.556\.000 đ/)
    assert.doesNotMatch(approvedQuote, /Điều chỉnh khoảng cách/)
    assert.doesNotMatch(approvedQuote, /Khoảng cách là ước tính/)
    const reviewingQuote = render(RequestDetailPage, 'SYSTEM_ADMIN', [[['survey-request', 'request'], { ...generatedRequest, status: 'UNDER_REVIEW', surveyServiceCode: 'COMBO', version: 5, indicativeQuote: lockedQuote }]], {}, '/system/survey-requests/request')
    assert.match(reviewingQuote, /Điều chỉnh khoảng cách/)
    assert.match(reviewingQuote, /Khoảng cách là ước tính, nên kiểm tra trước khi duyệt/)
    const overridden = render(RequestDetailPage, 'SYSTEM_ADMIN', [[['survey-request', 'request'], { ...generatedRequest, status: 'SUBMITTED', indicativeQuote: { ...lockedQuote, distanceKm: 150, distanceSource: 'MANUAL_OVERRIDE', overriddenAt: '2026-12-13T02:00:00Z', overrideReason: 'Đo lại lộ trình' } }]], {}, '/system/survey-requests/request')
    assert.match(overridden, /Đã chỉnh tay khoảng cách lúc/)
    assert.match(overridden, /Lý do: Đo lại lộ trình/)
    assert.match(overridden, /Đã chỉnh tay/)
    const farms = render(ManagerFarmsPage, 'SYSTEM_MANAGER', [[['manager-assigned-farms'], [{ farmId: 'farm', tenantId: 'tenant', code: 'FARM', name: 'Farm One', address: null, areaHectares: null, assignedAt: '2026-10-16T00:00:00Z' }]]])
    assert.match(farms, /Farm One/)
    assert.match(farms, /Nông trại phụ trách/)
    assert.match(farms, /href="\/manager\/farms\/farm"/)
    assert.match(farms, /Xem chi tiết/)
    const assignment = { farmId: 'farm', tenantId: 'tenant', code: 'FARM', name: 'Farm One', address: 'Long An', areaHectares: 2.5, assignedAt: '2026-10-16T00:00:00Z' }
    const detail = { farmId: 'farm', tenantId: 'tenant', code: 'FARM', name: 'Farm One', address: 'Long An', areaHectares: 2.5, centerPoint: { type: 'Point', coordinates: [108.1, 10.9] }, approvedBoundary: null, zones: [], publishedBaseMap: null, version: 413, status: 'ACTIVE' }
    const renderDetail = (value, assignments = [assignment]) => render(ManagerFarmDetailPage, 'SYSTEM_MANAGER', [[['manager-assigned-farms'], assignments], [['manager-farm-context', 'farm'], value], [['farm-boundary-exceptions', 'farm', ''], []]], {}, '/manager/farms/farm')
    const farmDetail = renderDetail(detail)
    assert.match(farmDetail, /Tọa độ tâm/)
    assert.match(farmDetail, /10\.9000000, 108\.1000000/)
    assert.match(farmDetail, /Chỉnh sửa nông trại/)
    const generatedFarmCode = 'FARM-01A17D91FC96732ABAFF93FB21B78D89'
    assert.doesNotMatch(renderDetail({ ...detail, code: generatedFarmCode }).replace(/<[^>]*>/g, ''), new RegExp(generatedFarmCode))
    assert.doesNotMatch(farmDetail, /Chưa thể sửa thông tin chung/)
    for (const [error, expected] of [
      [new ApiError(403, 'Forbidden', undefined, 'read-trace'), /Bạn không có quyền thực hiện thao tác này/],
      [new ApiError(401, 'Tenant context required', 'Tenant.ContextRequired', 'read-trace'), /read-trace/],
    ]) {
      const blocked = renderDetail(error)
      assert.match(blocked, expected)
      assert.doesNotMatch(blocked, /Chỉnh sửa nông trại/)
    }
    for (const changes of [{ version: undefined }, { centerPoint: undefined }, { tenantId: 'other' }]) {
      const incomplete = renderDetail({ ...detail, ...changes })
      assert.match(incomplete, /Thiếu phiên bản nông trại|Chưa thể sửa thông tin chung|không khớp phân công/)
    }
    const unassigned = renderDetail(detail, [])
    assert.match(unassigned, /không có trong danh sách bạn đang được phân công/)
    assert.doesNotMatch(unassigned, /Chỉnh sửa nông trại/)
    assert.match(renderDetail({ ...detail, status: 'INACTIVE' }), /disabled=""/)
    const mappedFarm = renderDetail({ ...detail, centerPoint: undefined, approvedBoundary: { id: 'boundary', versionNumber: 8, version: 3, geometry: { type: 'Polygon', coordinates: [[[108, 10], [109, 10], [109, 11], [108, 10]]] }, reviewedAt: null }, publishedBaseMap: { versionNumber: 2, publishedAt: null }, zones: [{ id: 'zone', code: 'ZONE-A', name: 'Zone A', status: 'ACTIVE', areaHectares: 1 }] })
    assert.match(mappedFarm, /Chưa thể sửa thông tin chung/)
    assert.match(mappedFarm, /Cập nhật ranh giới/)
    assert.match(mappedFarm, /Zone A/)
    assert.match(mappedFarm, /Bản đồ đã công bố: phiên bản 2/)
    const order = { surveyOrderId: 'order', orderNumber: 'SO-TEST', tenantId: 'tenant', farmId: 'farm', farmCode: 'FARM', farmName: 'Farm One', surveyServiceName: 'Plant Health', status: 'AWAITING_APPOINTMENT', orderVersion: 51, requiresBaselineMapping: true, currentAppointmentId: null, currentAppointmentVersion: null, currentAppointmentStatus: null, currentAppointmentPurpose: null, createdAt: '2026-10-19T00:00:00Z', updatedAt: '2026-10-19T00:00:00Z' }
    // GET /api/v3/system-admin/survey-orders (BE caf5003) trả kiểu đơn V3 riêng, khác đơn của Manager.
    const adminOrder = { surveyOrderId: 'order', orderNumber: 'SO-TEST', tenantId: 'tenant', tenantName: 'Đơn vị An Phú', farmId: 'farm', farmName: 'Farm One', farmCode: 'FARM', serviceCode: 'COMBO', serviceName: 'Combo bản đồ + khảo sát sức khỏe cây', requestKind: 'FOLLOW_UP', status: 'AWAITING_APPOINTMENT', orderVersion: 51, flightCount: 3, completedFlightCount: 2, pricePerPole: 5000, mappingPricePerPole: 3000, plantHealthPricePerPole: 2000, mappingPoleCount: 480, plantHealthPoleCount: 300, mappingSubtotal: 1440000, plantHealthSubtotal: 600000, depositAmount: 500000, currency: 'VND', invoiceTotalAmount: 2040000, paidAmount: 500000, dueAmount: 1540000, createdAt: '2026-10-19T00:00:00Z', updatedAt: '2026-10-19T00:00:00Z' }
    const adminOrders = render(SystemOrdersPage, 'SYSTEM_ADMIN', [[['system-survey-orders', 1, { status: '', tenantId: '', farmId: '', orderId: '', serviceCode: '' }], { items: [adminOrder], totalCount: 1 }]])
    assert.match(adminOrders, /Combo bản đồ \+ khảo sát sức khỏe cây/)
    assert.match(adminOrders, /Khảo sát định kỳ/)
    assert.match(adminOrders, /Bản đồ: 480 trụ × 3\.000/)
    assert.match(adminOrders, /Sàng lọc bệnh: 300 trụ × 2\.000/)
    assert.match(adminOrders, /3 lượt/)
    assert.match(adminOrders, /Còn lại 1\.540\.000/)
    assert.match(adminOrders, /SO-TEST/)
    assert.match(adminOrders, /Farm One/)
    assert.doesNotMatch(adminOrders, /authorizations|Quản lý giấy tờ/)
    assert.doesNotMatch(adminOrders, /Thanh toán SePay|Cất cánh/)
    // Danh sách admin giờ chỉ gồm đơn V3 nên đơn đang chờ lịch bay được phép hủy.
    assert.match(adminOrders, /<span>Hủy đơn<\/span>/)
    const renderAdminOrder = nextOrder => render(SystemOrdersPage, 'SYSTEM_ADMIN', [[['system-survey-orders', 1, { status: '', tenantId: '', farmId: '', orderId: '', serviceCode: '' }], { items: [nextOrder], totalCount: 1 }]])
    const cancelable = { ...adminOrder, serviceCode: 'MAP', status: 'AWAITING_REFLIGHT_DECISION' }
    assert.match(renderAdminOrder(cancelable), /<span>Hủy đơn<\/span>/)
    for (const status of ['CAPTURING', 'COMPLETED', 'CANCELLED']) {
      assert.doesNotMatch(renderAdminOrder({ ...cancelable, status }), /<span>Hủy đơn<\/span>/)
    }
    const orders = render(ManagerOrdersPage, 'SYSTEM_MANAGER', [[['manager-orders', 1, ''], { items: [order], totalCount: 1 }]])
    assert.match(orders, /SO-TEST/)
    assert.match(orders, /href="\/manager\/orders\/order"/)
    const scope = { surveyOrderId: 'order', orderNumber: 'SO-TEST', tenantId: 'tenant', farmId: 'farm', orderStatus: order.status, orderVersion: 51, requiresBaselineMapping: true, currentApprovedBoundary: null, zones: [], serviceReviewedAt: null }
    const renderOrder = (nextOrder, nextScope, extra = []) => render(ManagerOrderDetailPage, 'SYSTEM_MANAGER', [[['manager-order-context', 'order'], nextOrder], [['manager-order-scope', 'order'], nextScope], ...extra], {}, '/manager/orders/order')
    assert.doesNotMatch(renderOrder(order, scope), />Xác nhận số trụ và giá<\/span>/)
    // G2 — lịch bay V3 (CAPTURE): Manager đề xuất khi đơn chờ chốt lịch. Chức năng báo khách vắng mặt đã bỏ (02/12/2026).
    const firstProposal = renderOrder(order, scope)
    assert.match(firstProposal, /<button[^>]*><span>Đề xuất lịch bay<\/span><\/button>/)
    assert.doesNotMatch(firstProposal, />Xác minh ranh giới<|Lên lịch bay bệnh|Chốt lịch bay bệnh|Báo khách vắng mặt/)
    const proposed = { ...order, currentAppointmentId: 'appointment', currentAppointmentVersion: 9, currentAppointmentStatus: 'PROPOSED', currentAppointmentPurpose: 'CAPTURE' }
    const waitingOwner = renderOrder(proposed, scope)
    // Lịch đã đề xuất: một dòng trạng thái duy nhất, không lặp thêm ghi chú bước "Đề xuất ngày bay".
    assert.match(waitingOwner, /Đã đề xuất lịch bay, chờ Owner xác nhận/)
    assert.doesNotMatch(waitingOwner, /Đề xuất ngày bay\. Owner xác nhận lịch/)
    assert.doesNotMatch(waitingOwner, /<button[^>]*><span>Đề xuất lịch bay<\/span><\/button>/)
    const ready = { ...proposed, status: 'READY_FOR_CAPTURE', currentAppointmentStatus: 'CONFIRMED' }
    const readyScope = { ...scope, orderStatus: 'READY_FOR_CAPTURE' }
    const firstCapture = { ...ready, surveyServiceCode: 'COMBO', currentAppointmentStartAt: '2099-01-01T00:00:00Z', currentAppointmentEndAt: '2099-01-01T17:00:00Z' }
    const noAttempts = [[['capture-attempts', 'order'], []]]
    const mapAttempt = { attemptIndex: 1, captureAttemptId: 'map-attempt', status: 'PROCESSING', missionId: 'map-mission', history: [] }
    const mapping = { ...firstCapture, status: 'PROCESSING' }
    const mappingScope = { ...scope, orderStatus: 'PROCESSING' }
    const approvedMap = { sourceSurveyOrderId: 'order', sourceMissionId: 'map-mission', status: 'INTERNAL_APPROVED' }
    const mapData = [[['capture-attempts', 'order'], [mapAttempt]], [['combo-mapping-versions', 'farm', 'order', 51], [approvedMap]]]
    assert.match(renderOrder(mapping, mappingScope, mapData), /<span>Tạo chuyến bay bệnh<\/span>/)
    assert.doesNotMatch(renderOrder({ ...mapping, surveyServiceCode: 'MAP' }, mappingScope, mapData), /Tạo chuyến bay bệnh/)
    const pendingMapData = [mapData[0], [mapData[1][0], [{ ...approvedMap, status: 'DRAFT' }]]]
    assert.doesNotMatch(renderOrder(mapping, mappingScope, pendingMapData), /Tạo chuyến bay bệnh/)
    const followUp = { ...mapping, requiresBaselineMapping: false }
    const followUpScope = { ...mappingScope, requiresBaselineMapping: false }
    const publishedBaseline = { ...approvedMap, sourceSurveyOrderId: 'previous-order', sourceMissionId: 'previous-mission', status: 'PUBLISHED' }
    const baselineOnly = [mapData[0], [mapData[1][0], [publishedBaseline]]]
    assert.doesNotMatch(renderOrder(followUp, followUpScope, baselineOnly), /Tạo chuyến bay bệnh/)
    const approvedFollowUp = [mapData[0], [mapData[1][0], [publishedBaseline, approvedMap]]]
    assert.match(renderOrder(followUp, followUpScope, approvedFollowUp), /<span>Tạo chuyến bay bệnh<\/span>/)
    const scheduledDisease = { ...firstCapture, currentAppointmentPurpose: 'DISEASE_CAPTURE' }
    const diseaseData = [[['capture-attempts', 'order'], [
      { ...mapAttempt, status: 'ACCEPTED' },
      { attemptIndex: 2, captureAttemptId: 'disease-attempt', status: 'PLANNED', missionId: 'disease-mission', mappingSourceAttemptId: 'map-attempt', history: [] },
    ]]]
    const diseasePage = renderOrder(scheduledDisease, readyScope, diseaseData)
    assert.match(diseasePage, /<span>Đổi lịch bay bệnh<\/span>/)
    assert.match(diseasePage, /Bay bệnh · Dùng bản đồ lần 1/)
    assert.doesNotMatch(diseasePage, /Báo khách vắng mặt|Tạo chuyến bay bệnh|Chuẩn bị lần bay/)
    const followUpDiseasePage = renderOrder({ ...scheduledDisease, requiresBaselineMapping: false }, { ...readyScope, requiresBaselineMapping: false }, diseaseData)
    assert.match(followUpDiseasePage, /<span>Đổi lịch bay bệnh<\/span>/)
    assert.doesNotMatch(followUpDiseasePage, /Báo khách vắng mặt|Tạo chuyến bay bệnh|Chuẩn bị lần bay/)
    assert.match(renderOrder(firstCapture, readyScope, noAttempts), /<span>Chuẩn bị lần bay<\/span>/)
    const missingCaptureWindow = renderOrder({ ...firstCapture, currentAppointmentEndAt: null }, readyScope, noAttempts)
    assert.doesNotMatch(missingCaptureWindow, /<span>Chuẩn bị lần bay<\/span>/)
    assert.match(missingCaptureWindow, /Thiếu thông tin khung giờ Capture/)
    const hasAttempt = renderOrder(firstCapture, readyScope, [[['capture-attempts', 'order'], [{ attemptIndex: 1, captureAttemptId: 'attempt', status: 'PLANNED', missionId: 'mission', history: [] }]]])
    assert.doesNotMatch(hasAttempt, /<span>Chuẩn bị lần bay<\/span>/)
    assert.match(hasAttempt, /Mở nhiệm vụ của lần 1/)
    const readyPage = renderOrder(ready, readyScope)
    assert.doesNotMatch(readyPage, /Báo khách vắng mặt/)
    assert.doesNotMatch(readyPage, /Đề xuất lịch bay/)
    const v3Flight = renderOrder({ ...ready, surveyServiceCode: 'MAP' }, readyScope, [[['capture-attempts', 'order'], [
      { captureAttemptId: 'a', attemptIndex: 1, status: 'PLANNED', missionId: 'capture-mission' },
    ]]])
    // G6 — lịch sử chuyến bay thay cho danh sách một dòng.
    assert.match(v3Flight, /Lịch sử chuyến bay/)
    assert.match(v3Flight, /Lần bay 1/)
    assert.match(v3Flight, /Đã chuẩn bị/)
    assert.match(v3Flight, /href="\/manager\/farms\/farm\/missions\/capture-mission\?orderId=order"/)
    assert.doesNotMatch(v3Flight, /Chuẩn bị nhiệm vụ bay ·/)
    assert.doesNotMatch(v3Flight, /<span>Bay lại<\/span>/)
    const failedHistory = [{ transitionSequence: 2, action: 'StartFlight', fromStatus: 'PREFLIGHT_READY', toStatus: 'IN_FLIGHT', reason: 'Bắt đầu', createdAt: '2026-11-20T01:00:00Z' }, { transitionSequence: 3, action: 'RecordFlightFailed', fromStatus: 'IN_FLIGHT', toStatus: 'FLIGHT_FAILED', reason: 'Mất tín hiệu GPS', createdAt: '2026-11-20T01:30:00Z' }]
    const reflightOrder = { ...ready, status: 'AWAITING_REFLIGHT_DECISION', surveyServiceCode: 'COMBO' }
    const reflightScope = { ...scope, orderStatus: 'AWAITING_REFLIGHT_DECISION' }
    const failedAttempt = { captureAttemptId: 'a1', attemptIndex: 1, status: 'FLIGHT_FAILED', version: 7, missionId: 'failed-mission', parentAttemptId: null, startedAt: '2026-11-20T01:00:00Z', endedAt: '2026-11-20T01:30:00Z', history: failedHistory }
    const reflightPage = renderOrder(reflightOrder, reflightScope, [[['capture-attempts', 'order'], [failedAttempt]]])
    assert.match(reflightPage, /<button[^>]*><span>Bay lại<\/span><\/button>/)
    assert.match(reflightPage, /Bay lỗi/)
    assert.match(reflightPage, /Báo lỗi chuyến bay/)
    assert.match(reflightPage, /Mất tín hiệu GPS/)
    assert.match(reflightPage, /Đang bay → Bay lỗi/)
    // Đã có lần bay lại (lần 2 đang hoạt động): không cho tạo thêm; lần 2 ghi rõ bay lại từ lần 1.
    const afterReflight = renderOrder({ ...reflightOrder, status: 'AWAITING_APPOINTMENT' }, { ...reflightScope, orderStatus: 'AWAITING_APPOINTMENT' }, [[['capture-attempts', 'order'], [failedAttempt, { captureAttemptId: 'a2', attemptIndex: 2, status: 'PLANNED', version: 1, missionId: 'new-mission', parentAttemptId: 'a1', startedAt: null, endedAt: null, history: [] }]]])
    assert.doesNotMatch(afterReflight, /<span>Bay lại<\/span>/)
    assert.match(afterReflight, /Bay lại từ lần 1/)
    assert.match(afterReflight, /Đang hoạt động/)
    assert.match(afterReflight, /missions\/new-mission\?orderId=order/)
    // Đơn khác trạng thái chờ bay lại: không có nút dù lần mới nhất bị lỗi.
    assert.doesNotMatch(renderOrder({ ...reflightOrder, status: 'CANCELLED' }, { ...reflightScope, orderStatus: 'CANCELLED' }, [[['capture-attempts', 'order'], [failedAttempt]]]), /<span>Bay lại<\/span>/)
    const v3OrderId = '809340af-0243-46a8-ad75-383c0217569b'
    const flightProps = { token: 'test-token', orderId: v3OrderId, farmId: 'farm', missionId: 'capture-mission', scheduled: true, preflightSuitable: true, refreshMission: async () => {} }
    const flightOrder = { ...ready, surveyOrderId: v3OrderId, surveyServiceCode: 'MAP' }
    const flightAttempt = { captureAttemptId: '9d5d1c31-4e96-418f-9ed1-26feee1319a6', version: 4, status: 'PLANNED', missionId: flightProps.missionId }
    const flightData = (nextOrder, attempt) => [[['manager-order-context', v3OrderId], nextOrder], [['capture-attempts', v3OrderId], [attempt]]]
    const renderFlight = (props, nextOrder = flightOrder, attempt = flightAttempt) => render(V3CaptureFlightActions, 'SYSTEM_MANAGER', flightData(nextOrder, attempt), { ...flightProps, ...props })
    assert.match(renderFlight({}), /<button(?![^>]*disabled)[^>]*>\s*<span>Bắt đầu bay<\/span><\/button>/)
    assert.match(renderFlight({ preflightSuitable: false }), /<button[^>]*disabled[^>]*>\s*<span>Bắt đầu bay<\/span><\/button>/)
    const differentMission = renderFlight({ missionId: 'foreign-mission' })
    assert.match(differentMission, /Nhiệm vụ không thuộc lần bay/)
    assert.doesNotMatch(differentMission, /Bắt đầu bay/)
    const capturing = renderFlight({ scheduled: false }, { ...flightOrder, status: 'CAPTURING' }, { ...flightAttempt, status: 'IN_FLIGHT' })
    assert.match(capturing, /Kết thúc chuyến bay/)
    assert.match(capturing, /Báo lỗi chuyến bay/)
    assert.doesNotMatch(renderOrder({ ...ready, status: 'AWAITING_DEPOSIT' }, { ...scope, orderStatus: 'AWAITING_DEPOSIT' }), /Báo khách vắng mặt/)
    const rescheduleOrder = { ...order, currentAppointmentId: 'old-appointment', currentAppointmentVersion: 73, currentAppointmentStatus: 'RESCHEDULE_REQUESTED', currentAppointmentPurpose: 'CAPTURE' }
    const rescheduleList = render(ManagerOrdersPage, 'SYSTEM_MANAGER', [[['manager-orders', 1, ''], { items: [rescheduleOrder], totalCount: 1 }]])
    assert.match(rescheduleList, /Cần đề xuất lịch mới/)
    const rescheduleDashboard = render(ManagerFarmsPage, 'SYSTEM_MANAGER', [[['api-health'], true], [['manager-assigned-farms'], []], [['manager-orders', 1, ''], { items: [rescheduleOrder], totalCount: 1 }]])
    assert.match(rescheduleDashboard, /Chủ vườn yêu cầu đổi lịch/)
    assert.match(rescheduleDashboard, /href="\/manager\/orders\/order"/)
    const rescheduleDetail = renderOrder(rescheduleOrder, scope)
    assert.match(rescheduleDetail, /Cần đề xuất lịch bay mới/)
    assert.match(rescheduleDetail, /<button[^>]*><span>Đề xuất lịch bay mới<\/span><\/button>/)
    assert.doesNotMatch(rescheduleDetail, /Đã đề xuất lịch bay, chờ Owner xác nhận/)
    const generatedOrder = { ...rescheduleOrder, orderNumber: 'SO-01a17d91fc96732abaff93fb21b78d89', farmCode: generatedFarmCode }
    const generatedScope = { ...scope, orderNumber: generatedOrder.orderNumber }
    const generatedOrderDetail = renderOrder(generatedOrder, generatedScope)
    assert.match(generatedOrderDetail, /<h1>Farm One<\/h1>/)
    assert.match(generatedOrderDetail, /Đề xuất lịch bay mới/)
    assert.doesNotMatch(generatedOrderDetail.replace(/<[^>]*>/g, ''), /SO-01a17d91fc96732abaff93fb21b78d89|FARM-01A17D91FC96732ABAFF93FB21B78D89/)
    const generatedOrderList = render(ManagerOrdersPage, 'SYSTEM_MANAGER', [[['manager-orders', 1, ''], { items: [generatedOrder], totalCount: 1 }]])
    assert.doesNotMatch(generatedOrderList.replace(/<[^>]*>/g, ''), /SO-01a17d91fc96732abaff93fb21b78d89|FARM-01A17D91FC96732ABAFF93FB21B78D89/)
    assert.match(generatedOrderList, /href="\/manager\/orders\/order"/)
    const awaitingOwner = renderOrder({ ...rescheduleOrder, currentAppointmentStatus: 'PROPOSED' }, scope)
    assert.match(awaitingOwner, /Chờ Owner xác nhận/)
    assert.doesNotMatch(awaitingOwner, /Đề xuất lịch bay mới|Cần đề xuất lịch bay mới/)
    const staleReschedule = renderOrder({ ...rescheduleOrder, orderVersion: 50 }, scope)
    assert.match(staleReschedule, /Dữ liệu đơn vừa thay đổi/)
    assert.doesNotMatch(staleReschedule, /Đề xuất lịch bay mới/)
    const mapped = renderOrder({ ...order, status: 'PENDING_BOUNDARY_VERIFICATION', requiresBaselineMapping: false }, { ...scope, orderStatus: 'PENDING_BOUNDARY_VERIFICATION', requiresBaselineMapping: false })
    assert.match(mapped, />Xác minh ranh giới</)
    assert.doesNotMatch(mapped, /Đề xuất lịch/)
    const staleOrder = renderOrder({ ...order, orderVersion: 50 }, scope)
    assert.match(staleOrder, /Dữ liệu đơn vừa thay đổi/)
    assert.doesNotMatch(staleOrder, /Đề xuất lịch/)
    assert.match(renderOrder(null, scope), /Đơn không còn thuộc/)
    const renderStatus = status => renderOrder({ ...order, status }, { ...scope, orderStatus: status })
    // V3: hướng dẫn theo trạng thái đơn V3 (G0); trạng thái cũ không còn nhãn hay hướng dẫn.
    const awaitingDeposit = renderStatus('AWAITING_DEPOSIT')
    assert.match(awaitingDeposit, /Chờ Owner thanh toán cọc/)
    assert.match(awaitingDeposit, /Chờ thanh toán cọc/)
    assert.match(renderStatus('READY_FOR_CAPTURE'), /Sẵn sàng chuẩn bị lần bay/)
    const reflight = renderStatus('AWAITING_REFLIGHT_DECISION')
    assert.match(reflight, /Chuyến bay lỗi, chờ quyết định bay lại/)
    assert.match(reflight, /ant-alert-warning/)
    assert.doesNotMatch(renderStatus('AWAITING_BOUNDARY_CAPTURE'), /Đơn thuộc quy trình thu thập ranh giới cũ/)
    assert.match(renderStatus('AWAITING_BASELINE_REVIEW'), /Đánh dấu 4 góc trên ảnh trực giao/)
    assert.doesNotMatch(renderStatus('AWAITING_BASELINE_APPOINTMENT'), /Đánh dấu 4 góc trên ảnh trực giao/)
    assert.doesNotMatch(renderStatus('BASELINE_IN_PROGRESS'), /Đánh dấu 4 góc trên ảnh trực giao/)
    const legacyOrder = { ...order, status: 'BASELINE_READY', boundaryCaptureSessionId: 'old-session' }
    const legacyScope = { ...scope, orderStatus: 'BASELINE_READY' }
    const capture = { surveyOrderId: 'order', farmId: 'farm', sessionId: 'old-session', orderVersion: 49, sessionVersion: 4, samples: [{ clientOperationId: 'point-1', sequenceNumber: 1, longitude: 108.123456, latitude: 10.1, horizontalAccuracyMeters: 1, capturedAt: '2026-10-19T00:00:00Z' }] }
    const history = renderOrder(legacyOrder, legacyScope, [[['boundary-capture', 'order', 'old-session'], capture]])
    assert.match(history, /Lịch sử thu thập GNSS/)
    assert.match(history, /108\.123456/)
    assert.doesNotMatch(history, /Bắt đầu thu thập GPS|Duyệt kế hoạch đường bay|Đồng bộ|Hủy phiên/)
    const wrongCapture = renderOrder(legacyOrder, legacyScope, [[['boundary-capture', 'order', 'old-session'], { ...capture, farmId: 'other' }]])
    assert.match(wrongCapture, /không khớp đơn và nông trại/)
    assert.doesNotMatch(wrongCapture, /108\.123456/)
    const health = render(PlantHealthPage, 'SYSTEM_ADMIN', [[['plant-health-master-data'], { labels: [{ id: 'label', code: 'SUSPECT', name: 'Suspected label', labelKind: 'SUSPECTED_DISEASE', datasetVersion: 'DATASET_V1', annotationRuleVersion: 'RULES_V1', teamLabelLimitation: 'Preliminary only' }], guidance: [], resultNature: 'PRELIMINARY', claimBoundary: 'Not a diagnosis' }], [['plant-health-guidance-history'], [{ id: 'guidance', code: 'GUIDE-1', versionNumber: 2, suspectedClassCode: 'SUSPECT', sourceTitle: 'Field reference', status: 'DRAFT', effectiveFrom: '2026-10-19T00:00:00Z', version: 31 }]]])
    assert.match(health, /Suspected label/)
    assert.match(health, /GUIDE-1/)
    assert.match(health, /Bản nháp/)
    assert.match(health, /Thêm hướng dẫn/)
    assert.match(health, /Chi tiết nhãn và bộ dữ liệu/)
    assert.ok(health.indexOf('Thêm hướng dẫn') < health.indexOf('Chi tiết nhãn và bộ dữ liệu'))
    assert.doesNotMatch(health, /DATASET_V1/)
    assert.doesNotMatch(health, /Tạo bản mới/)
    const sunburn = { id: 'existing-sunburn-label', code: 'SUNBURN', name: 'Sunburn', labelKind: 'CONFUSING_NON_DISEASE' }
    const renderSunburnGuidance = label => render(PlantHealthPage, 'SYSTEM_ADMIN', [
      [['plant-health-master-data'], { labels: [label], guidance: [] }],
      [['plant-health-guidance-history'], []],
    ])
    assert.match(renderSunburnGuidance(sunburn), /<button[^>]*disabled[^>]*><span>Thêm hướng dẫn<\/span><\/button>/)
    assert.match(renderSunburnGuidance({ ...sunburn, canCreateGuidance: true }), /<button(?:(?!disabled)[^>])*><span>Thêm hướng dẫn<\/span><\/button>/)
    const retired = { id: 'old-guide', code: 'BROWN_SPOT', versionNumber: 1, status: 'RETIRED',
      plantConditionId: 'old-condition', sourceTitle: 'Old field reference', suspectedClassCode: 'DISEASE_BROWN_SPOT' }
    const currentLabel = { id: 'current-condition', code: 'BROWN_SPOT', labelKind: 'SUSPECTED_DISEASE' }
    const active = { ...retired, id: 'current-guide', versionNumber: 2, status: 'ACTIVE',
      suspectedClassCode: 'BROWN_SPOT', sourceTitle: 'Current reference', effectiveFrom: '2000-01-01T00:00:00Z' }
    const draft = { ...active, id: 'draft-guide', versionNumber: 3, status: 'DRAFT', sourceTitle: 'Draft reference' }
    const scheduled = { ...active, id: 'scheduled-guide', code: 'SUNBURN', versionNumber: 1, suspectedClassCode: 'SUNBURN',
      effectiveFrom: '2099-01-01T00:00:00Z', sourceTitle: 'Scheduled reference' }
    const renderGuidance = versions => render(PlantHealthPage, 'SYSTEM_ADMIN', [
      [['plant-health-master-data'], { labels: [currentLabel, { ...sunburn, canCreateGuidance: true }], guidance: [] }],
      [['plant-health-guidance-history'], versions],
    ])
    const grouped = renderGuidance([retired, active, draft, scheduled])
    assert.equal((grouped.match(/data-row-key="BROWN_SPOT"/g) ?? []).length, 1)
    assert.match(grouped, /Lịch sử phiên bản \(3\)/)
    assert.match(grouped, /Current reference/)
    assert.match(grouped, /1 bản nháp/)
    assert.match(grouped, /Scheduled reference/)
    assert.doesNotMatch(grouped, /Old field reference|Draft reference/)
    const retiredOnly = renderGuidance([retired])
    assert.match(retiredOnly, /Xem tất cả/)
    assert.doesNotMatch(retiredOnly, /Old field reference/)
    for (const client of clients) client.clear()
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage)
    else delete globalThis.sessionStorage
    await server.close()
  }
})
