import type { PaymentSession } from './orderTypes'
import type { OwnerBalanceCheckout, OwnerSurveyInvoice, OwnerSurveyOrder } from './ownerOrderTypes'
import type { PaymentHistory } from './paymentWorkflow'
import { paymentCheckoutUrl } from './paymentWorkflow'

const prefix = 'agridrone.checkout.'
export const checkoutStorageKey = (tenantId: string, email: string, orderId: string) => prefix + JSON.stringify([tenantId, email, orderId])
export function rememberCheckout(key: string, payment: PaymentSession) {
  try {
    if (!['PENDING', 'PROCESSING'].includes(payment.paymentStatus) || !paymentCheckoutUrl(payment, payment.surveyOrderId)) { forgetCheckout(key); return }
    // Explicit allowlist: never persist the provider clientToken or the user's bearer token.
    sessionStorage.setItem(key, JSON.stringify({ surveyPaymentId: payment.surveyPaymentId, surveyOrderId: payment.surveyOrderId,
      paidServiceAppointmentId: payment.paidServiceAppointmentId, appointmentId: payment.appointmentId, amount: payment.amount, currency: payment.currency,
      paymentStatus: payment.paymentStatus, redirectUrl: payment.redirectUrl, expiresAt: payment.expiresAt, paymentVersion: payment.paymentVersion, orderVersion: payment.orderVersion }))
  } catch { /* Checkout still works in memory when session storage is unavailable. */ }
}
export function forgetCheckout(key: string) { try { sessionStorage.removeItem(key) } catch { /* Storage may be unavailable. */ } }
export function readCheckout(key: string, orderId: string): PaymentSession | null {
  try {
    const item = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PaymentSession | null
    if (!item || typeof item.surveyPaymentId !== 'string' || typeof item.currency !== 'string' || !['PENDING', 'PROCESSING'].includes(item.paymentStatus) || !paymentCheckoutUrl(item, orderId)) { forgetCheckout(key); return null }
    return item
  } catch { forgetCheckout(key); return null }
}
export function depositCheckoutMatchesOrder(payment: PaymentSession, order: OwnerSurveyOrder, now = Date.now()) {
  const appointment = order.currentAppointment
  return payment.surveyOrderId === order.surveyOrderId && order.status === 'AWAITING_DEPOSIT' &&
    Number.isFinite(payment.amount) && payment.amount > 0 && payment.currency === 'VND' &&
    appointment?.purpose === 'CAPTURE' && appointment.status === 'CONFIRMED' && payment.appointmentId === appointment.appointmentId && Date.parse(appointment.endAt) > now
}
export function restoredCheckoutMatches(payment: PaymentSession, order: OwnerSurveyOrder, history: PaymentHistory | undefined, now = Date.now()) {
  return history?.surveyOrderId === order.surveyOrderId && depositCheckoutMatchesOrder(payment, order, now) &&
    history.payments.some(item => item.surveyPaymentId === payment.surveyPaymentId && item.purpose === 'ORDER_DEPOSIT' &&
      item.amount === payment.amount && item.currency === payment.currency && ['PENDING', 'PROCESSING'].includes(item.status))
}
export function clearSavedCheckouts() {
  try { for (let index = sessionStorage.length - 1; index >= 0; index--) { const key = sessionStorage.key(index); if (key?.startsWith(prefix)) sessionStorage.removeItem(key) } } catch { /* Logout must work even without storage. */ }
}

// Phiên thanh toán phần còn lại: lưu riêng (khóa có hậu tố 'balance') để F5 vẫn mở lại được link.
// Chỉ khôi phục khi còn khớp đúng phiên bản hóa đơn, số tiền còn lại và giao dịch vẫn đang chờ trong lịch sử.
export type SavedBalanceCheckout = Pick<OwnerBalanceCheckout, 'orderId' | 'paymentId' | 'invoiceRevisionNumber' | 'amount' | 'currency' | 'paymentStatus' | 'redirectUrl' | 'expiresAt'>
export const balanceCheckoutStorageKey = (tenantId: string, email: string, orderId: string) => prefix + JSON.stringify([tenantId, email, orderId, 'balance'])
export function balanceCheckoutUrl(checkout: SavedBalanceCheckout, orderId: string, now = Date.now()) {
  return paymentCheckoutUrl({ surveyOrderId: checkout.orderId.toLowerCase(), amount: checkout.amount, paymentStatus: checkout.paymentStatus,
    expiresAt: checkout.expiresAt ?? '', redirectUrl: checkout.redirectUrl }, orderId.toLowerCase(), now)
}
export function rememberBalanceCheckout(key: string, checkout: SavedBalanceCheckout) {
  try {
    if (!balanceCheckoutUrl(checkout, checkout.orderId)) { forgetCheckout(key); return }
    const { orderId, paymentId, invoiceRevisionNumber, amount, currency, paymentStatus, redirectUrl, expiresAt } = checkout
    sessionStorage.setItem(key, JSON.stringify({ orderId, paymentId, invoiceRevisionNumber, amount, currency, paymentStatus, redirectUrl, expiresAt }))
  } catch { forgetCheckout(key) }
}
export function readBalanceCheckout(key: string, orderId: string, now = Date.now()): SavedBalanceCheckout | null {
  try {
    const item = JSON.parse(sessionStorage.getItem(key) ?? 'null') as SavedBalanceCheckout | null
    if (!item || typeof item.orderId !== 'string' || typeof item.paymentId !== 'string' || typeof item.currency !== 'string' ||
        typeof item.invoiceRevisionNumber !== 'number' || !balanceCheckoutUrl(item, orderId, now)) { forgetCheckout(key); return null }
    return item
  } catch { forgetCheckout(key); return null }
}
export function balanceCheckoutMatchesInvoice(checkout: SavedBalanceCheckout, order: OwnerSurveyOrder, invoice: Pick<OwnerSurveyInvoice, 'invoiceRevisionNumber' | 'dueAmount' | 'currency'>) {
  return order.status === 'AWAITING_SETTLEMENT' && checkout.orderId.toLowerCase() === order.surveyOrderId.toLowerCase() &&
    checkout.invoiceRevisionNumber === invoice.invoiceRevisionNumber && checkout.amount === invoice.dueAmount && checkout.currency === invoice.currency
}
// 'open': lịch sử còn giao dịch đang chờ đúng số tiền; 'closed': đã xong/thất bại/khác số; 'unknown': lịch sử chưa có giao dịch này.
export function balanceCheckoutHistoryState(checkout: SavedBalanceCheckout, history: PaymentHistory | undefined): 'open' | 'closed' | 'unknown' {
  const item = history?.payments.find(payment => payment.surveyPaymentId.toLowerCase() === checkout.paymentId.toLowerCase())
  if (!item) return 'unknown'
  return ['PENDING', 'PROCESSING'].includes(item.status) && item.amount === checkout.amount && item.currency === checkout.currency ? 'open' : 'closed'
}
