import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const urlFor = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const client = urlFor(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const v3WorkflowUrl = urlFor(compile('../src/features/surveys/v3Workflow.ts'))
const surveyWorkflow = urlFor(compile('../src/features/surveys/workflow.ts').replace("'../../api/client'", JSON.stringify(client)).replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl)))
const api = await import(urlFor(compile('../src/features/reports/revenueApi.ts').replace("'../../api/client'", JSON.stringify(client))))
const workflow = await import(urlFor(compile('../src/features/reports/revenueWorkflow.ts')
  .replace("'../../api/client'", JSON.stringify(client)).replace("'../surveys/workflow'", JSON.stringify(surveyWorkflow))))
const orderPeriod = await import(urlFor(compile('../src/features/surveys/orderPeriodFilter.ts')))
const { ApiError } = await import(client)
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('Dashboard calls the v3 revenue endpoint with Bearer token, omits service for "all" and forwards cancellation', async () => {
  const controller = new AbortController()
  const seen = []
  globalThis.fetch = async (url, options) => {
    seen.push(new URL(url))
    assert.equal(options.headers.Authorization, 'Bearer admin')
    assert.equal(options.signal, controller.signal)
    return Response.json({ year: 2026, month: 11, lines: [], netCash: -5 })
  }
  const report = await api.getRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 11, service: null }, controller.signal)
  assert.equal(report.netCash, -5)
  assert.equal(seen[0].pathname, '/api/v3/system-admin/reports/revenue')
  assert.equal(seen[0].searchParams.get('year'), '2026')
  assert.equal(seen[0].searchParams.get('month'), '11')
  assert.equal(seen[0].searchParams.has('service'), false)
  await api.getRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 3, service: 'COMBO' }, controller.signal)
  assert.equal(seen[1].searchParams.get('service'), 'COMBO')
})

test('Excel export returns the blob with server file name and surfaces text/plain 400 instead of saving it', async () => {
  const snapshotId = 'b338a4e9-e5c5-484f-90a2-550a2d0f4a18'
  globalThis.fetch = async url => {
    const parsed = new URL(url)
    assert.equal(parsed.pathname, '/api/v3/system-admin/reports/revenue/export')
    assert.equal(parsed.searchParams.get('service'), 'MAP')
    assert.equal(parsed.searchParams.get('snapshotId'), snapshotId)
    return new Response(new Uint8Array([80, 75]), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename=revenue-2026-11.xlsx' } })
  }
  const file = await api.exportRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 11, service: 'MAP', snapshotId })
  assert.equal(file.fileName, 'revenue-2026-11.xlsx')
  assert.equal(file.blob.size, 2)

  globalThis.fetch = async () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })
  assert.equal((await api.exportRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 2, service: null })).fileName, 'revenue-2026-02.xlsx')

  globalThis.fetch = async () => new Response('Invalid year/month/service filter.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  await assert.rejects(api.exportRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 11, service: null }), error => error instanceof ApiError && error.status === 400 && error.message === 'Invalid year/month/service filter.')
  globalThis.fetch = async () => new Response('<html>' + 'x'.repeat(400) + '</html>', { status: 502, headers: { 'Content-Type': 'text/plain' } })
  await assert.rejects(api.exportRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 11, service: null }), error => error.message === 'Không thể xử lý yêu cầu.')
  globalThis.fetch = async () => new Response(null, { status: 403 })
  await assert.rejects(api.exportRevenueReport('admin', { periodType: 'MONTH', year: 2026, month: 11, service: null }), error => error.status === 403)
})

