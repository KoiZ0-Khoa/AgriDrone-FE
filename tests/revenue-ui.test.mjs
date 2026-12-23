import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

const costs = { pricingConfigVersion: 2, pricingConfigSource: 'DATABASE', monthlyFixedCost: 1_940_000, fixedCostPerMonth: 1_940_000, periodMonthCount: 1, managerCommissionRate: 0.1, localCarFuelAllowance: 150_000,
  reflightReservePerFlight: 30_000, publishedFlightCount: 1, localPublishedOrderCount: 1, publishedTravelFees: 0, pureServiceNetRevenue: 4_000_000, estimatedManagerCommission: 400_000,
  estimatedTravelAndLocalAllowance: 150_000, estimatedReflightReserve: 30_000, totalOperatingCosts: 2_520_000, estimatedNetProfit: 1_480_000, estimatedNetProfitMarginPercent: 37, usesMultipleConfigVersions: false }
const line = { orderId: 'order', orderNumber: 'DH-0001', farmName: 'Vườn Long Khánh', service: 'MAP', requestKind: 'FIRST', orderCreatedAt: '2026-08-20T00:00:00Z', publishedServiceValue: 4_300_000, serviceRefunds: 300_000,
  completedRefunds: 300_000, complaintRefunds: 300_000, netRevenue: 4_000_000, cashReceipts: 4_300_000, cashRefunds: 300_000, depositsHeld: 0, refundableExcess: 0, refundPayable: 0, cancellationRetention: 0,
  outstandingBalance: 0, pendingPayments: 0, publishedInPeriod: true, unpriced: false, needsReconciliation: false }
const report = { year: 2026, month: 0, periodType: 'QUARTER', quarter: 3, service: null, formulaVersion: 'BR-FIN-v3.3', startUtc: '2026-06-30T17:00:00Z', endUtc: '2026-09-30T17:00:00Z', generatedAt: '2026-12-15T03:00:00Z',
  historyAvailableFrom: '2026-06-01T00:00:00Z', historicalBalancesComplete: true, lines: [line], reportFingerprint: 'abc', pendingPayments: 0, publishedServiceValue: 4_300_000, serviceRefunds: 300_000, completedRefunds: 300_000,
  complaintRefunds: 300_000, cancellationRefunds: 700_000, netServiceRevenue: 4_000_000, netRevenue: 4_000_000, cashReceipts: 5_000_000, cashRefunds: 1_000_000, netCash: 4_000_000, depositsHeld: 0, refundableExcess: 0,
  refundPayable: 0, cancellationRetention: 0, outstandingBalances: 0, publishedOrders: 1, unpricedOrders: 0, reconciliationOrders: 0, operatingCosts: costs }
const months = Array.from({ length: 12 }, (_, index) => {
  const active = index === 7
  return { year: 2026, month: index + 1, publishedOrders: active ? 1 : 0, publishedServiceValue: active ? 4_300_000 : 0, completedRefunds: active ? 300_000 : 0, netRevenue: active ? 4_000_000 : 0, cashReceipts: active ? 5_000_000 : 0,
    cashRefunds: active ? 1_000_000 : 0, netCash: active ? 4_000_000 : 0, cancellationRetention: 0, monthlyFixedCost: active ? 1_940_000 : 0, estimatedManagerCommission: 0, estimatedTravelAndLocalAllowance: 0,
    estimatedReflightReserve: 0, totalOperatingCosts: active ? 2_520_000 : 0, estimatedNetProfit: active ? 1_480_000 : 0, estimatedNetProfitMarginPercent: null }
})

