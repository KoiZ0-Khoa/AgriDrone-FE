import { apiRequest, apiRequestFile } from '../../api/client'
import type { MonthlyFinancialReport, RevenueFilters, RevenueOrderPage } from './revenueTypes'

const revenue = '/api/v3/system-admin/reports/revenue'

// "Tất cả dịch vụ" = bỏ hẳn tham số service, không gửi service=ALL.
export function revenueQuery(filters: RevenueFilters) {
  const params = new URLSearchParams({ year: String(filters.year), month: String(filters.month) })
  if (filters.service) params.set('service', filters.service)
  return params.toString()
}

export function getRevenueReport(token: string, filters: RevenueFilters, signal?: AbortSignal) {
  return apiRequest<MonthlyFinancialReport>(`${revenue}?${revenueQuery(filters)}`, { token, signal })
}

export const revenueFileName = (filters: Pick<RevenueFilters, 'year' | 'month'>) =>
  `revenue-${String(filters.year).padStart(4, '0')}-${String(filters.month).padStart(2, '0')}.xlsx`

export function exportRevenueReport(token: string, filters: RevenueFilters & { snapshotId?: string | null }, signal?: AbortSignal) {
  const params = new URLSearchParams(revenueQuery(filters))
  if (filters.snapshotId) params.set('snapshotId', filters.snapshotId)
  return apiRequestFile(`${revenue}/export?${params}`, { token, signal, fallbackFileName: revenueFileName(filters) })
}

const systemOrders = '/api/system-admin/survey-orders'
const ORDER_PAGE_SIZE = 100 // BE giới hạn pageSize ≤ 100.
const ORDER_PAGE_LIMIT = 20

// Danh bạ đơn để tra tên nông trại theo orderId; lỗi ở đây chỉ làm bảng rơi về mã đơn rút gọn.
export async function getRevenueOrderDirectory(token: string, signal?: AbortSignal) {
  const page = (pageNumber: number) => apiRequest<RevenueOrderPage>(`${systemOrders}?pageNumber=${pageNumber}&pageSize=${ORDER_PAGE_SIZE}`, { token, signal })
  const first = await page(1)
  const pages = Math.min(Math.ceil(first.totalCount / ORDER_PAGE_SIZE), ORDER_PAGE_LIMIT)
  const rest = await Promise.all(Array.from({ length: Math.max(pages - 1, 0) }, (_, index) => page(index + 2)))
  return [first, ...rest].flatMap(result => result.items)
}