test('Default period follows Asia/Ho_Chi_Minh and URL filters reject future, invalid and ALL values', () => {
  const lastUtcHourOfOctober = Date.parse('2026-10-31T17:30:00Z') // 00:30 1/11 giờ Việt Nam
  assert.deepEqual(workflow.currentVnPeriod(lastUtcHourOfOctober), { year: 2026, month: 11 })
  assert.deepEqual(workflow.currentVnPeriod(Date.parse('2026-10-31T16:59:59Z')), { year: 2026, month: 10 })
  const now = Date.parse('2026-11-24T03:00:00Z')
  const parse = query => workflow.parseRevenueFilters(new URLSearchParams(query), now)
  const currentMonth = { periodType: 'MONTH', year: 2026, month: 11, service: null }
  assert.deepEqual(parse(''), currentMonth)
  assert.deepEqual(parse('year=2026&month=10&service= map '), { periodType: 'MONTH', year: 2026, month: 10, service: 'MAP' })
  assert.deepEqual(parse('year=2026&quarter=4'), { periodType: 'QUARTER', year: 2026, quarter: 4, service: null })
  assert.deepEqual(parse('year=2026&periodType=YEAR&service=COMBO'), { periodType: 'YEAR', year: 2026, service: 'COMBO' })
  assert.deepEqual(parse('year=2025'), { periodType: 'YEAR', year: 2025, service: null })
  for (const invalid of ['year=2026&month=12', 'year=2027', 'year=2027&quarter=1', 'year=1999&month=5&service=ALL', 'year=2026&month=13', 'year=2026&month=', 'year=2026&quarter=5', 'year=2026&month=10&quarter=4', 'month=5'])
    assert.deepEqual(parse(invalid), currentMonth, invalid)
})

test('Month, quarter and year use the exact BE query and the BE file name', () => {
  const month = { periodType: 'MONTH', year: 2026, month: 2, service: null }
  const quarter = { periodType: 'QUARTER', year: 2026, quarter: 4, service: 'MAP' }
  const year = { periodType: 'YEAR', year: 2026, service: null }
  assert.deepEqual([month, quarter, year].map(api.revenueQuery), ['year=2026&month=2', 'year=2026&quarter=4&service=MAP', 'year=2026&periodType=YEAR'])
  assert.deepEqual([month, quarter, year].map(api.revenueFileName), ['revenue-2026-02.xlsx', 'revenue-2026-Q4.xlsx', 'revenue-2026.xlsx'])
})

test('Period navigation crosses years, keeps context when the type changes and never enters the future', () => {
  const now = Date.parse('2026-11-24T03:00:00Z')
  const month = (year, value) => ({ periodType: 'MONTH', year, month: value })
  const quarter = (year, value) => ({ periodType: 'QUARTER', year, quarter: value })
  const year = value => ({ periodType: 'YEAR', year: value })
  assert.deepEqual(workflow.shiftPeriod(month(2026, 12), 1), month(2027, 1))
  assert.deepEqual(workflow.shiftPeriod(quarter(2026, 1), -1), quarter(2025, 4))
  assert.deepEqual(workflow.shiftPeriod(year(2026), -1), year(2025))
  assert.deepEqual(workflow.switchPeriodType(month(2026, 5), 'QUARTER', now), quarter(2026, 2))
  assert.deepEqual(workflow.switchPeriodType(quarter(2026, 2), 'MONTH', now), month(2026, 6))
  assert.deepEqual(workflow.switchPeriodType(year(2026), 'MONTH', now), month(2026, 11))
  assert.deepEqual(workflow.switchPeriodType(year(2025), 'QUARTER', now), quarter(2025, 4))
  assert.equal(workflow.isFuturePeriod(quarter(2026, 4), now), false)
  assert.equal(workflow.isFuturePeriod(quarter(2027, 1), now), true)
  assert.deepEqual([9, 10, 12].map(value => workflow.periodCoversMonth(quarter(2026, 4), 2026, value)), [false, true, true])
  assert.equal(workflow.periodCoversMonth(quarter(2026, 4), 2025, 12), false)
  // BE trả month = 0 cho quý và năm; bản BE cũ không có periodType.
  assert.deepEqual(workflow.reportPeriod({ year: 2026, month: 0, periodType: 'QUARTER', quarter: 3 }), quarter(2026, 3))
  assert.deepEqual(workflow.reportPeriod({ year: 2026, month: 0, periodType: 'YEAR', quarter: null }), year(2026))
  assert.deepEqual(workflow.reportPeriod({ year: 2026, month: 8 }), month(2026, 8))
  assert.deepEqual([month(2026, 8), quarter(2026, 3), year(2026)].map(workflow.periodLabel), ['Tháng 8/2026', 'Quý 3/2026', 'Năm 2026'])
  assert.deepEqual([month(2026, 11), quarter(2025, 4), year(2026)].map(period => workflow.periodInline(period, 2026)), ['tháng 11', 'quý 4/2025', 'năm 2026'])
})

