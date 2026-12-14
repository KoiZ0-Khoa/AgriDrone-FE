// Hợp đồng GET /api/v3/system-admin/reports/revenue (BE: MonthlyFinancialReport / FinancialReportLine, camelCase).
export type RevenueServiceFilter = 'MAP' | 'COMBO'
export type RevenueLineService = 'MAP' | 'COMBO' | 'UNKNOWN'
export type RevenueRequestKind = 'FIRST' | 'FOLLOW_UP'

export type RevenueFilters = { year: number; month: number; service: RevenueServiceFilter | null }

// completedRefunds = overpayment + cancellation + serviceFailure + complaint + unclassified, đều trừ khỏi doanh thu thuần.
// Từ bảng giá động: cancellationRefunds (khách hủy trước hạn, hoàn T(d)) và serviceFailureRefunds (lỗi AgriDrone, hoàn 100%) có thể khác 0.
interface RefundBreakdown {
  completedRefunds?: number
  overpaymentRefunds?: number
  cancellationRefunds?: number
  serviceFailureRefunds?: number
  complaintRefunds?: number
  unclassifiedRefunds?: number
  fundingReversals?: number
  netRevenue?: number
}

export interface FinancialReportLine extends RefundBreakdown {
  orderId: string
  orderNumber: string
  ownerName?: string
  requestKind?: RevenueRequestKind | null
  // BE 588901a+: thông tin hiển thị của đơn; BE cũ không có nên để optional.
  farmName?: string
  farmCode?: string | null
  orderCreatedAt?: string | null
  // BE caf5003+: gói và đơn giá đã chốt theo lịch sử cuối kỳ. Đơn LEGACY có các trường giá/trụ = null.
  isLegacy?: boolean
  serviceName?: string
  pricePerPole?: number | null
  mappingPricePerPole?: number | null // null với MAP
  plantHealthPricePerPole?: number | null // null với MAP
  mappingPoleCount?: number | null
  plantHealthPoleCount?: number | null // null với MAP
  mappingSubtotal?: number | null // null với MAP
  plantHealthSubtotal?: number | null // null với MAP
  service: RevenueLineService
  publishedServiceValue: number
  serviceRefunds: number
  cashReceipts: number
  cashRefunds: number
  depositsHeld: number
  refundableExcess: number
  refundPayable: number
  cancellationRetention: number
  outstandingBalance: number // số ít ở từng dòng
  pendingPayments: number
  publishedInPeriod: boolean
  unpriced: boolean
  needsReconciliation: boolean
}

export interface MonthlyFinancialReport extends RefundBreakdown {
  year: number
  month: number
  service: RevenueServiceFilter | null
  formulaVersion: string
  startUtc: string
  endUtc: string // cận cuối không bao gồm
  generatedAt: string
  asOfUtc?: string
  snapshotId?: string | null
  historyAvailableFrom: string
  historicalBalancesComplete: boolean
  lines: FinancialReportLine[]
  reportFingerprint: string
  pendingPayments: number
  publishedServiceValue: number
  serviceRefunds: number
  netServiceRevenue: number
  cashReceipts: number
  cashRefunds: number
  netCash: number
  depositsHeld: number
  refundableExcess: number
  refundPayable: number
  cancellationRetention: number
  outstandingBalances: number // số nhiều ở cấp tổng
  publishedOrders: number
  unpricedOrders: number
  reconciliationOrders: number
}

