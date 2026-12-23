import { ApiError } from '../../api/client'
import { workflowError } from '../surveys/workflow'
import type { FinancialReportLine, MonthlyFinancialReport, OperatingCostSummary, RevenueFilters, RevenuePeriod, RevenuePeriodType, RevenueServiceFilter } from './revenueTypes'

const VN_OFFSET_MS = 7 * 3600_000 // Asia/Ho_Chi_Minh cố định UTC+7, không DST — trùng FinancialReportPeriod của BE.
export const REVENUE_MIN_YEAR = 2000

// Tháng/năm hiện tại theo giờ Việt Nam, không theo múi giờ trình duyệt.
export function currentVnPeriod(now = Date.now()) {
  const vn = new Date(now + VN_OFFSET_MS)
  return { year: vn.getUTCFullYear(), month: vn.getUTCMonth() + 1 }
}

// Mọi phép tính kỳ quy về chỉ số tháng tuyệt đối (năm × 12 + tháng - 1) để qua năm không cần xử lý riêng.
const periodMonths: Record<RevenuePeriodType, number> = { MONTH: 1, QUARTER: 3, YEAR: 12 }
const firstMonthIndex = (period: RevenuePeriod) =>
  period.year * 12 + (period.periodType === 'MONTH' ? period.month - 1 : period.periodType === 'QUARTER' ? (period.quarter - 1) * 3 : 0)
const currentMonthIndex = (now: number) => { const current = currentVnPeriod(now); return current.year * 12 + current.month - 1 }
function periodAt(periodType: RevenuePeriodType, monthIndex: number): RevenuePeriod {
  const year = Math.floor(monthIndex / 12)
  if (periodType === 'MONTH') return { periodType, year, month: monthIndex % 12 + 1 }
  if (periodType === 'QUARTER') return { periodType, year, quarter: Math.floor(monthIndex % 12 / 3) + 1 }
  return { periodType, year }
}

export const currentPeriod = (periodType: RevenuePeriodType, now = Date.now()) => periodAt(periodType, currentMonthIndex(now))
export const isFuturePeriod = (period: RevenuePeriod, now = Date.now()) => firstMonthIndex(period) > currentMonthIndex(now)
export const shiftPeriod = (period: RevenuePeriod, delta: number) => periodAt(period.periodType, firstMonthIndex(period) + delta * periodMonths[period.periodType])
// Đổi Tháng/Quý/Năm giữ nguyên ngữ cảnh: lấy tháng cuối đã bắt đầu của kỳ đang xem làm mốc.
export const switchPeriodType = (period: RevenuePeriod, periodType: RevenuePeriodType, now = Date.now()) =>
  periodAt(periodType, Math.min(firstMonthIndex(period) + periodMonths[period.periodType] - 1, currentMonthIndex(now)))
export function periodCoversMonth(period: RevenuePeriod, year: number, month: number) {
  const offset = year * 12 + month - 1 - firstMonthIndex(period)
  return offset >= 0 && offset < periodMonths[period.periodType]
}
// Kỳ mà máy chủ thật sự trả về; nhãn trong báo cáo dùng kỳ này để không lệch với số khi đang chuyển kỳ.
export function reportPeriod(report: Pick<MonthlyFinancialReport, 'year' | 'month' | 'quarter' | 'periodType'>): RevenuePeriod {
  if (report.periodType === 'YEAR') return { periodType: 'YEAR', year: report.year }
  if (report.periodType === 'QUARTER') return { periodType: 'QUARTER', year: report.year, quarter: report.quarter ?? 1 }
  return { periodType: 'MONTH', year: report.year, month: report.month }
}
export const samePeriod = (a: RevenuePeriod, b: RevenuePeriod) => a.periodType === b.periodType && firstMonthIndex(a) === firstMonthIndex(b)

const normalizeService = (value: string | null): RevenueServiceFilter | null => {
  const service = value?.trim().toUpperCase()
  return service === 'MAP' || service === 'COMBO' ? service : null
}

const integerBetween = (value: string | null, min: number, max: number) => {
  const number = Number(value)
  return value && Number.isInteger(number) && number >= min && number <= max ? number : null
}

// Cùng quy tắc suy ra kỳ như BE: có month là tháng, có quarter là quý, chỉ có year là năm; month đi cùng quarter là sai.
function readPeriod(params: URLSearchParams): RevenuePeriod | null {
  const year = integerBetween(params.get('year'), REVENUE_MIN_YEAR, 9998)
  if (!year) return null
  const month = integerBetween(params.get('month'), 1, 12)
  const quarter = integerBetween(params.get('quarter'), 1, 4)
  if (params.has('month')) return month && !params.has('quarter') ? { periodType: 'MONTH', year, month } : null
  if (params.has('quarter')) return quarter ? { periodType: 'QUARTER', year, quarter } : null
  return { periodType: 'YEAR', year }
}

