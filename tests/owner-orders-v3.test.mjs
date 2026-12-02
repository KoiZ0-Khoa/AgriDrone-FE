import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import ts from 'typescript'
import { orderId, settlementOrder, ownerInvoice } from './owner-payment-fixtures.mjs'

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = dataUrl(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const v3WorkflowUrl = dataUrl(compile('../src/features/surveys/v3Workflow.ts'))
const workflowUrl = dataUrl(compile('../src/features/surveys/ownerOrderWorkflow.ts').replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl)))
const paymentWorkflowUrl = dataUrl(compile('../src/features/surveys/paymentWorkflow.ts'))
const api = await import(dataUrl(compile('../src/features/surveys/ownerOrderApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl)).replace("'./ownerOrderWorkflow'", JSON.stringify(workflowUrl))))
const labels = await import(dataUrl(compile('../src/features/surveys/flightLabels.ts')))
const storage = await import(dataUrl(compile('../src/features/surveys/checkoutStorage.ts').replace("'./paymentWorkflow'", JSON.stringify(paymentWorkflowUrl))))
const originalFetch = globalThis.fetch
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage); else delete globalThis.sessionStorage
})

test('flights come from the V3 Owner route, sorted by attempt index; an empty list is valid', async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, `http://test.local/api/v3/tenant-owner/survey-orders/${orderId}/flights`)
    assert.equal(options.headers.Authorization, 'Bearer owner')
    return Response.json([{ captureAttemptId: 'b', attemptIndex: 2 }, { captureAttemptId: 'a', attemptIndex: 1 }])
  }
  assert.deepEqual((await api.getOwnerOrderFlights('owner', orderId)).map(item => item.captureAttemptId), ['a', 'b'])
  globalThis.fetch = async () => Response.json([])
  assert.deepEqual(await api.getOwnerOrderFlights('owner', orderId), [])
  globalThis.fetch = async () => Response.json({ items: [] })
  await assert.rejects(api.getOwnerOrderFlights('owner', orderId), /không hợp lệ/)
})

test('all 10 capture attempt statuses, flight types and appointment titles have Vietnamese labels', () => {
  const statuses = ['PLANNED', 'PREFLIGHT_READY', 'IN_FLIGHT', 'AWAITING_UPLOAD', 'UPLOADED', 'PROCESSING', 'ACCEPTED', 'REFLIGHT_REQUIRED', 'FLIGHT_FAILED', 'CANCELLED']
  assert.deepEqual(Object.keys(labels.captureAttemptStatus).sort(), [...statuses].sort())
  for (const status of statuses) assert.doesNotMatch(labels.attemptStatusView(status).label, /^[A-Z_]+$/, status)
  assert.equal(labels.attemptStatusView('ACCEPTED').color, 'success')
  assert.equal(labels.attemptStatusView('FLIGHT_FAILED').color, 'error')
  assert.equal(labels.attemptStatusView('NEW_STATUS').label, 'NEW_STATUS')
  assert.equal(labels.flightTypeLabel({ flightType: 'MAP', baseFlightType: 'MAP', reflightTriggerStatus: null }), 'Bay lập bản đồ')
  assert.equal(labels.flightTypeLabel({ flightType: 'DISEASE_CAPTURE', baseFlightType: 'DISEASE_CAPTURE', reflightTriggerStatus: null }), 'Bay sàng lọc bệnh')
  assert.equal(labels.flightTypeLabel({ flightType: 'REFLIGHT', baseFlightType: 'MAP', reflightTriggerStatus: 'REFLIGHT_REQUIRED' }), 'Bay lại chất lượng · Bản đồ')
  assert.equal(labels.flightTypeLabel({ flightType: 'REFLIGHT', baseFlightType: 'DISEASE_CAPTURE', reflightTriggerStatus: 'FLIGHT_FAILED' }), 'Bay lại do sự cố bay · Sàng lọc bệnh')
  assert.equal(labels.appointmentTitle({ purpose: 'CAPTURE', flightType: 'MAP' }), 'Lịch bay lập bản đồ')
  assert.equal(labels.appointmentTitle({ purpose: 'DISEASE_CAPTURE', flightType: 'DISEASE_CAPTURE' }), 'Lịch bay sàng lọc bệnh')
  assert.equal(labels.appointmentTitle({ purpose: 'CAPTURE', flightType: 'REFLIGHT' }), 'Lịch bay lại')
  assert.equal(labels.appointmentTitle({ purpose: 'DISEASE_CAPTURE' }), 'Lịch bay bệnh')
  assert.equal(labels.appointmentTitle(null), 'Lịch bay')
  assert.equal(labels.requestKindLabels.FOLLOW_UP, 'Khảo sát định kỳ')
})

