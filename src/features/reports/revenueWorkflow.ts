import { ApiError } from '../../api/client'
import { workflowError } from '../surveys/workflow'
import type { FinancialReportLine, MonthlyFinancialReport, RevenueFilters, RevenueLineService, RevenueServiceFilter } from './revenueTypes'

const VN_OFFSET_MS = 7 * 3600_000 // Asia/Ho_Chi_Minh cố định UTC+7, không DST — trùng FinancialReportPeriod của BE.
export const REVENUE_MIN_YEAR = 2000

export const revenueServiceLabels: Record<RevenueLineService, string> = { MAP: 'Bản đồ (MAP)', COMBO: 'Combo (COMBO)', UNKNOWN: 'Chưa phân loại' }

// Tháng/năm hiện tại theo giờ Việt Nam, không theo múi giờ trình duyệt.
export function currentVnPeriod(now = Date.now()) {
  const vn = new Date(now + VN_OFFSET_MS)
  return { year: vn.getUTCFullYear(), month: vn.getUTCMonth() + 1 }
}

export function isFuturePeriod(period: { year: number; month: number }, now = Date.now()) {
  const current = currentVnPeriod(now)
  return period.year > current.year || (period.year === current.year && period.month > current.month)
}

const normalizeService = (value: string | null): RevenueServiceFilter | null => {
  const service = value?.trim().toUpperCase()
  return service === 'MAP' || service === 'COMBO' ? service : null
}

// Bộ lọc đã áp dụng nằm trên URL; giá trị sai/kỳ tương lai rơi về tháng hiện tại để không diễn giải số dư hiện tại thành tương lai.
export function parseRevenueFilters(params: URLSearchParams, now = Date.now()): RevenueFilters {
  const current = currentVnPeriod(now)
  const year = Number(params.get('year'))
  const month = Number(params.get('month'))
  const valid = Number.isInteger(year) && Number.isInteger(month) && year >= REVENUE_MIN_YEAR && month >= 1 && month <= 12 && !isFuturePeriod({ year, month }, now)
  return { ...(valid ? { year, month } : current), service: normalizeService(params.get('service')) }
}

export function revenueSearchParams(filters: RevenueFilters) {
  const params = new URLSearchParams({ year: String(filters.year), month: String(filters.month) })
  if (filters.service) params.set('service', filters.service)
  return params
}

const vndFormatter = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
// Không ép số âm về 0: doanh thu thuần / dòng tiền thuần có thể âm.
export const revenueMoney = (value: number) => vndFormatter.format(value)
export const revenueCount = (value: number) => new Intl.NumberFormat('vi-VN').format(value)

export function vnDateTime(value: string) {
  const time = Date.parse(value)
  return Number.isFinite(time)
    ? new Date(time).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'Chưa có'
}

export const periodLabel = (period: { year: number; month: number }) => `Tháng ${period.month}/${period.year}`

// BE chỉ có dữ liệu từ lúc áp migration lịch sử: kỳ kết thúc trước mốc này không có dòng nào để lập báo cáo.
export function periodBeforeHistory(report: Pick<MonthlyFinancialReport, 'endUtc' | 'historyAvailableFrom'>) {
  return Date.parse(report.endUtc) <= Date.parse(report.historyAvailableFrom)
}
export function periodStartsBeforeHistory(report: Pick<MonthlyFinancialReport, 'startUtc' | 'historyAvailableFrom'>) {
  return Date.parse(report.startUtc) < Date.parse(report.historyAvailableFrom)
}
export function periodInProgress(report: Pick<MonthlyFinancialReport, 'endUtc'>, now = Date.now()) {
  return Date.parse(report.endUtc) > now
}

// Lý do cụ thể khiến historicalBalancesComplete = false (false không có nghĩa là API lỗi).
export function incompleteReasons(report: MonthlyFinancialReport, now = Date.now()) {
  const reasons: string[] = []
  if (periodBeforeHistory(report)) reasons.push(`Kỳ này kết thúc trước thời điểm hệ thống bắt đầu lưu lịch sử báo cáo (${vnDateTime(report.historyAvailableFrom)}), nên không có số liệu để lập báo cáo.`)
  else if (periodStartsBeforeHistory(report)) reasons.push(`Hệ thống bắt đầu lưu lịch sử báo cáo từ ${vnDateTime(report.historyAvailableFrom)}, sau ngày đầu kỳ.`)
  if (periodInProgress(report, now)) reasons.push('Tháng chưa kết thúc, số liệu được tính đến thời điểm lập báo cáo.')
  if (report.reconciliationOrders > 0) reasons.push(`Có ${revenueCount(report.reconciliationOrders)} đơn cần đối soát.`)
  return reasons
}