// Bộ lọc đã áp dụng nằm trên URL; giá trị sai/kỳ tương lai rơi về tháng hiện tại để không diễn giải số dư hiện tại thành tương lai.
export function parseRevenueFilters(params: URLSearchParams, now = Date.now()): RevenueFilters {
  const period = readPeriod(params)
  return { ...(period && !isFuturePeriod(period, now) ? period : currentPeriod('MONTH', now)), service: normalizeService(params.get('service')) }
}

const vndFormatter = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
// Không ép số âm về 0: doanh thu thuần / dòng tiền thuần có thể âm.
// `|| 0` bỏ dấu âm của -0 khi hiển thị khoản trừ bằng 0.
export const revenueMoney = (value: number) => vndFormatter.format(value || 0)
const compactNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
export const revenueCount = (value: number) => new Intl.NumberFormat('vi-VN').format(value)

export function vnDateTime(value: string) {
  const time = Date.parse(value)
  return Number.isFinite(time)
    ? new Date(time).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'Chưa có'
}

export const periodLabel = (period: RevenuePeriod) =>
  period.periodType === 'MONTH' ? `Tháng ${period.month}/${period.year}` : period.periodType === 'QUARTER' ? `Quý ${period.quarter}/${period.year}` : `Năm ${period.year}`
// Trong câu; bỏ năm khi trùng năm đang xem để nhãn gọn một dòng.
export const periodInline = (period: RevenuePeriod, currentYear?: number) => {
  const label = periodLabel(period).toLowerCase()
  return period.periodType !== 'YEAR' && period.year === currentYear ? label.replace(`/${currentYear}`, '') : label
}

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

// Lý do cần kiểm tra trước khi chốt số (kỳ đang chạy được báo riêng bằng nhãn "Tạm tính").
export function incompleteReasons(report: MonthlyFinancialReport) {
  const reasons: string[] = []
  if (periodBeforeHistory(report)) reasons.push(`Kỳ này kết thúc trước thời điểm hệ thống bắt đầu lưu lịch sử báo cáo (${vnDateTime(report.historyAvailableFrom)}), nên không có số liệu để lập báo cáo.`)
  else if (periodStartsBeforeHistory(report)) reasons.push(`Hệ thống bắt đầu lưu lịch sử báo cáo từ ${vnDateTime(report.historyAvailableFrom)}, sau ngày đầu kỳ.`)
  if (report.reconciliationOrders > 0) reasons.push(`Có ${revenueCount(report.reconciliationOrders)} đơn cần đối soát.`)
  return reasons
}