test('Money keeps negative values in VND and incomplete reasons explain why the period is provisional', () => {
  assert.match(workflow.revenueMoney(-1500000), /^-1\.500\.000\s?₫$/)
  assert.equal(workflow.vnDateTime('2026-10-31T17:00:00+00:00'), '00:00 01/11/2026')
  const base = { startUtc: '2026-09-30T17:00:00+00:00', endUtc: '2026-10-31T17:00:00+00:00', historyAvailableFrom: '2026-11-21T05:00:00+00:00', reconciliationOrders: 0 }
  const before = workflow.incompleteReasons(base)
  assert.equal(before.length, 1)
  assert.match(before[0], /kết thúc trước thời điểm hệ thống bắt đầu lưu lịch sử/)
  assert.equal(workflow.periodBeforeHistory(base), true)
  const running = workflow.incompleteReasons({ startUtc: '2026-10-31T17:00:00+00:00', endUtc: '2026-11-30T17:00:00+00:00', historyAvailableFrom: base.historyAvailableFrom, reconciliationOrders: 3 })
  assert.equal(running.length, 2)
  assert.match(running[1], /3 đơn cần đối soát/)
  assert.equal(workflow.snapshotExpired({ snapshotExpiresAt: '2026-12-15T10:30:00Z' }, Date.parse('2026-12-15T10:30:00Z')), true)
  assert.equal(workflow.snapshotExpired({ snapshotExpiresAt: '2026-12-15T10:30:00Z' }, Date.parse('2026-12-15T10:29:59Z')), false)
  assert.equal(workflow.snapshotExpired({}), false)
})

test('Revenue errors map HTTP status to actionable Vietnamese messages', () => {
  assert.match(workflow.revenueError(new ApiError(400, 'Invalid year/month/service filter.')), /Bộ lọc báo cáo không hợp lệ/)
  assert.match(workflow.revenueError(new ApiError(401, 'x')), /Phiên đăng nhập đã hết hạn/)
  assert.match(workflow.revenueError(new ApiError(403, 'x'), 'export'), /thiếu thông tin xác thực/)
  assert.match(workflow.revenueError(new ApiError(403, 'x')), /không có quyền xem/)
  assert.match(workflow.revenueError(new ApiError(409, 'x'), 'export'), /Nhấn Tải lại trước khi xuất Excel/)
  assert.match(workflow.revenueError(new ApiError(503, 'Service Unavailable')), /Chưa kết nối được máy chủ/)
  assert.equal(workflow.isUnauthorized(new ApiError(401, 'x')), true)
})

test('Order lines display request kind, apply Excel status precedence and preserve negative net cash', () => {
  assert.equal(workflow.reportRequestKindLabel({ requestKind: 'FIRST' }), 'Khảo sát lần đầu')
  assert.equal(workflow.reportRequestKindLabel({ requestKind: 'FOLLOW_UP' }), 'Khảo sát định kỳ')
  assert.equal(workflow.reportRequestKindLabel({ requestKind: null, isLegacy: true }), 'Hệ cũ (Legacy)')
  assert.equal(workflow.reportRequestKindLabel({}), '—')

  const base = { serviceRefunds: 0, cashReceipts: 100, cashRefunds: 150, cancellationRetention: 50,
    outstandingBalance: 200, unpriced: true, depositsHeld: 100, publishedInPeriod: true, needsReconciliation: true }
  assert.equal(workflow.reportLineStatus(base), 'Cần đối soát')
  const published = { ...base, needsReconciliation: false }
  assert.equal(workflow.reportLineStatus(published), 'Đã công bố KQ')
  const holdingDeposit = { ...published, publishedInPeriod: false }
  assert.equal(workflow.reportLineStatus(holdingDeposit), 'Đang giữ cọc')
  const unpriced = { ...holdingDeposit, depositsHeld: 0 }
  assert.equal(workflow.reportLineStatus(unpriced), 'Chưa chốt giá')
  const outstanding = { ...unpriced, unpriced: false }
  assert.equal(workflow.reportLineStatus(outstanding), 'Chờ thanh toán')
  const refunded = { ...outstanding, outstandingBalance: 0 }
  assert.equal(workflow.reportLineStatus(refunded), 'Phát sinh hoàn tiền')
  const cancelled = { ...refunded, cashRefunds: 0 }
  assert.equal(workflow.reportLineStatus(cancelled), 'Hủy đơn (Giữ phí)')
  assert.equal(workflow.reportLineStatus({ ...cancelled, cancellationRetention: 0 }), 'Phát sinh trong kỳ')
  assert.equal(workflow.reportLineStatus({ ...cancelled, cancellationRetention: 0, cashReceipts: 0 }), 'Không phát sinh')
  assert.equal(workflow.lineNetCash(base), -50)
})

