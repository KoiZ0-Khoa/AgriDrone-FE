import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'
import { confirmedOrder, orderId, ownerInvoice, ownerOrder, settlementOrder, paymentItem } from './owner-payment-fixtures.mjs'

test('Owner screens render paginated orders, appointment actions, payment eligibility and server-only results', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const originalFetch = globalThis.fetch
  const clients = []
  try {
    let fetches = 0
    globalThis.fetch = async () => { fetches++; throw new Error('No request should be initiated during fixture render') }
    const { AuthProvider } = await server.ssrLoadModule('/src/features/auth/AuthContext.tsx')
    const { OwnerPaymentsPage } = await server.ssrLoadModule('/src/features/surveys/OwnerPaymentsPage.tsx')
    const { ApiError } = await server.ssrLoadModule('/src/api/client.ts')
    function render(role, payments, { path = '/survey-payments/' + orderId, order = confirmedOrder, invoice = null, tenantId = 'tenant', list = [ownerOrder], flights, stored = {} } = {}) {
      const auth = JSON.stringify({ role, fullName: 'Owner', email: 'owner@example.test', phone: null, accessToken: 'test-token', expiresAt: '2099-01-01T00:00:00Z', tenant: { id: tenantId, name: 'An Phu', code: 'ANPHU' } })
      Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: key => key === 'agridrone.auth:v1' ? auth : stored[key] ?? null, setItem: () => {}, removeItem: () => {} } })
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity, staleTime: Infinity } } })
      clients.push(client)
      function seed(key, value) {
        if (value instanceof Error) client.getQueryCache().build(client, { queryKey: key }).setState({ status: 'error', error: value, fetchStatus: 'idle' })
        else client.setQueryData(key, value)
      }
      seed(['owner-survey-order', tenantId, orderId], order)
      seed(['owner-survey-invoice', tenantId, orderId], invoice)
      if (flights) seed(['owner-survey-flights', tenantId, orderId], flights)
      seed(['owner-payment-history', tenantId, orderId], payments instanceof Error ? payments : { surveyOrderId: orderId, payments })
      const url = new URL(path, 'http://test.local')
      seed(['owner-survey-orders', tenantId, Number(url.searchParams.get('page') ?? 1), ''], { items: list, pageNumber: 1, pageSize: 20, totalCount: 41 })
      const html = renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [path] }, h(AuthProvider, null, h(Routes, null,
        h(Route, { path: '/survey-payments', element: h(OwnerPaymentsPage) }),
        h(Route, { path: '/survey-payments/return', element: h(OwnerPaymentsPage) }),
        h(Route, { path: '/survey-payments/:orderId', element: h(OwnerPaymentsPage) }),
      )))))
      assert.equal(client.getQueryCache().getAll().some(query => ['farm-members', 'assignable-users', 'members'].includes(query.queryKey[0])), false)
      return html
    }
    const button = (html, label) => [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(match => match[0]).find(value => value.includes('>' + label + '<'))
    const v3Proposed = ownerOrder
    const proposed = render('OWNER', [], { order: v3Proposed })
    assert.match(proposed, /Sao chép mã đơn/)
    assert.match(proposed, /Long An/)
    assert.match(proposed, /01\/01\/2099|1\/1\/2099/)
    assert.ok(button(proposed, 'Xác nhận lịch'))
    assert.doesNotMatch(button(proposed, 'Xác nhận lịch'), /disabled=""/)
    assert.ok(button(proposed, 'Yêu cầu đổi lịch'))
    assert.match(proposed, /Lịch bay/)
    assert.doesNotMatch(proposed, /Bay bệnh|Manager chốt lịch bay bệnh|Khảo sát bản đồ nền/)
    assert.doesNotMatch(proposed, /Chưa thể tạo thanh toán mới|Thông tin đơn và lịch hẹn chưa sẵn sàng/)
    const ready = render('OWNER', [])
    assert.doesNotMatch(button(ready, 'Trả cọc'), /disabled=""/)
    assert.match(ready, /Xem số tiền khi tạo phiên trả cọc/)
    assert.doesNotMatch(ready, /NaN|undefined/)
    const pending = render('OWNER', [paymentItem], { path: '/survey-payments/' + orderId + '?status=success&orderVersion=999&amount=1' })
    assert.match(pending, /Đang xử lý/)
    assert.match(pending, /10\.000/)
    assert.match(pending, /Đã có giao dịch cọc/)
    assert.match(button(pending, 'Trả cọc'), /disabled=""/)
    assert.doesNotMatch(pending, /Đã thanh toán|Mở trang thanh toán/)
    const paid = render('OWNER', [{ ...paymentItem, status: 'PAID' }])
    assert.match(paid, /Đã thanh toán/)
    assert.match(button(paid, 'Trả cọc'), /disabled=""/)
    assert.match(render('OWNER', []), /Chưa có giao dịch/)
    const finalInvoice = render('OWNER', [], { order: settlementOrder, invoice: ownerInvoice })
    for (const value of ['Số trụ tính phí', '1.500.000', '940.000']) assert.match(finalInvoice, new RegExp(value))
    assert.doesNotMatch(finalInvoice, /Phí dịch vụ<|Phí di chuyển|Áp dụng phí sàn/, 'invoice without floor/travel keeps pole lines only')
    // T9: phí dịch vụ = max(phí sàn, tiền theo trụ) + phí di chuyển T(d).
    const floorInvoice = render('OWNER', [], { order: settlementOrder, invoice: { ...ownerInvoice, verifiedBillablePoleCount: 100, pricePerPole: 8500,
      minimumTripFee: 2_260_000, travelFee: 2_200_000, distanceKm: 200, distanceSource: 'GEOAPIFY', totalAmount: 4_460_000, dueAmount: 2_000_000 } })
    for (const value of ['Tiền theo số trụ', '850\\.000', 'Phí dịch vụ', '2\\.260\\.000', 'Áp dụng phí sàn', 'Phí di chuyển \\(200 km\\)', '2\\.200\\.000', 'Tổng tiền \\(gồm phí di chuyển\\)', '4\\.460\\.000'])
      assert.match(floorInvoice, new RegExp(value), value)
    const zeroInvoice = render('OWNER', [], { order: settlementOrder, invoice: { ...ownerInvoice, verifiedBillablePoleCount: 0, pricePerPole: 8500,
      minimumTripFee: 2_260_000, travelFee: 2_200_000, totalAmount: 2_200_000, dueAmount: 0 } })
    assert.match(zeroInvoice, /Không có trụ tính phí nên không tính phí dịch vụ/)
    // Tổng BE không khớp công thức → chỉ hiện số của BE, không diễn giải.
    assert.doesNotMatch(render('OWNER', [], { order: settlementOrder, invoice: { ...ownerInvoice, minimumTripFee: 2_260_000, travelFee: 100_000, totalAmount: 1_500_000 } }), /Phí dịch vụ</)
    const comboInvoice = render('OWNER', [], { order: { ...settlementOrder, serviceCode: 'COMBO' }, invoice: {
      ...ownerInvoice,
      verifiedBillablePoleCount: 55, pricePerPole: 1100, totalAmount: 56000, dueAmount: 51000,
      comboPricing: { mappingPoleCount: 55, mappingPricePerPole: 800, mappingSubtotal: 44000, plantHealthPoleCount: 40, plantHealthPricePerPole: 300, plantHealthSubtotal: 12000 },
    } })
    assert.match(comboInvoice, /Bản đồ nền<\/dt><dd>55 trụ × 800/)
    assert.match(comboInvoice, /Sàng lọc bệnh<\/dt><dd>40 trụ × 300/)
    assert.match(comboInvoice, /56\.000/)
    assert.doesNotMatch(comboInvoice, /60\.500/)
    assert.match(render('OWNER', [], { order: settlementOrder }), /Hóa đơn được hiển thị sau khi chốt kết quả khảo sát/)
    assert.equal(button(finalInvoice, 'Trả cọc'), undefined)
    assert.equal(button(finalInvoice, 'Thanh toán'), undefined)
    const legacyDeposit = render('OWNER', [], { order: { ...confirmedOrder, status: 'AWAITING_BASELINE_DEPOSIT' } })
    assert.equal(button(legacyDeposit, 'Trả cọc'), undefined)
    // V3: lịch đã xác nhận, chờ cọc → còn đổi được lịch, không xác nhận lại.
    const v3Confirmed = render('OWNER', [], { order: { ...v3Proposed, status: 'AWAITING_DEPOSIT', currentAppointment: { ...v3Proposed.currentAppointment, status: 'CONFIRMED' } } })
    assert.match(v3Confirmed, /Đã xác nhận/)
    assert.ok(button(v3Confirmed, 'Yêu cầu đổi lịch'))
    assert.equal(button(v3Confirmed, 'Xác nhận lịch'), undefined)
    // T8: cọc tách phần phí sàn + phí di chuyển T(d), theo bảng giá đã chốt; đơn cũ không có snapshot thì không hiện khối này.
    assert.doesNotMatch(v3Confirmed, /Tiền cọc gồm/)
    const dynamicDeposit = render('OWNER', [], { order: { ...v3Proposed, status: 'AWAITING_DEPOSIT', depositAmount: 3_556_000, currency: 'VND',
      pricingConfigVersion: 4, distanceKm: 200, distanceSource: 'GEOAPIFY', minimumTripFee: 4_520_000, travelFee: 2_200_000, depositServicePart: 1_356_000,
      currentAppointment: { ...v3Proposed.currentAppointment, status: 'CONFIRMED' } } })
    for (const text of ['Tiền cọc gồm', 'Bảng giá v4', '200 km', 'Phí sàn của gói', '4\\.520\\.000 đ', 'Cọc: phần phí sàn', '1\\.356\\.000 đ', 'Cọc: phí di chuyển', '2\\.200\\.000 đ', '3\\.556\\.000 đ']) assert.match(dynamicDeposit, new RegExp(text), text)
    // V3: đã yêu cầu đổi lịch → chờ Manager đề xuất lại, không còn nút.
    const v3Reschedule = render('OWNER', [], { order: { ...v3Proposed, currentAppointment: { ...v3Proposed.currentAppointment, status: 'RESCHEDULE_REQUESTED' } } })
    assert.match(v3Reschedule, /Chờ Manager đề xuất thời gian mới/)
    assert.doesNotMatch(v3Reschedule, /<span>Xác nhận lịch<\/span>|<span>Yêu cầu đổi lịch<\/span>/)
    // V3: đã bắt đầu bay → hết đổi lịch.
    assert.equal(button(render('OWNER', [], { order: { ...v3Proposed, status: 'CAPTURING', currentAppointment: { ...v3Proposed.currentAppointment, status: 'CONFIRMED' } } }), 'Yêu cầu đổi lịch'), undefined)
    const readyToFly = render('OWNER', [], { order: { ...confirmedOrder, status: 'READY_FOR_CAPTURE' } })
    assert.match(readyToFly, /Đơn đã đủ điều kiện tiền cọc/)
    assert.equal(button(readyToFly, 'Trả cọc'), undefined)
    const diseaseFlight = render('OWNER', [], { order: { ...confirmedOrder, status: 'READY_FOR_CAPTURE',
      currentAppointment: { ...confirmedOrder.currentAppointment, purpose: 'DISEASE_CAPTURE', status: 'CONFIRMED' } } })
    assert.match(diseaseFlight, /Lịch bay bệnh/)
    assert.match(diseaseFlight, /Manager đã xác nhận lịch bay bệnh/)
    for (const action of ['Xác nhận lịch', 'Yêu cầu đổi lịch', 'Trả cọc', 'Hủy đơn khảo sát']) {
      assert.equal(button(diseaseFlight, action), undefined)
    }
    const refunded = render('OWNER', [{ ...paymentItem, status: 'REFUNDED' }])
    assert.doesNotMatch(button(refunded, 'Trả cọc'), /disabled=""/)
    const invalidated = render('OWNER', [{ ...paymentItem, status: 'INVALIDATED' }])
    assert.match(invalidated, /Đã vô hiệu hóa/)
    assert.doesNotMatch(button(invalidated, 'Trả cọc'), /disabled=""/)
    const adjustment = render('OWNER', [{ ...paymentItem, status: 'ADJUSTMENT_REQUIRED' }])
    assert.match(adjustment, /cần được quản trị viên đối soát/)
    assert.match(button(adjustment, 'Trả cọc'), /disabled=""/)
    const expired = render('OWNER', [], { order: { ...confirmedOrder, currentAppointment: { ...confirmedOrder.currentAppointment, endAt: '2000-01-01T00:00:00Z' } } })
    assert.match(button(expired, 'Trả cọc'), /disabled=""/)
    const reschedule = render('OWNER', [], { order: { ...ownerOrder, currentAppointment: { ...ownerOrder.currentAppointment, status: 'RESCHEDULE_REQUESTED' } } })
    assert.match(reschedule, /Chờ Manager đề xuất thời gian mới/)
    assert.doesNotMatch(reschedule, /<span>Xác nhận lịch<\/span>/)
    const error = render('OWNER', new ApiError(403, 'Forbidden', 'Payment.Forbidden', 'read-trace'))
    assert.match(error, /Bạn không có quyền thực hiện thao tác này/)
    assert.doesNotMatch(error, /read-trace/)
    assert.match(error, /Chưa tải được lịch sử/)
    assert.doesNotMatch(error, /Chưa có giao dịch/)
    assert.match(button(error, 'Trả cọc'), /disabled=""/)
    const orderError = render('OWNER', [], { order: new ApiError(404, 'Not found', 'SurveyOrder.NotFound', 'order-trace') })
    assert.match(orderError, /order-trace/)
    assert.doesNotMatch(orderError, /Lịch sử thanh toán|SO-OWNER-1/)
    const unavailable = render('OWNER', [], { order: new ApiError(502, 'Bad Gateway') })
    assert.match(unavailable, /Chưa kết nối được máy chủ/)
    const list = render('OWNER', [], { path: '/survey-payments?page=3' })
    assert.match(list, /SO-OWNER-1/)
    assert.match(list, /Bản đồ và sức khỏe cây/)
    assert.doesNotMatch(list, /NaN|Tổng tiền/)
    const generatedOrderNumber = 'SO-01a17d91fc96732abaff93fb21b78d89'
    const generatedDetail = render('OWNER', [], { order: { ...confirmedOrder, orderNumber: generatedOrderNumber } })
    assert.doesNotMatch(generatedDetail.replace(/<[^>]*>/g, ''), new RegExp(generatedOrderNumber))
    assert.match(generatedDetail, /<h1>Long An<\/h1>/)
    assert.match(generatedDetail, /Sao chép mã đơn/)
    const generatedList = render('OWNER', [], { path: '/survey-payments', list: [{ ...ownerOrder, orderNumber: generatedOrderNumber }] })
    assert.doesNotMatch(generatedList.replace(/<[^>]*>/g, ''), new RegExp(generatedOrderNumber))
    assert.match(generatedList, new RegExp('/survey-payments/' + orderId))
    assert.match(list, /Xem đơn &amp; thanh toán/)
    assert.match(list, /ant-pagination-item-3 ant-pagination-item-active/)
    const returned = render('OWNER', [], { path: '/survey-payments/return?status=success' })
    assert.match(returned, /Kiểm tra kết quả thanh toán/)
    assert.doesNotMatch(returned, /Đã thanh toán/)
    for (const role of ['MEMBER', 'TENANT_ADMIN', 'SYSTEM_MANAGER']) {
      const forbidden = render(role, [paymentItem])
      assert.match(forbidden, /Bạn không có quyền truy cập/)
      assert.doesNotMatch(forbidden, /Lịch sử thanh toán|SO-OWNER-1/)
    }
    assert.match(render('OWNER', [], { path: '/survey-payments/not-a-guid' }), /Liên kết đơn khảo sát không hợp lệ/)
    // BE caf5003: đơn có gói, loại khảo sát, số lượt bay, đơn giá chốt, cọc và thanh toán.
    const v3Fields = { requestKind: 'FOLLOW_UP', flightCount: 3, completedFlightCount: 2, pricePerPole: 5000, mappingPricePerPole: 3000, plantHealthPricePerPole: 2000, depositAmount: 200000, currency: 'VND', invoiceTotalAmount: null, paidAmount: 0, dueAmount: null }
    const richList = render('OWNER', [], { path: '/survey-payments', list: [{ ...confirmedOrder, ...v3Fields }, { ...settlementOrder, ...v3Fields, surveyOrderId: 'b394b473-54c7-44b9-84c7-b25f95127d2a', serviceCode: 'MAP', invoiceTotalAmount: 1500000, paidAmount: 560000, dueAmount: 940000 }] })
    for (const value of ['Gói &amp; loại khảo sát', 'Khảo sát định kỳ', 'Bản đồ: 3\\.000\\s₫/trụ', 'Sàng lọc bệnh: 2\\.000\\s₫/trụ', '3 lượt', '2 đạt', 'Cần cọc 200\\.000', 'Còn lại 940\\.000', '560\\.000']) assert.match(richList, new RegExp(value), value)
    assert.doesNotMatch(richList, /NaN|undefined/)
    const detailFlights = [
      { captureAttemptId: 'a1', attemptIndex: 1, flightType: 'MAP', baseFlightType: 'MAP', isReflight: false, isFreeReflight: false, reflightTriggerStatus: null, status: 'REFLIGHT_REQUIRED', startedAt: '2026-11-01T01:00:00Z', endedAt: '2026-11-01T02:00:00Z' },
      { captureAttemptId: 'a2', attemptIndex: 2, flightType: 'REFLIGHT', baseFlightType: 'MAP', isReflight: true, isFreeReflight: true, reflightTriggerStatus: 'REFLIGHT_REQUIRED', status: 'ACCEPTED', startedAt: '2026-11-02T01:00:00Z', endedAt: null },
      { captureAttemptId: 'a3', attemptIndex: 3, flightType: 'DISEASE_CAPTURE', baseFlightType: 'DISEASE_CAPTURE', isReflight: false, isFreeReflight: false, reflightTriggerStatus: null, status: 'PLANNED', startedAt: null, endedAt: null },
    ]
    const richDetail = render('OWNER', [], { order: { ...confirmedOrder, ...v3Fields, currentAppointment: { ...confirmedOrder.currentAppointment, flightType: 'MAP' } }, flights: detailFlights })
    for (const value of ['Lịch bay lập bản đồ', 'Các lần bay của đơn', '3 lượt đã bay · 2 lượt đạt', 'Bay lại chất lượng · Bản đồ', 'Miễn phí', 'Cần bay lại \\(Chất lượng\\)', 'Hoàn tất \\(Đạt\\)', 'Bay sàng lọc bệnh', 'Đã lên kế hoạch', 'Chưa bắt đầu', 'Khảo sát định kỳ', '3 lượt bay', 'Bản đồ 3\\.000\\s₫/trụ']) assert.match(richDetail, new RegExp(value), value)
    // Đơn chờ cọc hiện sẵn số tiền cọc, không còn câu "Xem số tiền khi tạo phiên".
    assert.match(richDetail, /payment-summary-label">Cọc khảo sát<\/span><strong>200\.000/)
    assert.doesNotMatch(richDetail, /Xem số tiền khi tạo phiên trả cọc/)
    assert.doesNotMatch(button(richDetail, 'Trả cọc'), /disabled=""/, 'purpose CAPTURE rule unchanged when flightType is present')
    assert.match(render('OWNER', [], { flights: [] }), /Chưa có lượt bay nào/)
    assert.match(render('OWNER', [], { order: { ...confirmedOrder, currentAppointment: { ...confirmedOrder.currentAppointment, flightType: 'REFLIGHT' } } }), /Lịch bay lại/)
    // Hóa đơn: Tổng − cọc − đã trả thêm = còn lại, kèm tiền thừa.
    const deductions = render('OWNER', [], { order: settlementOrder, invoice: { ...ownerInvoice, depositCreditedAmount: 200000, paidAmount: 560000, overpaymentAmount: 0 } })
    assert.match(deductions, /Tiền cọc đã thanh toán<\/dt><dd>− 200\.000/)
    assert.match(deductions, /Đã thanh toán thêm<\/dt><dd>− 360\.000/)
    assert.match(deductions, /Số tiền còn lại<\/dt><dd><strong>940\.000/)
    assert.doesNotMatch(deductions, /Tiền thừa/)
    assert.match(render('OWNER', [], { order: { ...settlementOrder, status: 'COMPLETED' }, invoice: { ...ownerInvoice, dueAmount: 0, depositCreditedAmount: 200000, paidAmount: 1600000, overpaymentAmount: 100000 } }), /Tiền thừa<\/dt><dd>100\.000/)
    // F5: link thanh toán phần còn lại được khôi phục khi lịch sử còn giao dịch chờ đúng số tiền.
    const balanceKey = 'agridrone.checkout.' + JSON.stringify(['tenant', 'owner@example.test', orderId, 'balance'])
    const savedBalance = JSON.stringify({ orderId, paymentId: 'balance-pay', invoiceRevisionNumber: 2, amount: 940000, currency: 'VND', paymentStatus: 'PENDING', redirectUrl: 'https://pay.example/balance', expiresAt: '2099-01-01T00:00:00Z' })
    const balancePayment = { ...paymentItem, surveyPaymentId: 'balance-pay', purpose: 'FINAL_BALANCE', amount: 940000, status: 'PENDING' }
    const restored = render('OWNER', [balancePayment], { order: settlementOrder, invoice: { ...ownerInvoice, checkoutToken: 'token' }, stored: { [balanceKey]: savedBalance } })
    assert.match(restored, /Mở trang thanh toán phần còn lại/)
    assert.match(restored, /href="https:\/\/pay\.example\/balance"/)
    const settled = render('OWNER', [{ ...balancePayment, status: 'PAID' }], { order: settlementOrder, invoice: { ...ownerInvoice, checkoutToken: 'token' }, stored: { [balanceKey]: savedBalance } })
    assert.doesNotMatch(settled, /Mở trang thanh toán phần còn lại/)
    const revised = render('OWNER', [balancePayment], { order: settlementOrder, invoice: { ...ownerInvoice, invoiceRevisionNumber: 3, checkoutToken: 'token' }, stored: { [balanceKey]: savedBalance } })
    assert.doesNotMatch(revised, /Mở trang thanh toán phần còn lại/)
    assert.equal(fetches, 0)
  } finally {
    clients.forEach(client => client.clear())
    globalThis.fetch = originalFetch
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage)
    else delete globalThis.sessionStorage
    await server.close()
  }
})