export function revenueError(error: unknown, action: 'view' | 'export' = 'view') {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'Bộ lọc báo cáo không hợp lệ. Chọn lại kỳ báo cáo và dịch vụ rồi thử lại.'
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

// So với kỳ trước: dùng % khi cả hai kỳ cùng không âm; lãi/lỗ đổi dấu hoặc kỳ trước bằng 0 thì nêu số tiền chênh lệch vì % gây hiểu sai.
export type PeriodChange = { unit: 'percent' | 'money'; value: number }
export const periodChange = (current: number, previous: number): PeriodChange =>
  previous > 0 && current >= 0 ? { unit: 'percent', value: (current - previous) / previous * 100 } : { unit: 'money', value: current - previous }

export const snapshotExpired = (report: Pick<MonthlyFinancialReport, 'snapshotExpiresAt'>, now = Date.now()) =>
  !!report.snapshotExpiresAt && Date.parse(report.snapshotExpiresAt) <= now

export const reportNetRevenue = (report: Pick<MonthlyFinancialReport, 'netRevenue' | 'netServiceRevenue'>) => report.netRevenue ?? report.netServiceRevenue
export const lineNetRevenue = (line: FinancialReportLine) => line.netRevenue ?? line.publishedServiceValue - line.serviceRefunds
// Hoàn tiền khiếu nại; BE cũ chỉ có serviceRefunds.
export const complaintRefunds = (value: Pick<FinancialReportLine, 'complaintRefunds' | 'completedRefunds' | 'serviceRefunds'>) =>
  value.complaintRefunds ?? value.completedRefunds ?? value.serviceRefunds

type RefundFields = Pick<FinancialReportLine, 'complaintRefunds' | 'completedRefunds' | 'serviceRefunds' | 'cancellationRefunds' | 'serviceFailureRefunds' | 'overpaymentRefunds' | 'unclassifiedRefunds' | 'fundingReversals'>
export type RefundRow = { key: 'complaint' | 'unclassified' | 'cancellation' | 'serviceFailure' | 'overpayment' | 'reversal'; label: string; hint: string; value: number }

// Hoàn tiền trừ vào doanh thu thuần: khiếu nại (luôn hiện) và khoản chưa phân loại.
export function revenueDeductions(value: RefundFields): RefundRow[] {
  const unclassified = value.unclassifiedRefunds ?? 0
  return [
    { key: 'complaint', label: 'Hoàn tiền khiếu nại', hint: 'Khiếu nại kết quả đã duyệt và đã chuyển khoản trong kỳ.', value: complaintRefunds(value) },
    ...(unclassified ? [{ key: 'unclassified' as const, label: 'Hoàn tiền chưa phân loại', hint: 'Chưa xác định được nguồn, cần kiểm tra.', value: unclassified }] : []),
  ]
}
export const totalDeductions = (value: RefundFields) => value.completedRefunds ?? revenueDeductions(value).reduce((sum, row) => sum + row.value, 0)

// Toàn bộ tiền đã ra khỏi tài khoản để hoàn khách; cộng lại bằng cashRefunds. Chỉ giữ nhóm có phát sinh.
export function cashRefundRows(value: RefundFields): RefundRow[] {
  const rows: RefundRow[] = [
    ...revenueDeductions(value).map(row => ({ ...row, hint: 'Đã trừ vào doanh thu thuần' })),
    { key: 'cancellation', label: 'Hoàn tiền hủy đơn', hint: 'Không trừ doanh thu', value: value.cancellationRefunds ?? 0 },
    { key: 'serviceFailure', label: 'Hoàn tiền do lỗi phía AgriDrone', hint: 'Không trừ doanh thu', value: value.serviceFailureRefunds ?? 0 },
    { key: 'overpayment', label: 'Hoàn tiền khách trả thừa', hint: 'Không trừ doanh thu', value: value.overpaymentRefunds ?? 0 },
    { key: 'reversal', label: 'Đảo giao dịch thu tiền', hint: 'Không trừ doanh thu', value: value.fundingReversals ?? 0 },
  ]
  return rows.filter(row => row.value !== 0)
}

// Lọc MAP/COMBO: định phí chung không chia cho từng dịch vụ nên phải đổi tên chỉ tiêu.
export const costLabel = (service: RevenueServiceFilter | null) => service ? 'Chi phí trực tiếp' : 'Tổng chi phí'
export const profitLabel = (service: RevenueServiceFilter | null) => service ? 'Lãi trước định phí' : 'Lợi nhuận ròng'

export type CostRow = { key: string; label: string; detail: string; value: number }
export function costRows(costs: OperatingCostSummary, service: RevenueServiceFilter | null): CostRow[] {
  const mixed = costs.usesMultipleConfigVersions === true
  const byMonth = 'Theo cấu hình từng tháng'
  const rows: CostRow[] = [
    { key: 'commission', label: 'Công quản lý vận hành', value: costs.estimatedManagerCommission,
      detail: mixed ? byMonth : `${compactNumber.format(costs.managerCommissionRate * 100)}% của ${revenueMoney(costs.pureServiceNetRevenue)}, không gồm phí di chuyển` },
    { key: 'travel', label: 'Di chuyển & xăng xe', value: costs.estimatedTravelAndLocalAllowance,
      detail: `Phí di chuyển ${revenueMoney(costs.publishedTravelFees)}, xăng nội khu ${revenueCount(costs.localPublishedOrderCount)} đơn${mixed ? '' : ` × ${revenueMoney(costs.localCarFuelAllowance)}`}` },
    { key: 'reflight', label: 'Dự phòng bay lại', value: costs.estimatedReflightReserve,
      detail: `${revenueCount(costs.publishedFlightCount)} lượt bay${mixed ? '' : ` × ${revenueMoney(costs.reflightReservePerFlight)}`}` },
  ]
  if (service) return rows
  return [{ key: 'fixed', label: 'Định phí', value: costs.monthlyFixedCost,
    detail: costs.periodMonthCount === 0 ? 'Chưa có tháng hoạt động trong kỳ' : mixed ? `${costs.periodMonthCount} tháng, theo cấu hình từng tháng` : `${costs.periodMonthCount} tháng × ${revenueMoney(costs.fixedCostPerMonth)}` }, ...rows]
}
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
  return line.cashReceipts > 0 ? 'Phát sinh trong kỳ' : 'Không phát sinh'
}