test('Order column hides generated hex ids and deltas never divide by zero', () => {
  assert.equal(workflow.shortOrderRef('SO-01a2185e7a4e7cde884eb01628e40c54'), '#E40C54')
  assert.equal(workflow.shortOrderRef('DH-2026-0012'), 'DH-2026-0012')
  assert.deepEqual(workflow.periodChange(150, 100), { unit: 'percent', value: 50 })
  // Kỳ trước bằng 0 hoặc lãi/lỗ đổi dấu: nêu số tiền, không nêu %.
  assert.deepEqual(workflow.periodChange(10, 0), { unit: 'money', value: 10 })
  assert.deepEqual(workflow.periodChange(-50, 100), { unit: 'money', value: -150 })
  assert.deepEqual(workflow.periodChange(-50, -100), { unit: 'money', value: 50 })
  const scale = workflow.niceScale([60500, -5000, 0])
  assert.ok(scale.min <= -5000 && scale.max >= 60500 && (scale.max - scale.min) / scale.step <= 8)
  assert.equal(workflow.niceScale([0, 0]).empty, true)
  const orderNumber = 'SO-01a2185e7a4e7cde884eb01628e40c54'
  assert.equal(workflow.lineMatchesQuery({ orderNumber, farmName: 'Vườn Sầu Riêng Bà Tư' }, 'sầu riêng'), true)
  assert.equal(workflow.lineMatchesQuery({ orderNumber }, 'e40c54'), true)
  assert.equal(workflow.lineMatchesQuery({ orderNumber, farmName: 'Vườn A' }, 'vườn b'), false)
})

test('Only complaint and unclassified refunds reduce net revenue; every refund reduces cash (BR-FIN-v3.3)', () => {
  const report = { complaintRefunds: 300_000, unclassifiedRefunds: 50_000, completedRefunds: 350_000, serviceRefunds: 350_000,
    cancellationRefunds: 2_200_000, serviceFailureRefunds: 3_556_000, overpaymentRefunds: 20_000, fundingReversals: 10_000, cashRefunds: 6_136_000 }
  const sum = rows => rows.reduce((total, row) => total + row.value, 0)
  assert.deepEqual(workflow.revenueDeductions(report).map(row => [row.key, row.value]), [['complaint', 300_000], ['unclassified', 50_000]])
  assert.equal(sum(workflow.revenueDeductions(report)), report.completedRefunds)
  assert.equal(workflow.totalDeductions(report), report.completedRefunds)
  assert.deepEqual(workflow.cashRefundRows(report).map(row => row.key), ['complaint', 'unclassified', 'cancellation', 'serviceFailure', 'overpayment', 'reversal'])
  assert.equal(sum(workflow.cashRefundRows(report)), report.cashRefunds)
  // Không có khiếu nại: bảng lãi lỗ vẫn giữ dòng khiếu nại, dòng tiền ẩn nhóm bằng 0.
  const none = { complaintRefunds: 0, cancellationRefunds: 0, serviceRefunds: 0 }
  assert.deepEqual(workflow.revenueDeductions(none).map(row => row.key), ['complaint'])
  assert.deepEqual(workflow.cashRefundRows(none), [])
  assert.equal(workflow.totalDeductions({ serviceRefunds: 120_000 }), 120_000)
})

