import { apiRequest, apiRequestFile } from '../../api/client'
import type { MonthlyFinancialReport, RevenueFilters, RevenuePeriod } from './revenueTypes'

const revenue = '/api/v3/system-admin/reports/revenue'

// "Tất cả dịch vụ" = bỏ hẳn tham số service, không gửi service=ALL.
export function revenueQuery(filters: RevenueFilters) {
  const params = new URLSearchParams({ year: String(filters.year) })
  if (filters.periodType === 'MONTH') params.set('month', String(filters.month))
  else if (filters.periodType === 'QUARTER') params.set('quarter', String(filters.quarter))
  else params.set('periodType', 'YEAR')
  if (filters.service) params.set('service', filters.service)
  return params.toString()
}

export function getRevenueReport(token: string, filters: RevenueFilters, signal?: AbortSignal) {
  return apiRequest<MonthlyFinancialReport>(`${revenue}?${revenueQuery(filters)}`, { token, signal })
}

// Trùng tên tệp BE đặt; chỉ dùng khi phản hồi thiếu Content-Disposition.
export const revenueFileName = (period: RevenuePeriod) =>
  `revenue-${period.year}${period.periodType === 'MONTH' ? `-${String(period.month).padStart(2, '0')}` : period.periodType === 'QUARTER' ? `-Q${period.quarter}` : ''}.xlsx`

export function exportRevenueReport(token: string, filters: RevenueFilters & { snapshotId?: string | null }, signal?: AbortSignal) {
  const params = new URLSearchParams(revenueQuery(filters))
  if (filters.snapshotId) params.set('snapshotId', filters.snapshotId)
  return apiRequestFile(`${revenue}/export?${params}`, { token, signal, fallbackFileName: revenueFileName(filters) })
}
