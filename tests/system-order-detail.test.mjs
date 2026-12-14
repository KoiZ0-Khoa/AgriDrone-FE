import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ts from 'typescript'
import { createServer } from 'vite'

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = dataUrl(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const api = await import(dataUrl(compile('../src/features/surveys/systemOrderApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

const orderId = '8394b473-54c7-44b9-84c7-b25f95127d2a'
const base = `http://test.local/api/v3/system-admin/survey-orders/${orderId}`
const flight = (attemptIndex, extra) => ({ captureAttemptId: 'f' + attemptIndex, attemptIndex, flightType: 'MAP', baseFlightType: 'MAP', isReflight: false, isFreeReflight: false, reflightTriggerStatus: null, status: 'ACCEPTED', startedAt: '2026-11-01T01:00:00Z', endedAt: '2026-11-01T02:00:00Z', ...extra })
const detail = {
  surveyOrderId: orderId, orderNumber: 'SO-ADMIN-1', tenantId: 'tenant-1', tenantName: 'HTX An Phú', farmId: 'farm-1', farmName: 'Vườn sầu riêng Bà Tư', farmCode: 'BT-01',
  serviceCode: 'COMBO', serviceName: 'Combo bản đồ + sức khỏe cây', requestKind: 'FOLLOW_UP', status: 'AWAITING_SETTLEMENT', orderVersion: 7,
  flightCount: 2, completedFlightCount: 1, pricePerPole: 5000, mappingPricePerPole: 3000, plantHealthPricePerPole: 2000, mappingPoleCount: 400, plantHealthPoleCount: 300,
  mappingSubtotal: 1200000, plantHealthSubtotal: 600000, depositAmount: 300000, currency: 'VND', invoiceTotalAmount: 1800000, paidAmount: 300000, dueAmount: 1500000,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z',
  currentAppointment: null, assignedManagerProfileId: 'manager-1', assignedManagerName: 'Nguyễn Văn Quản Lý',
  flights: [flight(2, { flightType: 'REFLIGHT', isReflight: true, isFreeReflight: true, reflightTriggerStatus: 'FLIGHT_FAILED' }), flight(1, { status: 'FLIGHT_FAILED' })],
}

test('admin order detail, payments and invoice use the V3 System Admin routes and reject mismatched orders', async () => {
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push(url)
    assert.equal(options.headers.Authorization, 'Bearer admin')
    if (url === base) return Response.json(detail)
    if (url === base + '/payments') return Response.json({ surveyOrderId: orderId.toUpperCase(), payments: [] })
    if (url === base + '/invoice') return Response.json({ orderId, invoiceRevisionNumber: 1, totalAmount: 1800000, dueAmount: 1500000, checkoutToken: null })
    throw new Error('unexpected ' + url)
  }
  const order = await api.getSystemOrder('admin', orderId)
  assert.deepEqual(order.flights.map(item => item.attemptIndex), [1, 2], 'flights sorted by attemptIndex')
  assert.equal((await api.getSystemOrderPayments('admin', orderId)).payments.length, 0)
  assert.equal((await api.getSystemOrderInvoice('admin', orderId)).dueAmount, 1500000)
  assert.deepEqual(calls, [base, base + '/payments', base + '/invoice'])
  globalThis.fetch = async () => Response.json({ errorCode: 'Invoice.NotFound', title: 'Survey invoice was not found.' }, { status: 404 })
  assert.equal(await api.getSystemOrderInvoice('admin', orderId), null, 'no invoice yet is not an error')
  globalThis.fetch = async () => Response.json({ errorCode: 'SurveyOrder.NotFound', title: 'not found' }, { status: 404 })
  await assert.rejects(api.getSystemOrderInvoice('admin', orderId))
  globalThis.fetch = async () => Response.json({ ...detail, surveyOrderId: 'other' })
  await assert.rejects(api.getSystemOrder('admin', orderId), /không khớp/)
  globalThis.fetch = async () => Response.json({ surveyOrderId: 'other', payments: [] })
  await assert.rejects(api.getSystemOrderPayments('admin', orderId), /không khớp/)
})

test('admin order detail page shows order, manager, pricing, flights, invoice and payments', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const clients = []
  try {
    let fetches = 0
    globalThis.fetch = async () => { fetches++; throw new Error('No request during fixture render') }
    const { AuthProvider } = await server.ssrLoadModule('/src/features/auth/AuthContext.tsx')
    const { SystemOrderDetailPage } = await server.ssrLoadModule('/src/features/surveys/SystemOrderDetailPage.tsx')
    const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    const token = `${b64({ alg: 'none' })}.${b64({ sub: '11111111-2222-4333-8444-555555555555', system_role: 'SYSTEM_ADMIN' })}.x`
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => JSON.stringify({ role: 'SYSTEM_ADMIN', fullName: 'Admin', email: 'admin@example.test', accessToken: token, expiresAt: '2099-01-01T00:00:00Z', tenant: null }) } })
    function render(path, { order = detail, payments = { surveyOrderId: orderId, payments: [] }, invoice = null } = {}) {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity, staleTime: Infinity } } })
      clients.push(client)
      client.setQueryData(['system-survey-order', orderId], order)
      client.setQueryData(['system-survey-order-payments', orderId], payments)
      client.setQueryData(['system-survey-order-invoice', orderId], invoice)
      return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [path] }, h(AuthProvider, null,
        h(Routes, null, h(Route, { path: '/system/survey-orders/:orderId', element: h(SystemOrderDetailPage) }))))))
    }
    const invoice = { orderId, invoiceRevisionNumber: 1, verifiedBillablePoleCount: 400, pricePerPole: 5000, currency: 'VND', totalAmount: 1800000, dueAmount: 1500000, orderStatus: 'AWAITING_SETTLEMENT', checkoutToken: null, depositCreditedAmount: 300000, paidAmount: 300000, overpaymentAmount: 0,
      comboPricing: { mappingPoleCount: 400, mappingPricePerPole: 3000, mappingSubtotal: 1200000, plantHealthPoleCount: 300, plantHealthPricePerPole: 2000, plantHealthSubtotal: 600000 } }
    const payment = { surveyPaymentId: 'pay-1', purpose: 'ORDER_DEPOSIT', amount: 300000, currency: 'VND', provider: 'sepay', providerReference: 'REF-1', status: 'PAID', createdAt: '2026-11-02T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z', confirmedAt: '2026-11-02T00:05:00Z', paymentVersion: 1, events: [] }
    const page = render('/system/survey-orders/' + orderId, { invoice, payments: { surveyOrderId: orderId, payments: [payment] } })
    for (const value of [
      '<h1>Vườn sầu riêng Bà Tư</h1>', 'HTX An Phú', 'Chờ thanh toán phần còn lại', 'Khảo sát định kỳ', '2 lượt bay',
      'Nguyễn Văn Quản Lý', 'href="/system/survey-orders\\?tenantId=tenant-1"', 'href="/system/survey-orders\\?farmId=farm-1"',
      'Bản đồ</dt><dd>400 trụ × 3\\.000\\s₫ = <strong>1\\.200\\.000', 'Sàng lọc bệnh</dt><dd>300 trụ × 2\\.000\\s₫ = <strong>600\\.000',
      'Tiền cọc đã thanh toán</dt><dd>− 300\\.000', 'Số tiền còn lại</dt><dd><strong>1\\.500\\.000',
      'Bay lại do sự cố bay · Bản đồ', 'Miễn phí', 'Sự cố chuyến bay', 'Không có lịch bay đang mở', 'Cọc khảo sát', 'Đã thanh toán',
      'href="/system/survey-orders/quality-refunds/' + orderId + '"', 'Sao chép mã đơn',
    ]) assert.match(page, new RegExp(value), value)
    assert.ok(page.indexOf('>#1<') < page.indexOf('>#2<'), 'flights listed by attempt index')
    assert.match(page, /<span>Hủy đơn<\/span>/, 'settlement-stage V3 order can still be cancelled by Admin')
    assert.doesNotMatch(page, /Thanh toán phần còn lại<\/span>|Trả cọc|NaN|undefined/)
    // T8: khối phân tích cọc chỉ hiện khi đơn có snapshot bảng giá V3.
    assert.doesNotMatch(page, /Tiền cọc &amp; phí di chuyển đã chốt/)
    const dynamic = render('/system/survey-orders/' + orderId, { order: { ...detail, pricingConfigVersion: 2, distanceKm: 12.5, distanceSource: 'FALLBACK_HAVERSINE', minimumTripFee: 2_260_000, travelFee: 0, depositServicePart: 678_000, depositAmount: 678_000 } })
    for (const value of ['Tiền cọc &amp; phí di chuyển đã chốt', 'Bảng giá v2', '12,5 km', 'Ước tính', 'Cọc: phần phí sàn', '678\\.000 đ']) assert.match(dynamic, new RegExp(value), value)
    const noInvoice = render('/system/survey-orders/' + orderId, { order: { ...detail, status: 'AWAITING_APPOINTMENT', invoiceTotalAmount: null, dueAmount: null, paidAmount: 0, flights: [], assignedManagerProfileId: null, assignedManagerName: null,
      currentAppointment: { appointmentId: 'a', purpose: 'CAPTURE', flightType: 'MAP', startAt: '2099-01-01T01:00:00Z', endAt: '2099-01-01T03:00:00Z', status: 'PROPOSED', appointmentVersion: 1 } } })
    for (const value of ['Đơn chưa chốt hóa đơn', 'Chưa có lượt bay nào', 'Chưa phân công', 'Lịch bay lập bản đồ', 'Tổng hóa đơn</dt><dd>Chưa chốt hóa đơn', 'Chưa có giao dịch']) assert.match(noInvoice, new RegExp(value), value)
    assert.doesNotMatch(render('/system/survey-orders/' + orderId, { order: { ...detail, status: 'COMPLETED' } }), /<span>Hủy đơn<\/span>/)
    assert.match(render('/system/survey-orders/not-a-guid'), /Liên kết đơn khảo sát không hợp lệ/)
    assert.equal(fetches, 0)
  } finally {
    clients.forEach(client => client.clear())
    globalThis.fetch = originalFetch
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage); else delete globalThis.sessionStorage
    await server.close()
  }
})