// Có giao dịch trong kỳ (công bố, thu, hoàn, giữ phí hủy). BE mới trả sẵn cờ; BE cũ thì suy từ các khoản.
export const lineHasActivity = (line: FinancialReportLine) =>
  line.hasPeriodActivity ?? (line.publishedInPeriod
    || [line.publishedServiceValue, line.cashReceipts, line.cashRefunds, line.cancellationRetention, lineNetRevenue(line)].some(value => value !== 0))
// Còn số dư hoặc cờ cần xử lý tại cuối kỳ: đây là số đếm trên nút "Số dư & Đối soát".
export const lineHasOpenBalance = (line: FinancialReportLine) =>
  line.hasOpenBalanceOrFlags ?? (line.unpriced || line.needsReconciliation
    || [line.depositsHeld, line.outstandingBalance, line.refundPayable, line.refundableExcess, line.pendingPayments].some(value => value !== 0))

export const lineNetCash = (line: Pick<FinancialReportLine, 'cashReceipts' | 'cashRefunds'>) => line.cashReceipts - line.cashRefunds

// Chi phí ước tính theo đơn do BE tính (BE 3e8e433+). Định phí là chi phí chung nên không có ở cấp đơn.
export function lineCosts(line: FinancialReportLine) {
  const commission = line.estimatedManagerCommission ?? 0
  const travel = line.estimatedTravelAndLocalAllowance ?? 0
  const reflight = line.estimatedReflightReserve ?? 0
  return { commission, travel, reflight, total: line.estimatedOperatingCosts ?? commission + travel + reflight }
}
export const lineContribution = (line: FinancialReportLine) =>
  line.estimatedContribution ?? lineNetRevenue(line) + line.cancellationRetention - lineCosts(line).total
export const perOrderCostsAvailable = (report: Pick<MonthlyFinancialReport, 'operatingCosts' | 'lines'>) =>
  report.operatingCosts?.unallocatedCommissionAdjustment !== undefined || report.lines.some(line => line.estimatedOperatingCosts !== undefined)

// Drawer chi tiết: mỗi tab là một chỉ tiêu trên thẻ KPI, lọc đúng những đơn góp vào chỉ tiêu đó.
export type RevenuePanel = 'revenue' | 'cost' | 'profit' | 'cash' | 'balances'
export const revenuePanels: RevenuePanel[] = ['revenue', 'cost', 'profit', 'cash', 'balances']
export const parseRevenuePanel = (value: string | null): RevenuePanel | null => revenuePanels.find(panel => panel === value) ?? null
export const panelMatches: Record<RevenuePanel, (line: FinancialReportLine) => boolean> = {
  revenue: line => line.publishedInPeriod || line.publishedServiceValue !== 0 || totalDeductions(line) !== 0,
  cost: line => line.publishedInPeriod || lineCosts(line).total !== 0,
  profit: line => line.publishedInPeriod || line.cancellationRetention !== 0 || totalDeductions(line) !== 0 || lineCosts(line).total !== 0,
  cash: line => line.cashReceipts !== 0 || line.cashRefunds !== 0,
  balances: () => true,
}

// Phần chi phí chung không chia theo đơn, để tổng các đơn cộng ra đúng số trên thẻ KPI:
// Σ chi phí đơn + điều chỉnh + định phí = tổng chi phí; Σ lãi góp đơn − điều chỉnh − định phí = lợi nhuận.
export function sharedCosts(report: Pick<MonthlyFinancialReport, 'operatingCosts'>) {
  const costs = report.operatingCosts
  return { adjustment: costs?.unallocatedCommissionAdjustment ?? 0, fixed: costs?.monthlyFixedCost ?? 0 }
}