test('Cost rows add up to the BE total, hide fixed cost per service and drop unit rates when configs are mixed', () => {
  const costs = { monthlyFixedCost: 5_980_000, fixedCostPerMonth: 1_940_000, periodMonthCount: 3, managerCommissionRate: 0.1, localCarFuelAllowance: 150_000, reflightReservePerFlight: 30_000,
    publishedFlightCount: 9, localPublishedOrderCount: 4, publishedTravelFees: 1_000_000, pureServiceNetRevenue: 23_400_000, estimatedManagerCommission: 2_340_000,
    estimatedTravelAndLocalAllowance: 1_600_000, estimatedReflightReserve: 270_000, totalOperatingCosts: 10_190_000, usesMultipleConfigVersions: true }
  const mixed = workflow.costRows(costs, null)
  assert.deepEqual(mixed.map(row => row.key), ['fixed', 'commission', 'travel', 'reflight'])
  assert.equal(mixed.reduce((sum, row) => sum + row.value, 0), costs.totalOperatingCosts)
  assert.ok(mixed.every(row => !row.detail.includes('×')), 'một đơn giá không đại diện được cho nhiều bảng giá')
  const single = workflow.costRows({ ...costs, usesMultipleConfigVersions: false }, null)
  assert.match(single[0].detail, /^3 tháng × 1\.940\.000/)
  assert.match(single[1].detail, /^10% của 23\.400\.000/)
  assert.match(workflow.costRows({ ...costs, periodMonthCount: 0 }, null)[0].detail, /Chưa có tháng hoạt động/)
  assert.deepEqual(workflow.costRows({ ...costs, monthlyFixedCost: 0 }, 'MAP').map(row => row.key), ['commission', 'travel', 'reflight'])
  assert.deepEqual([workflow.costLabel('MAP'), workflow.profitLabel('MAP'), workflow.costLabel(null), workflow.profitLabel(null)], ['Chi phí trực tiếp', 'Lãi trước định phí', 'Tổng chi phí', 'Lợi nhuận ròng'])
})

test('Every clickable figure equals the signed sum of the orders it opens', () => {
  const zero = { publishedServiceValue: 0, serviceRefunds: 0, completedRefunds: 0, complaintRefunds: 0, unclassifiedRefunds: 0, cancellationRefunds: 0, serviceFailureRefunds: 0, overpaymentRefunds: 0, fundingReversals: 0,
    netRevenue: 0, cashReceipts: 0, cashRefunds: 0, cancellationRetention: 0, outstandingBalance: 0, depositsHeld: 0, pendingPayments: 0, refundPayable: 0, refundableExcess: 0 }
  const lines = [
    { ...zero, orderId: 'a', publishedServiceValue: 900_000, netRevenue: 900_000, cashReceipts: 900_000, outstandingBalance: 5_000 },
    { ...zero, orderId: 'b', complaintRefunds: 100_000, completedRefunds: 100_000, netRevenue: -100_000, cashRefunds: 100_000 },
    { ...zero, orderId: 'c', complaintRefunds: 23_000, unclassifiedRefunds: 7_000, completedRefunds: 30_000, netRevenue: -30_000, cancellationRefunds: 40_000, fundingReversals: 1_000, cashRefunds: 71_000 },
    { ...zero, orderId: 'd' },
  ]
  const open = metric => {
    const found = workflow.linesOfMetric(lines, metric)
    return [found.map(line => line.orderId).join(''), found.reduce((sum, line) => sum + workflow.lineMetrics[metric].value(line), 0)]
  }
  assert.deepEqual(open('complaint'), ['bc', -123_000])
  assert.deepEqual(open('unclassified'), ['c', -7_000])
  assert.deepEqual(open('net-revenue'), ['abc', 770_000])
  assert.deepEqual(open('cancellation'), ['c', -40_000])
  assert.deepEqual(open('reversal'), ['c', -1_000])
  assert.deepEqual(open('net-cash'), ['abc', 729_000])
  assert.deepEqual(open('outstanding'), ['a', 5_000])
  assert.deepEqual(open('payable'), ['', 0])
  // Mọi dòng hoàn tiền trên báo cáo đều có bộ lọc cùng khóa và cùng tên.
  for (const row of workflow.cashRefundRows({ complaintRefunds: 1, unclassifiedRefunds: 1, cancellationRefunds: 1, serviceFailureRefunds: 1, overpaymentRefunds: 1, fundingReversals: 1 }))
    assert.equal(workflow.lineMetrics[row.key].label, row.label)
  assert.equal(workflow.parseLineMetric('complaint'), 'complaint')
  for (const invalid of [null, '', 'profit', 'toString', '__proto__']) assert.equal(workflow.parseLineMetric(invalid), null)
})