export const lineMatchesSearch = (line: FinancialReportLine, search: string) =>
  !search.trim() || line.orderNumber.toLowerCase().includes(search.trim().toLowerCase())

export function revenueError(error: unknown, action: 'view' | 'export' = 'view') {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'Bộ lọc báo cáo không hợp lệ. Chọn lại tháng, năm và dịch vụ rồi thử lại.'
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'
    if (error.status === 403) return action === 'export'
      ? 'Không thể xuất báo cáo: tài khoản không có quyền System Admin hoặc phiên làm việc thiếu thông tin xác thực. Hãy đăng nhập lại rồi thử lại.'
      : 'Bạn không có quyền xem báo cáo doanh thu.'
    if (error.status === 404) return 'Máy chủ chưa có API báo cáo doanh thu. Kiểm tra phiên bản backend đã triển khai.'
    if (error.status === 409 && action === 'export') return 'Bản báo cáo đang xem đã hết hiệu lực. Nhấn Tải lại trước khi xuất Excel.'
    if (error.status === 500 && !error.code) return 'Máy chủ chưa lập được báo cáo. Vui lòng thử lại sau.'
  }
  return workflowError(error)
}

export const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401

export type RevenuePeriod = { year: number; month: number }

export function shiftPeriod(period: RevenuePeriod, delta: number): RevenuePeriod {
  const index = period.year * 12 + period.month - 1 + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

// n kỳ liên tiếp kết thúc ở kỳ đang xem, cũ → mới; bỏ kỳ trước năm tối thiểu.
export const recentPeriods = (period: RevenuePeriod, count: number) =>
  Array.from({ length: count }, (_, index) => shiftPeriod(period, index - count + 1)).filter(item => item.year >= REVENUE_MIN_YEAR)

// % thay đổi so với kỳ trước; null khi kỳ trước bằng 0 (không chia được, không bịa số).
export function percentChange(current: number, previous: number | null | undefined) {
  if (previous == null || previous === 0) return null
  return ((current - previous) / Math.abs(previous)) * 100
}

export const reportNetRevenue = (report: Pick<MonthlyFinancialReport, 'netRevenue' | 'netServiceRevenue'>) => report.netRevenue ?? report.netServiceRevenue
export const lineNetRevenue = (line: FinancialReportLine) => line.netRevenue ?? line.publishedServiceValue - line.serviceRefunds
// Hoàn tiền khiếu nại; BE cũ chỉ có serviceRefunds.
export const complaintRefunds = (value: Pick<FinancialReportLine, 'complaintRefunds' | 'completedRefunds' | 'serviceRefunds'>) =>
  value.complaintRefunds ?? value.completedRefunds ?? value.serviceRefunds

type RefundFields = Pick<FinancialReportLine, 'complaintRefunds' | 'completedRefunds' | 'serviceRefunds' | 'cancellationRefunds' | 'serviceFailureRefunds' | 'overpaymentRefunds' | 'unclassifiedRefunds'>
export type RefundRow = { key: string; label: string; hint: string; value: number }

// Các khoản hoàn đã chuyển trong kỳ, đúng các nhóm BE cộng vào completedRefunds (cùng bị trừ khỏi doanh thu thuần).
// Từ bảng giá động: hủy trước hạn hoàn T(d), hủy do lỗi AgriDrone hoàn 100%. Hoàn khiếu nại luôn hiện; nhóm khác chỉ hiện khi khác 0.
export function refundRows(value: RefundFields): RefundRow[] {
  const rows: RefundRow[] = [
    { key: 'complaint', label: 'Hoàn tiền khiếu nại', hint: 'Khiếu nại kết quả đã được duyệt và chuyển khoản hoàn trong kỳ.', value: complaintRefunds(value) },
    { key: 'cancellation', label: 'Hoàn tiền do khách hủy trước hạn', hint: 'Phí di chuyển hoàn cho khách khi hủy trước hạn chót.', value: value.cancellationRefunds ?? 0 },
    { key: 'serviceFailure', label: 'Hoàn tiền do lỗi phía AgriDrone', hint: 'Hoàn toàn bộ số đã thu khi đơn bị hủy vì AgriDrone không thể hoàn thành dịch vụ.', value: value.serviceFailureRefunds ?? 0 },
    { key: 'overpayment', label: 'Hoàn tiền thanh toán thừa', hint: 'Phần khách trả vượt số phải thu đã được hoàn.', value: value.overpaymentRefunds ?? 0 },
    { key: 'unclassified', label: 'Hoàn tiền chưa phân loại', hint: 'Khoản hoàn chưa xác định được nguồn; cần kiểm tra.', value: value.unclassifiedRefunds ?? 0 },
  ]
  return rows.filter(row => row.key === 'complaint' || row.value !== 0)
}
// Tổng các khoản hoàn trừ vào doanh thu thuần.
export const totalRefunds = (value: RefundFields) => value.completedRefunds ?? refundRows(value).reduce((sum, row) => sum + row.value, 0)

export function reportRequestKindLabel(line: Pick<FinancialReportLine, 'requestKind' | 'isLegacy'>) {
  if (line.requestKind === 'FIRST') return 'Khảo sát lần đầu'
  if (line.requestKind === 'FOLLOW_UP') return 'Khảo sát định kỳ'
  return line.isLegacy ? 'Hệ cũ (Legacy)' : '—'
}

export function reportLineStatus(line: FinancialReportLine) {
  if (line.needsReconciliation) return 'Cần đối soát'
  if (line.publishedInPeriod) return 'Đã công bố KQ'
  if (line.depositsHeld > 0) return 'Đang giữ cọc'
  if (line.unpriced) return 'Chưa chốt giá'
  if (line.outstandingBalance > 0) return 'Chờ thanh toán'
  if ((line.completedRefunds ?? complaintRefunds(line)) > 0 || line.cashRefunds > 0) return 'Phát sinh hoàn tiền'
  if (line.cancellationRetention > 0) return 'Hủy đơn (Giữ phí)'
  return 'Phát sinh trong kỳ'
}

export const lineNetCash = (line: Pick<FinancialReportLine, 'cashReceipts' | 'cashRefunds'>) => line.cashReceipts - line.cashRefunds

// Mã đơn sinh tự động (SO-<hex>) vô nghĩa với người đọc: giữ mã do người đặt, còn lại rút còn 6 ký tự cuối.
export function shortOrderRef(orderNumber: string) {
  const text = orderNumber.trim()
  if (!/[0-9a-f]{16,}/i.test(text)) return text
  return `#${text.replace(/[^0-9a-z]/gi, '').slice(-6).toUpperCase()}`
}

const compactNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
// Nhãn trục gọn kiểu kế toán Việt: 300k, 1,2 tr, 2 tỷ.
export function compactMoney(value: number) {
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${compactNumber.format(value / 1e9)} tỷ`
  if (abs >= 1e6) return `${compactNumber.format(value / 1e6)} tr`
  if (abs >= 1e3) return `${compactNumber.format(value / 1e3)}k`
  return compactNumber.format(value)
}

export function vnDate(value: string) {
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
}

// Trục y "đẹp" (bội số 1/2/5 × 10^n) bao cả giá trị âm.
export function niceScale(values: number[], ticks = 4) {
  const min = Math.min(0, ...values)
  const max = Math.max(0, ...values)
  if (min === max) return { min: 0, max: 1, step: 1, empty: true }
  const raw = (max - min) / ticks
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 5, 10].find(factor => factor * magnitude >= raw) ?? 10) * magnitude
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step, empty: false }
}

export const lineMatchesQuery = (line: Pick<FinancialReportLine, 'orderNumber' | 'farmName'>, search: string) => {
  const query = search.trim().toLowerCase()
  return !query || line.orderNumber.toLowerCase().includes(query) || (line.farmName?.toLowerCase().includes(query) ?? false)
}