// Cơ cấu doanh thu theo gói × loại khảo sát, tính trên giá trị công bố nên tỷ trọng luôn trong 0–100%.
// Màu theo nhóm chứ không theo thứ hạng: lọc gói chỉ ẩn nhóm, không đổi màu nhóm còn lại.
export type MixGroupKey = 'COMBO_FIRST' | 'MAP_FIRST' | 'COMBO_FOLLOW_UP' | 'MAP_FOLLOW_UP' | 'OTHER'
export type MixGroup = { key: MixGroupKey; label: string; value: number; orders: number; share: number }
const mixGroups = [
  { key: 'COMBO_FIRST', service: 'COMBO', kind: 'FIRST', label: 'Combo · Lần đầu' },
  { key: 'MAP_FIRST', service: 'MAP', kind: 'FIRST', label: 'Bản đồ · Lần đầu' },
  { key: 'COMBO_FOLLOW_UP', service: 'COMBO', kind: 'FOLLOW_UP', label: 'Combo · Định kỳ' },
  { key: 'MAP_FOLLOW_UP', service: 'MAP', kind: 'FOLLOW_UP', label: 'Bản đồ · Định kỳ' },
] as const
export function revenueMix(report: Pick<MonthlyFinancialReport, 'lines' | 'service'>): MixGroup[] {
  const published = report.lines.filter(line => line.publishedInPeriod && line.publishedServiceValue !== 0)
  const pick = (match: (line: FinancialReportLine) => boolean) => {
    const lines = published.filter(match)
    return { value: lines.reduce((sum, line) => sum + line.publishedServiceValue, 0), orders: lines.length }
  }
  const inGroup = (line: FinancialReportLine) => mixGroups.some(group => group.service === line.service && group.kind === line.requestKind)
  const groups = [
    ...mixGroups.filter(group => !report.service || group.service === report.service)
      .map(group => ({ key: group.key, label: group.label, ...pick(line => line.service === group.service && line.requestKind === group.kind) })),
    { key: 'OTHER' as const, label: 'Khác', ...pick(line => !inGroup(line)) },
  ].filter(group => group.key !== 'OTHER' || group.value !== 0)
  const total = groups.reduce((sum, group) => sum + group.value, 0)
  return groups.map(group => ({ ...group, share: total > 0 ? group.value / total * 100 : 0 }))
}

// Các khoản trong báo cáo truy ngược được về từng đơn. Giá trị mang đúng dấu như trên báo cáo (khoản trừ là số âm),
// nên tổng các đơn lọc ra luôn bằng con số người dùng đã bấm. Chi phí có phần chung không chia theo đơn nên không có ở đây.
export const lineMetrics = {
  published: { label: 'Giá trị dịch vụ công bố', value: line => line.publishedServiceValue },
  complaint: { label: 'Hoàn tiền khiếu nại', value: line => -complaintRefunds(line) },
  unclassified: { label: 'Hoàn tiền chưa phân loại', value: line => -(line.unclassifiedRefunds ?? 0) },
  'net-revenue': { label: 'Doanh thu thuần', value: line => lineNetRevenue(line) },
  retention: { label: 'Phí giữ lại do hủy đơn', value: line => line.cancellationRetention },
  receipts: { label: 'Tiền thực thu', value: line => line.cashReceipts },
  cancellation: { label: 'Hoàn tiền hủy đơn', value: line => -(line.cancellationRefunds ?? 0) },
  serviceFailure: { label: 'Hoàn tiền do lỗi phía AgriDrone', value: line => -(line.serviceFailureRefunds ?? 0) },
  overpayment: { label: 'Hoàn tiền khách trả thừa', value: line => -(line.overpaymentRefunds ?? 0) },
  reversal: { label: 'Đảo giao dịch thu tiền', value: line => -(line.fundingReversals ?? 0) },
  'net-cash': { label: 'Dòng tiền thuần', value: line => lineNetCash(line) },
  outstanding: { label: 'Còn phải thu', value: line => line.outstandingBalance },
  deposits: { label: 'Cọc đang giữ', value: line => line.depositsHeld },
  pending: { label: 'Thanh toán đang chờ', value: line => line.pendingPayments },
  payable: { label: 'Phải hoàn khách', value: line => line.refundPayable },
  excess: { label: 'Khách trả thừa', value: line => line.refundableExcess },
} satisfies Record<string, { label: string; value: (line: FinancialReportLine) => number }>
export type LineMetric = keyof typeof lineMetrics
export const parseLineMetric = (value: string | null): LineMetric | null => value && Object.hasOwn(lineMetrics, value) ? value as LineMetric : null
export const linesOfMetric = (lines: FinancialReportLine[], metric: LineMetric) => lines.filter(line => lineMetrics[metric].value(line) !== 0)
// Tab của Drawer chứa khoản đó; link cũ chỉ có ?metric= vẫn mở đúng chỗ.
export const metricPanel = (metric: LineMetric): RevenuePanel =>
  ['published', 'complaint', 'unclassified', 'net-revenue'].includes(metric) ? 'revenue'
    : metric === 'retention' ? 'profit'
      : ['outstanding', 'deposits', 'pending', 'payable', 'excess'].includes(metric) ? 'balances' : 'cash'

// Mã đơn sinh tự động (SO-<hex>) vô nghĩa với người đọc: giữ mã do người đặt, còn lại rút còn 6 ký tự cuối.
export function shortOrderRef(orderNumber: string) {
  const text = orderNumber.trim()
  if (!/[0-9a-f]{16,}/i.test(text)) return text
  return `#${text.replace(/[^0-9a-z]/gi, '').slice(-6).toUpperCase()}`
}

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