test('Period activity and open balances follow the BE flags, with the same rules as fallback for older BE', () => {
  const idle = { publishedInPeriod: false, needsReconciliation: false, unpriced: false, publishedServiceValue: 0, serviceRefunds: 0, cashReceipts: 0, cashRefunds: 0, cancellationRetention: 0,
    outstandingBalance: 0, depositsHeld: 0, refundPayable: 0, refundableExcess: 0, pendingPayments: 0 }
  assert.equal(workflow.lineHasActivity(idle), false)
  assert.equal(workflow.lineHasOpenBalance(idle), false)
  for (const change of [{ publishedInPeriod: true }, { cashReceipts: 1 }, { cashRefunds: 1 }, { cancellationRetention: 1 }, { netRevenue: -1 }])
    assert.equal(workflow.lineHasActivity({ ...idle, ...change }), true, JSON.stringify(change))
  // Chỉ còn số dư không phải là phát sinh trong kỳ.
  for (const change of [{ needsReconciliation: true }, { unpriced: true }, { outstandingBalance: 1 }, { depositsHeld: 1 }, { refundPayable: 1 }, { refundableExcess: 1 }, { pendingPayments: 1 }]) {
    assert.equal(workflow.lineHasActivity({ ...idle, ...change }), false, JSON.stringify(change))
    assert.equal(workflow.lineHasOpenBalance({ ...idle, ...change }), true, JSON.stringify(change))
  }
  assert.equal(workflow.lineHasActivity({ ...idle, cashReceipts: 5, hasPeriodActivity: false }), false)
  assert.equal(workflow.lineHasOpenBalance({ ...idle, hasOpenBalanceOrFlags: true }), true)
})

// Tháng 12: A công bố tháng 11 nhưng hoàn khiếu nại tháng 12 (công quản lý âm), C và D công bố trong tháng,
// F hủy đơn giữ phí, B chỉ còn giữ cọc. Công quản lý chính thức lệch 1 đồng so với tổng các đơn do làm tròn theo tháng.
const zero = { publishedInPeriod: false, needsReconciliation: false, unpriced: false, publishedServiceValue: 0, serviceRefunds: 0, completedRefunds: 0, cashReceipts: 0, cashRefunds: 0,
  cancellationRetention: 0, outstandingBalance: 0, depositsHeld: 0, refundPayable: 0, refundableExcess: 0, pendingPayments: 0 }
