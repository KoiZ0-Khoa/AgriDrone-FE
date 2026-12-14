import { ApiError, apiRequest } from '../../api/client'
import type { Page } from './types'
import type { OwnerSurveyInvoice } from './ownerOrderTypes'
import type { PaymentHistory } from './paymentWorkflow'
import type { SystemOrder, SystemOrderDetail, SystemOrderFilters } from './systemOrderTypes'

const orders = '/api/v3/system-admin/survey-orders'

export function getSystemOrders(token: string, page: number, filters: SystemOrderFilters, signal?: AbortSignal) {
  const params = new URLSearchParams({ pageNumber: String(page), pageSize: '20' })
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  return apiRequest<Page<SystemOrder>>(`${orders}?${params}`, { token, signal })
}

export async function findSystemOrderByNumber(token: string, orderNumber: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ pageNumber: '1', pageSize: '1', orderNumber })
  const page = await apiRequest<Page<SystemOrder>>(`${orders}?${params}`, { token, signal, cache: 'no-store' })
  return page.items.find(item => item.orderNumber.toLowerCase() === orderNumber.toLowerCase()) ?? page.items[0] ?? null
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const orderPath = (orderId: string) => `${orders}/${encodeURIComponent(orderId)}`

export async function getSystemOrder(token: string, orderId: string, signal?: AbortSignal) {
  const order = await apiRequest<SystemOrderDetail>(orderPath(orderId), { token, signal, cache: 'no-store' })
  if (!sameId(order.surveyOrderId, orderId)) throw new Error('Thông tin đơn không khớp yêu cầu. Tải lại để kiểm tra.')
  return { ...order, flights: [...(order.flights ?? [])].sort((a, b) => a.attemptIndex - b.attemptIndex) }
}
export async function getSystemOrderPayments(token: string, orderId: string, signal?: AbortSignal) {
  const history = await apiRequest<PaymentHistory>(`${orderPath(orderId)}/payments`, { token, signal, cache: 'no-store' })
  if (!sameId(history.surveyOrderId, orderId)) throw new Error('Lịch sử thanh toán không khớp đơn.')
  return history
}
// Hóa đơn chốt hiện hành; null khi đơn chưa chốt hóa đơn (404 Invoice.NotFound). Endpoint admin không cấp checkoutToken.
export async function getSystemOrderInvoice(token: string, orderId: string, signal?: AbortSignal) {
  try {
    const invoice = await apiRequest<OwnerSurveyInvoice>(`${orderPath(orderId)}/invoice`, { token, signal, cache: 'no-store' })
    if (!sameId(invoice.orderId, orderId)) throw new Error('Hóa đơn không khớp với đơn khảo sát.')
    return invoice
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'Invoice.NotFound') return null
    throw error
  }
}

// Lệnh hoàn tiền sinh ra khi hủy đơn (owner hủy trước hạn: hoàn T(d); Admin hủy do lỗi AgriDrone: hoàn 100%).
// BE d8acdcb2: chỉ có số tiền và trạng thái, không có tài khoản nhận của khách.
export type CancellationRefundStatus = 'PENDING' | 'RESERVED' | 'EXECUTING' | 'COMPLETED' | 'CANCELLED'
export type CancellationRefund = { refundObligationId: string; amount: number; currency: string; status: CancellationRefundStatus | string; completedAt: string | null }
export type CancellationRefundTransfer = { refundObligationId: string; operationId: string; amount: number; recordedAt: string }

export const getCancellationRefunds = (token: string, orderId: string, signal?: AbortSignal) =>
  apiRequest<CancellationRefund[]>(`${orderPath(orderId)}/cancellation-refunds`, { token, signal, cache: 'no-store' })
// amount phải đúng bằng số tiền của lệnh hoàn; operationId giữ nguyên khi gửi lại để BE nhận ra lần thử lại.
export const recordCancellationRefundTransfer = (token: string, orderId: string, obligationId: string, body: { operationId: string; transferReference: string; amount: number }) =>
  apiRequest<CancellationRefundTransfer>(`${orderPath(orderId)}/cancellation-refunds/${encodeURIComponent(obligationId)}/record-transfer`, { token, method: 'POST', body })
