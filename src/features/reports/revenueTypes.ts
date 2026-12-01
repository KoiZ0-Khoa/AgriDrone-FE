// Hợp đồng GET /api/v3/system-admin/reports/revenue (BE: MonthlyFinancialReport / FinancialReportLine, camelCase).
export type RevenueServiceFilter = 'MAP' | 'COMBO'
export type RevenueLineService = 'MAP' | 'COMBO' | 'UNKNOWN'

export type RevenueFilters = { year: number; month: number; service: RevenueServiceFilter | null }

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

// Thông tin hiển thị của đơn (GET /api/system-admin/survey-orders) để thay mã đơn dạng hex bằng tên nông trại.
export interface RevenueOrderInfo {
  surveyOrderId: string
  orderNumber: string
  farmName: string
  farmCode: string
  status: string
  createdAt: string
}
export type RevenueOrderPage = { items: RevenueOrderInfo[]; totalCount: number }