const costLine = (orderId, fields) => ({ ...zero, orderId, orderNumber: orderId, ...fields })
const decemberLines = [
  costLine('A', { service: 'COMBO', requestKind: 'FIRST', completedRefunds: 400_000, complaintRefunds: 400_000, netRevenue: -400_000, cashRefunds: 400_000,
    estimatedManagerCommission: -40_000, estimatedTravelAndLocalAllowance: 0, estimatedReflightReserve: 0, estimatedOperatingCosts: -40_000, estimatedContribution: -360_000, hasPeriodActivity: true }),
  costLine('C', { service: 'COMBO', requestKind: 'FIRST', publishedInPeriod: true, publishedServiceValue: 6_850_000, netRevenue: 6_850_000, cashReceipts: 5_094_000,
    estimatedManagerCommission: 645_000, estimatedTravelAndLocalAllowance: 400_000, estimatedReflightReserve: 60_000, estimatedOperatingCosts: 1_105_000, estimatedContribution: 5_745_000, flightCount: 2 }),
  costLine('D', { service: 'MAP', requestKind: 'FOLLOW_UP', publishedInPeriod: true, publishedServiceValue: 3_400_000, netRevenue: 3_400_000, cashReceipts: 3_400_000,
    estimatedManagerCommission: 340_000, estimatedTravelAndLocalAllowance: 150_000, estimatedReflightReserve: 30_000, estimatedOperatingCosts: 520_000, estimatedContribution: 2_880_000, flightCount: 1, isLocalOrder: true }),
  costLine('F', { service: 'COMBO', requestKind: 'FIRST', cancellationRetention: 1_356_000, cashReceipts: 1_356_000, estimatedManagerCommission: 0, estimatedTravelAndLocalAllowance: 0,
    estimatedReflightReserve: 0, estimatedOperatingCosts: 0, estimatedContribution: 1_356_000 }),
  costLine('B', { service: 'MAP', requestKind: 'FIRST', depositsHeld: 1_080_000, estimatedManagerCommission: 0, estimatedTravelAndLocalAllowance: 0, estimatedReflightReserve: 0,
    estimatedOperatingCosts: 0, estimatedContribution: 0, hasPeriodActivity: false, hasOpenBalanceOrFlags: true }),
]
const decemberCosts = { monthlyFixedCost: 1_940_000, estimatedManagerCommission: 945_001, estimatedTravelAndLocalAllowance: 550_000, estimatedReflightReserve: 90_000,
  totalOperatingCosts: 3_525_001, estimatedNetProfit: 7_680_999, unallocatedCommissionAdjustment: 1, publishedFlightCount: 3 }

test('Cost and profit tabs add up to the KPI to the dong, including cross-month refunds and rounding', () => {
  const report = { lines: decemberLines, operatingCosts: decemberCosts, service: null }
  const shared = workflow.sharedCosts(report)
  assert.deepEqual(shared, { adjustment: 1, fixed: 1_940_000 })
  assert.equal(workflow.perOrderCostsAvailable(report), true)

  const costLines = decemberLines.filter(workflow.panelMatches.cost)
  assert.deepEqual(costLines.map(line => line.orderId), ['A', 'C', 'D'], 'đơn công bố kỳ trước có công quản lý âm vẫn nằm trong tab Chi phí')
  const sum = (lines, value) => lines.reduce((total, line) => total + value(line), 0)
  assert.equal(sum(costLines, line => workflow.lineCosts(line).total) + shared.adjustment + shared.fixed, decemberCosts.totalOperatingCosts)
  assert.equal(sum(costLines, line => workflow.lineCosts(line).commission) + shared.adjustment, decemberCosts.estimatedManagerCommission)
  assert.equal(sum(costLines, line => workflow.lineCosts(line).travel), decemberCosts.estimatedTravelAndLocalAllowance)
  assert.equal(sum(costLines, line => workflow.lineCosts(line).reflight), decemberCosts.estimatedReflightReserve)

  const profitLines = decemberLines.filter(workflow.panelMatches.profit)
  assert.deepEqual(profitLines.map(line => line.orderId), ['A', 'C', 'D', 'F'])
  assert.equal(sum(profitLines, workflow.lineContribution) - shared.adjustment - shared.fixed, decemberCosts.estimatedNetProfit)
  // BE cũ không trả lãi góp: suy từ doanh thu thuần + phí giữ lại − chi phí.
  const { estimatedContribution, ...withoutContribution } = decemberLines[1]
  assert.equal(workflow.lineContribution(withoutContribution), estimatedContribution)
  assert.equal(workflow.perOrderCostsAvailable({ lines: [zero], operatingCosts: { totalOperatingCosts: 1 } }), false)

  // Tab Doanh thu, Dòng tiền: tổng các đơn của tab bằng đúng số trên thẻ.
  const revenueLines = decemberLines.filter(workflow.panelMatches.revenue)
  assert.equal(sum(revenueLines, workflow.lineNetRevenue), 9_850_000)
  assert.deepEqual(decemberLines.filter(workflow.panelMatches.cash).map(line => line.orderId), ['A', 'C', 'D', 'F'])
  assert.equal(decemberLines.filter(workflow.lineHasOpenBalance).length, 1, 'badge Số dư & Đối soát')
})