test('balance checkout survives a reload only while invoice revision, amount and pending payment still match', () => {
  const items = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key),
    get length() { return items.size }, key: index => [...items.keys()][index] ?? null,
  } })
  const key = storage.balanceCheckoutStorageKey('tenant', 'owner@example.test', orderId)
  assert.notEqual(key, storage.checkoutStorageKey('tenant', 'owner@example.test', orderId), 'deposit and balance sessions use different keys')
  const checkout = { orderId: orderId.toUpperCase(), paymentId: 'pay-1', invoiceRevisionId: 'rev', invoiceRevisionNumber: 2, amount: 940000, currency: 'VND',
    paymentStatus: 'PENDING', redirectUrl: 'https://pay.example/checkout/1', expiresAt: '2099-01-01T00:00:00Z', clientToken: 'secret' }
  storage.rememberBalanceCheckout(key, checkout)
  assert.doesNotMatch(items.get(key), /secret|invoiceRevisionId/, 'only allow-listed fields are stored')
  const saved = storage.readBalanceCheckout(key, orderId)
  assert.equal(saved.paymentId, 'pay-1')
  assert.equal(storage.balanceCheckoutUrl(saved, orderId), 'https://pay.example/checkout/1')
  assert.equal(storage.balanceCheckoutMatchesInvoice(saved, settlementOrder, ownerInvoice), true)
  assert.equal(storage.balanceCheckoutMatchesInvoice(saved, settlementOrder, { ...ownerInvoice, invoiceRevisionNumber: 3 }), false)
  assert.equal(storage.balanceCheckoutMatchesInvoice(saved, settlementOrder, { ...ownerInvoice, dueAmount: 0 }), false)
  assert.equal(storage.balanceCheckoutMatchesInvoice(saved, { ...settlementOrder, status: 'COMPLETED' }, ownerInvoice), false)
  const payment = { surveyPaymentId: 'PAY-1', amount: 940000, currency: 'VND', status: 'PROCESSING' }
  assert.equal(storage.balanceCheckoutHistoryState(saved, { surveyOrderId: orderId, payments: [payment] }), 'open')
  assert.equal(storage.balanceCheckoutHistoryState(saved, { surveyOrderId: orderId, payments: [{ ...payment, status: 'PAID' }] }), 'closed')
  assert.equal(storage.balanceCheckoutHistoryState(saved, { surveyOrderId: orderId, payments: [] }), 'unknown')
  assert.equal(storage.balanceCheckoutHistoryState(saved, undefined), 'unknown')
  // Phiên đã hết hạn hoặc dữ liệu hỏng bị xóa khi đọc lại.
  assert.equal(storage.readBalanceCheckout(key, orderId, Date.parse('2100-01-01T00:00:00Z')), null)
  assert.equal(items.has(key), false)
  items.set(key, '{broken')
  assert.equal(storage.readBalanceCheckout(key, orderId), null)
  storage.rememberBalanceCheckout(key, { ...checkout, paymentStatus: 'PAID' })
  assert.equal(items.has(key), false)
  storage.rememberBalanceCheckout(key, checkout)
  storage.clearSavedCheckouts()
  assert.equal(items.size, 0, 'logout clears the balance session too')
})
