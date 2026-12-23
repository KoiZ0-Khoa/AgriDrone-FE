// Hợp đồng GET /api/v3/system-admin/reports/revenue (BE: MonthlyFinancialReport / FinancialReportLine, camelCase).
export type RevenueServiceFilter = 'MAP' | 'COMBO'
export type RevenueLineService = 'MAP' | 'COMBO' | 'UNKNOWN'
export type RevenueRequestKind = 'FIRST' | 'FOLLOW_UP'

export type RevenuePeriodType = 'MONTH' | 'QUARTER' | 'YEAR'
export type RevenuePeriod =
  | { periodType: 'MONTH'; year: number; month: number }
  | { periodType: 'QUARTER'; year: number; quarter: number }
  | { periodType: 'YEAR'; year: number }
export type RevenueFilters = RevenuePeriod & { service: RevenueServiceFilter | null }

// BR-FIN-v3.3: completedRefunds = complaint + unclassified, là phần duy nhất trừ khỏi doanh thu thuần.
// Hoàn do hủy đơn, lỗi dịch vụ và trả thừa chỉ trừ dòng tiền (nằm trong cashRefunds).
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
  travelFee?: number
  distanceKm?: number | null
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
  // BE 09fad7e+: mốc công bố và cờ liên quan tới kỳ (BE đã bỏ đơn đóng hẳn từ kỳ trước).
  publishedAt?: string | null
  hasPeriodActivity?: boolean
  hasOpenBalanceOrFlags?: boolean
  isRelevantToPeriod?: boolean
  // BE 3e8e433+: chi phí ước tính của đơn trong kỳ = tổng từng tháng, mỗi tháng theo bảng giá của tháng đó.
  estimatedManagerCommission?: number // âm khi đơn công bố kỳ trước có hoàn khiếu nại trong kỳ
  estimatedTravelAndLocalAllowance?: number
  estimatedReflightReserve?: number
  estimatedOperatingCosts?: number
  estimatedContribution?: number // netRevenue + cancellationRetention - estimatedOperatingCosts
  flightCount?: number
  isLocalOrder?: boolean
}

// Chi phí ước tính của kỳ = tổng từng tháng. Khi lọc MAP/COMBO, BE không tính định phí và estimatedNetProfit là lãi trước định phí.
export interface OperatingCostSummary {
  pricingConfigVersion: number // bảng giá của tháng cuối đã bắt đầu trong kỳ, chỉ để hiển thị
  pricingConfigSource: string // DATABASE | DEFAULT_CONFIG
  monthlyFixedCost: number // tổng định phí của cả kỳ
  fixedCostPerMonth: number
  periodMonthCount: number // số tháng có tính định phí, 0..12
  managerCommissionRate: number
  localCarFuelAllowance: number
  reflightReservePerFlight: number
  publishedFlightCount: number
  localPublishedOrderCount: number
  publishedTravelFees: number
  pureServiceNetRevenue: number
  estimatedManagerCommission: number
  estimatedTravelAndLocalAllowance: number
  estimatedReflightReserve: number
  totalOperatingCosts: number
  estimatedNetProfit: number
  estimatedNetProfitMarginPercent: number | null
  usesMultipleConfigVersions?: boolean
  // Công Manager chính thức − Σ công Manager từng đơn (làm tròn và sàn 0 theo tháng).
  unallocatedCommissionAdjustment?: number
}

export interface MonthlyBreakdownItem {
  year: number
  month: number
  publishedOrders: number
  publishedServiceValue: number
  completedRefunds: number
  netRevenue: number
  cashReceipts: number
  cashRefunds: number
  netCash: number
  cancellationRetention: number
  monthlyFixedCost: number
  estimatedManagerCommission: number
  estimatedTravelAndLocalAllowance: number
  estimatedReflightReserve: number
  totalOperatingCosts: number
  estimatedNetProfit: number
  estimatedNetProfitMarginPercent: number | null
}

export interface MonthlyFinancialReport extends RefundBreakdown {
  year: number
  month: number // 0 khi xem theo quý hoặc năm
  periodType?: RevenuePeriodType
  quarter?: number | null
  operatingCosts?: OperatingCostSummary | null
  monthlyBreakdown?: MonthlyBreakdownItem[] | null
  service: RevenueServiceFilter | null
  formulaVersion: string
  startUtc: string
  endUtc: string // cận cuối không bao gồm
  generatedAt: string
  asOfUtc?: string
  snapshotId?: string | null
  snapshotExpiresAt?: string | null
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