test('Revenue mix splits published value into service × request kind, always 0–100%, colors stay per group', () => {
  const legacy = costLine('E', { service: 'UNKNOWN', requestKind: null, isLegacy: true, publishedInPeriod: true, publishedServiceValue: 1_000_000, netRevenue: 1_000_000 })
  const mix = workflow.revenueMix({ lines: [...decemberLines, legacy], service: null })
  assert.deepEqual(mix.map(group => [group.key, group.value, group.orders]), [
    ['COMBO_FIRST', 6_850_000, 1], ['MAP_FIRST', 0, 0], ['COMBO_FOLLOW_UP', 0, 0], ['MAP_FOLLOW_UP', 3_400_000, 1], ['OTHER', 1_000_000, 1]])
  assert.ok(Math.abs(mix.reduce((total, group) => total + group.share, 0) - 100) < 1e-9)
  assert.ok(mix.every(group => group.share >= 0 && group.share <= 100), 'đơn A (doanh thu thuần âm) không làm tỷ trọng âm')
  // Lọc gói: chỉ còn 2 nhóm của gói, nhóm "Khác" ẩn khi bằng 0.
  const combo = workflow.revenueMix({ lines: decemberLines.filter(line => line.service === 'COMBO'), service: 'COMBO' })
  assert.deepEqual(combo.map(group => [group.key, group.share]), [['COMBO_FIRST', 100], ['COMBO_FOLLOW_UP', 0]])
  assert.deepEqual(workflow.revenueMix({ lines: [], service: null }).map(group => group.share), [0, 0, 0, 0])
})

test('Drawer tabs come from the URL, and old ?metric= links open the tab that holds the figure', () => {
  assert.equal(workflow.parseRevenuePanel('cost'), 'cost')
  assert.equal(workflow.parseRevenuePanel('orders'), null)
  assert.equal(workflow.parseRevenuePanel(null), null)
  const expected = { published: 'revenue', complaint: 'revenue', unclassified: 'revenue', 'net-revenue': 'revenue', retention: 'profit', receipts: 'cash', cancellation: 'cash',
    serviceFailure: 'cash', overpayment: 'cash', reversal: 'cash', 'net-cash': 'cash', outstanding: 'balances', deposits: 'balances', pending: 'balances', payable: 'balances', excess: 'balances' }
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(workflow.lineMetrics).sort())
  for (const [metric, panel] of Object.entries(expected)) assert.equal(workflow.metricPanel(metric), panel, metric)
})

test('Order list created-period filter keeps valid values only and never sends month with quarter', () => {
  const read = query => orderPeriod.orderCreatedPeriod(new URLSearchParams(query))
  assert.deepEqual(read('year=2026&quarter=4'), { year: '2026', quarter: '4' })
  assert.deepEqual(read('year=2026&month=07'), { year: '2026', month: '7' })
  assert.deepEqual(read('year=2026&month=3&quarter=4'), { year: '2026', month: '3' })
  assert.deepEqual(read('year=2026&month=13'), { year: '2026' })
  assert.deepEqual(read('month=3'), {})
  const set = (query, year, period) => orderPeriod.setOrderPeriod(new URLSearchParams(query), year, period).toString()
  assert.equal(set('status=COMPLETED&year=2026&month=3', '2026', 'Q4'), 'status=COMPLETED&year=2026&quarter=4')
  assert.equal(set('status=COMPLETED&year=2026&month=3', '', ''), 'status=COMPLETED')
  assert.equal(orderPeriod.orderPeriodValue({ year: '2026', month: '3' }), 'M3')
  const years = orderPeriod.orderYearOptions('2020', Date.parse('2026-12-31T17:30:00Z')).map(option => option.value)
  assert.deepEqual(years, ['', '2027', '2026', '2025', '2024', '2023', '2020'])
})
