import { ApiError, apiRequest } from '../../api/client'
import type { OwnerBalanceCheckout, OwnerCancellationBody, OwnerSurveyFlight, OwnerSurveyInvoice, OwnerSurveyOrder } from './ownerOrderTypes'
import { ownerOrderStatusQuery } from './ownerOrderWorkflow'
import type { Page } from './types'

const base = '/api/v3/tenant-owner/survey-orders'
export const createOwnerBalanceCheckout = (token: string, orderId: string, checkoutToken: string, idempotencyKey: string) =>
  apiRequest<OwnerBalanceCheckout>(`${base}/${encodeURIComponent(orderId)}/balance-checkouts`, {
    token, method: 'POST', body: { checkoutToken, idempotencyKey },
  })
// 200: đơn đã hủy ({ success, orderId }). 202: đơn đã bay nên BE chỉ ghi nhận yêu cầu hủy chờ System Admin
// ({ orderId, requestId, ... }). Web chỉ cho hủy trước khi bay, nên 202 chỉ xảy ra khi đơn vừa chuyển bước lúc đang mở trang.
export type OwnerCancellationResult = { success?: boolean; orderId: string; requestId?: string; refundAmount?: number; retainedAmount?: number }
export const cancelOwnerOrder = (token: string, orderId: string, body: OwnerCancellationBody) =>
  apiRequest<OwnerCancellationResult>(`${base}/${encodeURIComponent(orderId)}/cancellation`, { token, method: 'POST', body })
export function getOwnerOrders(token: string, pageNumber = 1, status = '', signal?: AbortSignal) {
  const params = new URLSearchParams({ pageNumber: String(pageNumber), pageSize: '20' })
  if (status) {
    if (!ownerOrderStatusQuery[status]) throw new Error('Trạng thái lọc đơn không hợp lệ.')
    params.set('status', ownerOrderStatusQuery[status])
  }
  return apiRequest<Page<OwnerSurveyOrder>>(`${base}?${params}`, { token, signal, cache: 'no-store' })
}
export async function getOwnerOrder(token: string, orderId: string, signal?: AbortSignal) {
  const order = await apiRequest<OwnerSurveyOrder>(`${base}/${encodeURIComponent(orderId)}`, { token, signal, cache: 'no-store' })
  if (order.surveyOrderId.toLowerCase() !== orderId.toLowerCase()) throw new Error('Thông tin đơn không khớp yêu cầu. Tải lại để kiểm tra.')
  return order
}

export async function getOwnerOrderInvoice(token: string, orderId: string, signal?: AbortSignal) {
  try {
    const invoice = await apiRequest<OwnerSurveyInvoice>(`${base}/${encodeURIComponent(orderId)}/invoice`, { token, signal, cache: 'no-store' })
    if (invoice.orderId.toLowerCase() !== orderId.toLowerCase()) throw new Error('Hóa đơn không khớp với đơn khảo sát.')
    return invoice
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'Invoice.NotFound') return null
    throw error
  }
}

// Các lượt bay của đơn, BE trả mảng đã sắp theo attemptIndex. Đơn chưa bay trả [].
export async function getOwnerOrderFlights(token: string, orderId: string, signal?: AbortSignal) {
  const flights = await apiRequest<OwnerSurveyFlight[]>(`${base}/${encodeURIComponent(orderId)}/flights`, { token, signal, cache: 'no-store' })
  if (!Array.isArray(flights)) throw new Error('Danh sách lượt bay không hợp lệ.')
  return [...flights].sort((a, b) => a.attemptIndex - b.attemptIndex)
}