test('Revenue dashboard renders quarter figures, service wording, empty and error states', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const clients = []
  try {
    const { AuthProvider } = await server.ssrLoadModule('/src/features/auth/AuthContext.tsx')
    const { RevenueDashboardPage } = await server.ssrLoadModule('/src/features/reports/RevenueDashboardPage.tsx')
    const { ApiError } = await server.ssrLoadModule('/src/api/client.ts')
    const session = { role: 'SYSTEM_ADMIN', fullName: 'Admin', email: 'admin@example.test', phone: null, accessToken: 'test-token', expiresAt: '2099-01-01T00:00:00Z', tenant: null }
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => JSON.stringify(session) } })
    const render = (query, data) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity, staleTime: Infinity } } })
      clients.push(client)
      for (const [key, value] of Object.entries(data)) {
        const queryKey = ['revenue-report', session.email, key]
        if (value instanceof Error) client.getQueryCache().build(client, { queryKey }).setState({ status: 'error', error: value, fetchStatus: 'idle' })
        else client.setQueryData(queryKey, value)
      }
      return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [`/system/revenue?${query}`] }, h(AuthProvider, null, h(RevenueDashboardPage)))))
    }
    const year = { ...report, periodType: 'YEAR', quarter: null, monthlyBreakdown: months }

    const quarter = render('year=2026&quarter=3', { 'year=2026&quarter=3': report, 'year=2026&periodType=YEAR': year, 'year=2026&quarter=2': { ...report, quarter: 2, netRevenue: 2_000_000 } })
    assert.match(quarter, /Quý 3\/2026/)
    assert.match(quarter, /Đã kết thúc kỳ/)
    assert.match(quarter, /Lợi nhuận ròng ước tính/)
    assert.match(quarter, /Định phí/)
    assert.match(quarter, /so với quý 2</)
    assert.match(quarter, /aria-label="Tháng 8\/2026: Doanh thu thuần 4\.000\.000/)
    assert.doesNotMatch(quarter, /Tháng 0|NaN|undefined/)
    // Màn hình chính 3 tầng: 4 thẻ KPI mở Drawer, kết quả theo tháng, cơ cấu chi phí + phân bổ doanh thu; không còn bảng cộng trừ và bảng đơn.
    for (const label of ['Doanh thu thuần', 'Tổng chi phí ước tính', 'Lợi nhuận ròng ước tính', 'Dòng tiền thuần']) assert.match(quarter, new RegExp(`aria-label="Xem đơn: ${label}"`))
    assert.match(quarter, /Cơ cấu tổng chi phí/)
    assert.match(quarter, /Công quản lý vận hành/)
    assert.match(quarter, /Phân bổ doanh thu/)
    assert.match(quarter, /Bản đồ · Lần đầu.*100,0%/)
    assert.match(quarter, /Hoàn trừ doanh thu<\/dt><dd><span class="rv-num is-negative">-300\.000/)
    assert.match(quarter, /Giá trị TB\/đơn <strong>4\.300\.000/)
    assert.doesNotMatch(quarter, /Lãi và lỗ|Số dư và nghĩa vụ|DH-0001/)
    assert.match(quarter, /aria-label="Số dư &amp; Đối soát"/)
    const withDeposit = render('year=2026&quarter=3', { 'year=2026&quarter=3': { ...report, lines: [line, { ...line, orderId: 'b', publishedInPeriod: false, depositsHeld: 1, hasOpenBalanceOrFlags: true }] } })
    assert.match(withDeposit, /aria-label="Số dư &amp; Đối soát: 1 đơn còn số dư hoặc cần xử lý"/)

    // Drawer: mỗi tab lọc đúng các đơn tạo nên chỉ tiêu; số trong bảng cộng trừ bấm được để lọc tiếp.
    const { PanelBody } = await server.ssrLoadModule('/src/features/reports/RevenueDrawer.tsx')
    const other = { ...line, orderId: 'other', orderNumber: 'DH-0002', complaintRefunds: 0, completedRefunds: 0, serviceRefunds: 0, netRevenue: 4_300_000, cashRefunds: 0 }
    const panel = (state, data = { ...report, lines: [line, other] }) => renderToStaticMarkup(h(MemoryRouter, null,
      h(PanelBody, { report: data, state: { metric: null, reconcile: false, scope: 'all', ...state }, onChange: () => {} })))
    const revenue = panel({ panel: 'revenue' })
    for (const label of ['Giá trị dịch vụ công bố', 'Hoàn tiền khiếu nại', 'Doanh thu thuần']) assert.match(revenue, new RegExp(`aria-label="Xem đơn: ${label} `))
    assert.match(revenue, /Hoàn trừ doanh thu/)
    assert.match(revenue, /Tổng cộng 2 đơn/)
    const complaint = panel({ panel: 'revenue', metric: 'complaint' })
    assert.match(complaint, /Hoàn tiền khiếu nại: <strong>-300\.000.₫<\/strong> <span>từ 1 đơn/)
    assert.match(complaint, /DH-0001/)
    assert.doesNotMatch(complaint, /DH-0002/)
    assert.match(complaint, /href="\/system\/survey-orders\/quality-refunds\/order"/)
    assert.doesNotMatch(panel({ panel: 'revenue', metric: 'complaint' }, { ...report, lines: [{ ...line, isLegacy: true }] }), /quality-refunds/)
    // Khoản không còn đơn: hiện cả tab, không lọc.
    const stale = panel({ panel: 'balances', metric: 'excess' })
    assert.match(stale, /DH-0002/)
    assert.doesNotMatch(stale, /Bỏ lọc/)
    assert.match(panel({ panel: 'cash' }), /aria-label="Xem đơn: Hoàn tiền hủy đơn /)
    assert.doesNotMatch(panel({ panel: 'cash' }), /aria-label="Xem đơn: (Định phí|Lợi nhuận ròng)/)

    // Tab Chi phí: tổng các đơn + điều chỉnh làm tròn + định phí = thẻ KPI; BE cũ thì báo thiếu dữ liệu.
    const costed = { ...line, estimatedManagerCommission: 399_999, estimatedTravelAndLocalAllowance: 150_000, estimatedReflightReserve: 30_000, estimatedOperatingCosts: 579_999, estimatedContribution: 3_420_001, flightCount: 1, isLocalOrder: true }
    const cost = panel({ panel: 'cost' }, { ...report, lines: [costed], operatingCosts: { ...costs, unallocatedCommissionAdjustment: 1 } })
    assert.match(cost, /Điều chỉnh làm tròn công quản lý/)
    assert.match(cost, /Định phí \(1 tháng\)/)
    assert.match(cost, /Tổng chi phí ước tính<\/td>.*2\.520\.000/)
    assert.match(cost, /Nội khu/)
    assert.match(panel({ panel: 'cost' }), /Máy chủ chưa trả chi phí theo từng đơn/)
    const profit = panel({ panel: 'profit' }, { ...report, lines: [costed], operatingCosts: { ...costs, unallocatedCommissionAdjustment: 1 } })
    assert.match(profit, /Lợi nhuận ròng ước tính<\/td>.*1\.480\.000/)
    assert.match(profit, /Trừ định phí/)
    const balances = panel({ panel: 'balances', reconcile: true }, { ...report, lines: [line, { ...other, needsReconciliation: true }], reconciliationOrders: 1 })
    assert.match(balances, /Cần đối soát: <strong>1 đơn/)
    assert.match(balances, /DH-0002/)
    assert.doesNotMatch(balances, /DH-0001/)

    const map = render('year=2026&quarter=3&service=MAP', { 'year=2026&quarter=3&service=MAP': { ...report, service: 'MAP', operatingCosts: { ...costs, monthlyFixedCost: 0, periodMonthCount: 0 } } })
    assert.match(map, /Lãi trước định phí ước tính/)
    assert.match(map, /Chi phí trực tiếp ước tính/)
    assert.doesNotMatch(map, /Lợi nhuận ròng/)

    const empty = { ...report, lines: [], operatingCosts: { ...costs, totalOperatingCosts: 0 } }
    assert.match(render('year=2026&quarter=3', { 'year=2026&quarter=3': empty }), /Không có số liệu quý 3\/2026/)
    // Không có đơn nhưng có định phí vẫn là kỳ lỗ, không phải kỳ trống.
    assert.doesNotMatch(render('year=2026&quarter=3', { 'year=2026&quarter=3': { ...report, lines: [] } }), /Không có số liệu/)
    assert.match(render('year=2026&quarter=3', { 'year=2026&quarter=3': new ApiError(403, 'x') }), /không có quyền xem báo cáo doanh thu/)
    assert.match(render('year=2026&quarter=3', { 'year=2026&quarter=3': new ApiError(500, 'x') }), /Không thể tải báo cáo doanh thu/)
  } finally {
    clients.forEach(client => client.clear())
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage)
    else delete globalThis.sessionStorage
    await server.close()
  }
})
