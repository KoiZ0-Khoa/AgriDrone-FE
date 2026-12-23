import { CloseOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Badge, Button, Drawer, Grid, Input, Segmented, Table, Tag, Tooltip, Typography } from 'antd'
import type { TableColumnsType as ColumnsType } from 'antd'
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { readableCode } from '../../components/RecordReference'
import { orderPricingLines, orderPricingText } from '../surveys/orderPricing'
import { Money, Statement } from './reportParts'
import type { StatementRow } from './reportParts'
import type { FinancialReportLine, MonthlyFinancialReport } from './revenueTypes'
import {
  cashRefundRows, complaintRefunds, costLabel, costRows, lineContribution, lineCosts, lineHasActivity, lineHasOpenBalance, lineMatchesQuery, lineMetrics, lineNetCash, lineNetRevenue,
  linesOfMetric, panelMatches, perOrderCostsAvailable, periodLabel, profitLabel, reportLineStatus, reportNetRevenue, reportPeriod, reportRequestKindLabel, revenueCount,
  revenueDeductions, revenueMoney, sharedCosts, shortOrderRef, totalDeductions, vnDate, vnDateTime,
} from './revenueWorkflow'
import type { LineMetric, RevenuePanel } from './revenueWorkflow'

// Toàn bộ trạng thái Drawer nằm trên URL: mở hồ sơ khiếu nại rồi bấm Quay lại vẫn về đúng tab và bộ lọc.
export type DrawerState = { panel: RevenuePanel; metric: LineMetric | null; reconcile: boolean; scope: 'all' | 'period' }

const serviceShort: Record<string, string> = { MAP: 'Bản đồ', COMBO: 'Combo', UNKNOWN: 'Chưa phân loại' }
const kindShort = (line: FinancialReportLine) => line.requestKind === 'FIRST' ? 'Lần đầu' : line.requestKind === 'FOLLOW_UP' ? 'Định kỳ' : reportRequestKindLabel(line)

type Props = { report: MonthlyFinancialReport; state: DrawerState | null; onChange: (next: DrawerState) => void; onClose: () => void }

export function RevenueDrawer({ report, state, onChange, onClose }: Props) {
  const screens = Grid.useBreakpoint()
  // Giữ nội dung tab cuối trong lúc Drawer trượt ra để không nháy trống.
  const last = useRef(state)
  if (state) last.current = state
  const current = state ?? last.current
  const { service } = report
  const costs = report.operatingCosts
  const openCount = report.lines.filter(lineHasOpenBalance).length

  const headline: Record<RevenuePanel, { title: string; value: number | null }> = {
    revenue: { title: 'Doanh thu thuần', value: reportNetRevenue(report) },
    cost: { title: `${costLabel(service)} ước tính`, value: costs?.totalOperatingCosts ?? null },
    profit: { title: `${profitLabel(service)} ước tính`, value: costs?.estimatedNetProfit ?? null },
    cash: { title: 'Dòng tiền thuần', value: report.netCash },
    balances: { title: 'Số dư & Đối soát', value: null },
  }
  const tabs = [
    { value: 'revenue', label: 'Doanh thu' },
    { value: 'cost', label: 'Chi phí' },
    { value: 'profit', label: service ? 'Lãi trước ĐP' : 'Lợi nhuận' },
    { value: 'cash', label: 'Dòng tiền' },
    { value: 'balances', label: <span className="rv-view">Số dư & Đối soát{openCount ? <b>{revenueCount(openCount)}</b> : null}</span> },
  ]
  const head = current ? headline[current.panel] : null

  return <Drawer open={!!state} onClose={onClose} placement="right" size={screens.md ? 760 : '100%'} rootClassName="rv-drawer" destroyOnHidden
    title={head ? <div className="rv-drawer-title">
      <span>{periodLabel(reportPeriod(report))}{service ? ` · ${serviceShort[service]}` : ''}</span>
      <h2>{head.title}{head.value == null ? null : <>: <Money value={head.value} /></>}</h2>
      {current?.panel === 'balances' ? <small>Tính đến {vnDateTime(report.asOfUtc ?? report.generatedAt)}</small> : null}
    </div> : null}>
    {current ? <>
      <div className="rv-scroll-x rv-drawer-tabs">
        <Segmented<RevenuePanel> aria-label="Chỉ tiêu" value={current.panel} options={tabs as { value: RevenuePanel; label: ReactNode }[]}
          onChange={panel => onChange({ panel, metric: null, reconcile: false, scope: 'all' })} />
      </div>
      <PanelBody key={current.panel} report={report} state={current} onChange={onChange} />
    </> : null}
  </Drawer>
}

type MoneyColumn = { key: string; title: string; value: (line: FinancialReportLine) => number; emphasis?: boolean; extra?: (line: FinancialReportLine) => ReactNode }
// Dòng cộng thêm dưới các đơn: phần chi phí chung và dòng tổng khớp thẻ KPI. Giá trị null là ô trống.
type FooterRow = { key: string; label: ReactNode; values: Record<string, number | null>; kind?: 'total' }

// Nội dung một tab (export để kiểm thử, vì Drawer chỉ hiện trong portal phía trình duyệt).
export function PanelBody({ report, state: requested, onChange }: { report: MonthlyFinancialReport; state: DrawerState; onChange: (next: DrawerState) => void }) {
  const [search, setSearch] = useState('')
  // Link cũ trỏ tới khoản không còn đơn nào thì hiện cả tab, không lọc.
  const state = requested.metric && !linesOfMetric(report.lines, requested.metric).length ? { ...requested, metric: null } : requested
  const { panel, metric } = state
  const { service } = report
  const costs = report.operatingCosts
  const hasLineCosts = perOrderCostsAvailable(report)
  const shared = sharedCosts(report)
  const toggleMetric = (next: LineMetric) => onChange({ ...state, metric: next === metric ? null : next, reconcile: false })

  // Danh sách của tab: điều kiện của chỉ tiêu, rồi khoản đang lọc (nếu có).
  let lines = report.lines.filter(panelMatches[panel])
  if (panel === 'balances') {
    if (state.scope === 'period') lines = lines.filter(lineHasActivity)
    if (state.reconcile) lines = lines.filter(line => line.needsReconciliation)
  }
  if (metric) lines = linesOfMetric(lines, metric)
  const filtered = !!metric || state.reconcile || state.scope === 'period'

  let summary: ReactNode = null
  let columns: MoneyColumn[] = []
  let footers: FooterRow[] = []
  let notice: ReactNode = null

  if (panel === 'revenue') {
    summary = <Statement label="Doanh thu thuần" active={metric} onSelect={toggleMetric} rows={[
      { key: 'published', label: 'Giá trị dịch vụ công bố', value: report.publishedServiceValue, metric: 'published' },
      ...revenueDeductions(report).map(row => ({ key: row.key, metric: row.key, label: row.label, value: -row.value })),
      { key: 'net', label: 'Doanh thu thuần', value: reportNetRevenue(report), kind: 'total', metric: 'net-revenue' },
    ]} />
    columns = [
      { key: 'published', title: 'Giá trị công bố', value: line => line.publishedServiceValue },
      { key: 'deductions', title: 'Hoàn trừ doanh thu', value: line => -totalDeductions(line), extra: line => complaintRefunds(line) ? <CaseLink line={line} kind="complaint" /> : null },
      { key: 'net', title: 'Doanh thu thuần', value: lineNetRevenue, emphasis: true },
    ]
  } else if (panel === 'cost') {
    summary = costs ? <Statement label={costLabel(service)} rows={[
      ...costRows(costs, service).map(row => ({ key: row.key, label: row.label, detail: row.detail, value: row.value })),
      { key: 'total', label: `${costLabel(service)} ước tính`, value: costs.totalOperatingCosts, kind: 'total' },
    ]} /> : null
    if (!costs) notice = <Alert type="info" showIcon title="Máy chủ chưa trả số liệu chi phí cho kỳ này." />
    else if (!hasLineCosts) notice = <Alert type="info" showIcon title="Máy chủ chưa trả chi phí theo từng đơn" description="Cập nhật backend để xem công quản lý, di chuyển và dự phòng của từng đơn." />
    columns = [
      { key: 'commission', title: 'Công quản lý', value: line => lineCosts(line).commission },
      { key: 'travel', title: 'Di chuyển & xăng', value: line => lineCosts(line).travel, extra: line => line.isLocalOrder ? <span className="rv-cell-note">Nội khu</span> : null },
      { key: 'reflight', title: 'Dự phòng bay lại', value: line => lineCosts(line).reflight, extra: line => line.flightCount ? <span className="rv-cell-note">{line.flightCount} lượt</span> : null },
      { key: 'total', title: 'Tổng chi phí', value: line => lineCosts(line).total, emphasis: true },
    ]
    if (costs) footers = [
      ...(shared.adjustment ? [{ key: 'adjustment', label: <FooterLabel text="Điều chỉnh làm tròn công quản lý" hint="Công quản lý được làm tròn và không âm theo từng tháng, nên tổng các đơn có thể lệch vài đồng so với số chính thức." />,
        values: { commission: shared.adjustment, travel: null, reflight: null, total: shared.adjustment } }] : []),
      ...(shared.fixed ? [{ key: 'fixed', label: <FooterLabel text={`Định phí (${revenueCount(costs.periodMonthCount)} tháng)`} hint="Chi phí chung của doanh nghiệp, không chia theo đơn." />,
        values: { commission: null, travel: null, reflight: null, total: shared.fixed } }] : []),
      { key: 'kpi', kind: 'total', label: `${costLabel(service)} ước tính`, values: {
        commission: costs.estimatedManagerCommission, travel: costs.estimatedTravelAndLocalAllowance, reflight: costs.estimatedReflightReserve, total: costs.totalOperatingCosts } },
    ]
  } else if (panel === 'profit') {
    summary = costs ? <Statement label={profitLabel(service)} active={metric} onSelect={toggleMetric} rows={[
      { key: 'net', label: 'Doanh thu thuần', value: reportNetRevenue(report), metric: 'net-revenue' },
      { key: 'retention', label: 'Phí giữ lại do hủy đơn', value: report.cancellationRetention, metric: 'retention' },
      { key: 'cost', label: `${costLabel(service)} ước tính`, value: -costs.totalOperatingCosts },
      { key: 'profit', label: `${profitLabel(service)} ước tính`, value: costs.estimatedNetProfit, kind: 'result' },
    ]} /> : null
    if (!costs) notice = <Alert type="info" showIcon title="Máy chủ chưa trả số liệu chi phí cho kỳ này." />
    else if (!hasLineCosts) notice = <Alert type="info" showIcon title="Máy chủ chưa trả chi phí theo từng đơn" description="Cột chi phí và lãi góp của từng đơn sẽ hiện khi backend được cập nhật." />
    columns = [
      { key: 'net', title: 'Doanh thu thuần', value: lineNetRevenue },
      { key: 'retention', title: 'Phí giữ lại', value: line => line.cancellationRetention },
      { key: 'cost', title: 'Chi phí trực tiếp', value: line => -lineCosts(line).total },
      { key: 'contribution', title: 'Lãi góp', value: lineContribution, emphasis: true },
    ]
    if (costs) footers = [
      ...(shared.adjustment ? [{ key: 'adjustment', label: <FooterLabel text="Điều chỉnh làm tròn công quản lý" hint="Phần công quản lý tính theo tháng chưa chia vào từng đơn." />,
        values: { net: null, retention: null, cost: -shared.adjustment, contribution: -shared.adjustment } }] : []),
      ...(shared.fixed ? [{ key: 'fixed', label: <FooterLabel text={`Trừ định phí (${revenueCount(costs.periodMonthCount)} tháng)`} hint="Chi phí chung của doanh nghiệp, không chia theo đơn." />,
        values: { net: null, retention: null, cost: -shared.fixed, contribution: -shared.fixed } }] : []),
      { key: 'kpi', kind: 'total', label: `${profitLabel(service)} ước tính`, values: {
        net: reportNetRevenue(report), retention: report.cancellationRetention, cost: -costs.totalOperatingCosts, contribution: costs.estimatedNetProfit } },
    ]
  } else if (panel === 'cash') {
    summary = <Statement label="Dòng tiền thuần" active={metric} onSelect={toggleMetric} rows={[
      { key: 'receipts', label: 'Tiền thực thu', detail: 'Cọc và thanh toán khách đã chuyển', value: report.cashReceipts, metric: 'receipts' },
      ...cashRefundRows(report).map(row => ({ key: row.key, metric: row.key, label: row.label, detail: row.hint, value: -row.value })),
      ...(report.cashRefunds === 0 ? [{ key: 'no-refund', label: 'Tiền đã hoàn', value: 0 }] : []),
      { key: 'net', label: 'Dòng tiền thuần', value: report.netCash, kind: 'total', metric: 'net-cash' },
    ]} />
    columns = [
      { key: 'receipts', title: 'Tiền thực thu', value: line => line.cashReceipts },
      { key: 'refunds', title: 'Tiền đã hoàn', value: line => -line.cashRefunds, extra: line => <RefundKinds line={line} /> },
      { key: 'net', title: 'Dòng tiền thuần', value: lineNetCash, emphasis: true },
    ]
  } else {
    summary = <BalanceTiles report={report} state={state} onChange={onChange} />
    columns = [
      { key: 'deposits', title: 'Cọc đang giữ', value: line => line.depositsHeld },
      { key: 'outstanding', title: 'Còn phải thu', value: line => line.outstandingBalance },
      { key: 'payable', title: 'Phải hoàn khách', value: line => line.refundPayable },
    ]
  }

  const visible = lines.filter(line => lineMatchesQuery(line, search))
  const scopeCount = (scope: DrawerState['scope']) => report.lines.filter(line => scope === 'all' || lineHasActivity(line)).length
  return <div className="rv-panel">
    {summary ? panel === 'balances' ? summary : <div className="rv-panel-summary">{summary}</div> : null}
    {notice}
    <div className="rv-lines-toolbar">
      {metric || state.reconcile
        ? <div className="rv-metric-bar" role="status">
          <p>{state.reconcile ? 'Cần đối soát' : lineMetrics[metric!].label}: {state.reconcile ? <strong>{revenueCount(lines.length)} đơn</strong>
            : <><strong>{revenueMoney(lines.reduce((sum, line) => sum + lineMetrics[metric!].value(line), 0))}</strong> <span>từ {revenueCount(lines.length)} đơn</span></>}</p>
          <Button icon={<CloseOutlined />} onClick={() => onChange({ ...state, metric: null, reconcile: false })}>Bỏ lọc</Button>
        </div>
        : panel === 'balances'
          ? <Segmented<DrawerState['scope']> aria-label="Phạm vi" value={state.scope} onChange={scope => onChange({ ...state, scope })} options={[
            { value: 'all', label: <span className="rv-view">Tất cả<b>{revenueCount(scopeCount('all'))}</b></span> },
            { value: 'period', label: <span className="rv-view">Phát sinh kỳ này<b>{revenueCount(scopeCount('period'))}</b></span> },
          ]} />
          : <span className="rv-panel-count">{revenueCount(lines.length)} đơn</span>}
      <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm nông trại hoặc mã đơn" aria-label="Tìm nông trại hoặc mã đơn"
        value={search} onChange={event => setSearch(event.target.value)} className="rv-search" />
    </div>
    <OrdersTable lines={visible} columns={panel === 'cost' && !hasLineCosts ? [] : columns.filter(column => hasLineCosts || !['cost', 'contribution'].includes(column.key))}
      footers={filtered || search.trim() || !hasLineCosts ? [] : footers}
      status={panel === 'balances'} complete={!filtered && !search.trim()} />
  </div>
}

function OrdersTable({ lines, columns, footers, status, complete }: { lines: FinancialReportLine[]; columns: MoneyColumn[]; footers: FooterRow[]; status: boolean; complete: boolean }) {
  const emphasis = columns.find(column => column.emphasis) ?? columns[0]
  const sorted = [...lines].sort((a, b) => (emphasis ? Math.abs(emphasis.value(b)) - Math.abs(emphasis.value(a)) : 0) || (b.orderCreatedAt ?? '').localeCompare(a.orderCreatedAt ?? ''))
  const tableColumns: ColumnsType<FinancialReportLine> = [
    { title: 'Đơn hàng', key: 'order', width: 190, sorter: (a, b) => a.orderNumber.localeCompare(b.orderNumber, 'vi'), render: (_, line) => <OrderCell line={line} /> },
    ...(status ? [{ title: 'Trạng thái', key: 'status', width: 130, render: (_: unknown, line: FinancialReportLine) =>
      <Tag className="rv-line-status" color={line.needsReconciliation ? 'orange' : line.publishedInPeriod ? 'green' : undefined}>{reportLineStatus(line)}</Tag> }] : []),
    ...columns.map(column => ({
      title: column.title, key: column.key, align: 'right' as const, width: 112, className: column.emphasis ? 'rv-money-emphasis' : undefined,
      sorter: (a: FinancialReportLine, b: FinancialReportLine) => column.value(a) - column.value(b),
      render: (_: unknown, line: FinancialReportLine) => <div className="rv-metric-cell"><Money value={column.value(line)} muteZero />{column.extra?.(line)}</div>,
    })),
  ]
  const lead = status ? 3 : 2 // cột mở rộng + mã đơn (+ trạng thái)
  const sumRow = (key: string, label: ReactNode, values: Record<string, number | null>, className?: string) =>
    <Table.Summary.Row key={key} className={className}>
      <Table.Summary.Cell index={0} colSpan={lead}>{label}</Table.Summary.Cell>
      {columns.map((column, index) => <Table.Summary.Cell key={column.key} index={index + lead} align="right">
        {values[column.key] == null ? null : <Money value={values[column.key]!} />}
      </Table.Summary.Cell>)}
    </Table.Summary.Row>
  const totals = Object.fromEntries(columns.map(column => [column.key, lines.reduce((sum, line) => sum + column.value(line), 0)]))
  const countLabel = `${complete && !footers.length ? 'Tổng cộng' : 'Cộng'} ${revenueCount(lines.length)} đơn${complete ? '' : ' đang lọc'}`

  return <div className="rv-lines">
    <Table<FinancialReportLine> rowKey="orderId" dataSource={sorted} columns={tableColumns} size="middle" scroll={{ x: 40 + 190 + (status ? 130 : 0) + columns.length * 112 }}
      rowClassName={line => line.needsReconciliation ? 'rv-row-reconcile' : ''}
      expandable={{ expandedRowRender: line => <LineDetail line={line} />, expandRowByClick: true, columnWidth: 40 }}
      pagination={{ defaultPageSize: 20, showSizeChanger: true, pageSizeOptions: [20, 50, 100], hideOnSinglePage: true, showTotal: total => `${revenueCount(total)} đơn` }}
      locale={{ emptyText: 'Không có đơn phù hợp.' }}
      summary={() => lines.length && columns.length ? <Table.Summary>
        {sumRow('sum', countLabel, totals, 'rv-sum-row')}
        {footers.map(row => sumRow(row.key, row.label, row.values, row.kind === 'total' ? 'rv-sum-row is-total' : 'rv-sum-row is-shared'))}
      </Table.Summary> : null} />
  </div>
}

const FooterLabel = ({ text, hint }: { text: string; hint: string }) =>
  <Tooltip title={hint} trigger={['hover', 'focus']}><span className="rv-footer-label" tabIndex={0}>{text}</span></Tooltip>

// Hồ sơ xử lý của khoản hoàn; đơn LEGACY không có trang hồ sơ.
const caseLinks = {
  complaint: { path: (orderId: string) => `/system/survey-orders/quality-refunds/${orderId}`, label: 'Hồ sơ khiếu nại' },
  cancellation: { path: (orderId: string) => `/system/survey-orders/${orderId}`, label: 'Hồ sơ hủy đơn' },
}
function CaseLink({ line, kind, children }: { line: FinancialReportLine; kind: keyof typeof caseLinks; children?: ReactNode }) {
  const target = caseLinks[kind]
  if (line.isLegacy) return children ? <>{children}</> : null
  return <Link to={target.path(encodeURIComponent(line.orderId))} title={target.label} onClick={event => event.stopPropagation()}>{children ?? target.label}</Link>
}

// Tiền đã hoàn của đơn gồm những loại nào; khiếu nại và hủy đơn dẫn sang hồ sơ.
const refundShort: Record<string, string> = { complaint: 'Khiếu nại', unclassified: 'Chưa phân loại', cancellation: 'Hủy đơn', serviceFailure: 'Lỗi AgriDrone', overpayment: 'Trả thừa', reversal: 'Đảo giao dịch' }
function RefundKinds({ line }: { line: FinancialReportLine }) {
  const rows = cashRefundRows(line)
  if (!rows.length) return null
  return <span className="rv-cell-note">{rows.map((row, index) => <span key={row.key}>{index ? ', ' : ''}
    {row.key === 'complaint' || row.key === 'cancellation' ? <CaseLink line={line} kind={row.key}>{refundShort[row.key]}</CaseLink> : refundShort[row.key]}
  </span>)}</span>
}

function BalanceTiles({ report, state, onChange }: { report: MonthlyFinancialReport; state: DrawerState; onChange: (next: DrawerState) => void }) {
  const tiles: { key: string; label: string; value?: number; count: number; metric?: LineMetric }[] = [
    { key: 'deposits', label: 'Cọc đang giữ', value: report.depositsHeld, count: linesOfMetric(report.lines, 'deposits').length, metric: 'deposits' },
    { key: 'outstanding', label: 'Còn phải thu', value: report.outstandingBalances, count: linesOfMetric(report.lines, 'outstanding').length, metric: 'outstanding' },
    { key: 'payable', label: 'Phải hoàn khách', value: report.refundPayable, count: linesOfMetric(report.lines, 'payable').length, metric: 'payable' },
    { key: 'reconcile', label: 'Cần đối soát', count: report.lines.filter(line => line.needsReconciliation).length },
    ...(report.pendingPayments ? [{ key: 'pending', label: 'Thanh toán đang chờ', value: report.pendingPayments, count: linesOfMetric(report.lines, 'pending').length, metric: 'pending' as const }] : []),
    ...(report.refundableExcess ? [{ key: 'excess', label: 'Khách trả thừa', value: report.refundableExcess, count: linesOfMetric(report.lines, 'excess').length, metric: 'excess' as const }] : []),
  ]
  return <div className="rv-tiles" role="group" aria-label="Lọc theo số dư">
    {tiles.map(tile => {
      const selected = tile.metric ? state.metric === tile.metric : state.reconcile
      const warn = tile.key === 'reconcile' && tile.count > 0
      return <button key={tile.key} type="button" className={'rv-tile' + (selected ? ' is-active' : '') + (warn ? ' is-warn' : '')} aria-pressed={selected} disabled={!tile.count}
        onClick={() => onChange(tile.metric ? { ...state, metric: selected ? null : tile.metric, reconcile: false } : { ...state, metric: null, reconcile: !selected })}>
        <span>{tile.label}</span>
        <strong>{tile.value == null ? `${revenueCount(tile.count)} đơn` : <Money value={tile.value} />}</strong>
        <small>{tile.value == null ? (selected ? 'Đang lọc' : tile.count ? 'Bấm để xem' : 'Không có đơn') : `${revenueCount(tile.count)} đơn`}</small>
      </button>
    })}
  </div>
}

// Chỉ đơn V3 có trang quản lý đơn; đơn LEGACY không có link.
function OrderCell({ line }: { line: FinancialReportLine }) {
  const ref = shortOrderRef(line.orderNumber)
  const customer = [line.ownerName?.trim(), line.farmName?.trim() || readableCode(line.farmCode)].filter(Boolean).join(' · ')
  const date = line.publishedAt ? `Công bố ${vnDate(line.publishedAt)}` : line.orderCreatedAt ? `Tạo ${vnDate(line.orderCreatedAt)}` : null
  return <div className="rv-order">
    <strong>
      <Tooltip title={`Mã đơn đầy đủ: ${line.orderNumber}`}>
        <Typography.Text className="rv-ref" copyable={{ text: line.orderNumber, tooltips: ['Sao chép mã đơn', 'Đã sao chép'] }} onClick={event => event.stopPropagation()}>
          {line.isLegacy ? ref : <Link to={`/system/survey-orders?orderId=${encodeURIComponent(line.orderId)}`} title="Mở đơn trong Quản lý đơn khảo sát">{ref}</Link>}
        </Typography.Text>
      </Tooltip>
    </strong>
    <span title={customer}>{customer || '—'}</span>
    <span>{[`${serviceShort[line.service] ?? line.service} · ${kindShort(line)}`, date].filter(Boolean).join(' · ')}</span>
  </div>
}

const nonZero = (rows: StatementRow[]) => rows.filter(row => row.value !== 0)

function LineDetail({ line }: { line: FinancialReportLine }) {
  const pricing = orderPricingLines({ ...line, serviceCode: line.service })
  const travelDetail = line.distanceKm == null ? undefined : `${line.distanceKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`
  const costs = lineCosts(line)
  return <div className="rv-detail">
    <div><h3>Gói & đơn giá</h3>
      {line.serviceName ? <p>{line.serviceName}</p> : null}
      {pricing.length ? <Statement label="Gói và đơn giá" rows={[
        ...pricing.map(item => ({ key: item.label, label: item.label, detail: orderPricingText(item), value: item.subtotal ?? 0 })),
        ...(line.travelFee == null ? [] : [{ key: 'travel', label: 'Phí di chuyển', detail: travelDetail, value: line.travelFee }]),
      ]} /> : <p className="rv-muted">{line.isLegacy ? 'Đơn cũ, không có đơn giá V3.' : 'Chưa có đơn giá chốt.'}</p>}
    </div>
    <div><h3>Doanh thu & lãi góp trong kỳ</h3><Statement label="Doanh thu trong kỳ" rows={[
      { key: 'published', label: 'Giá trị dịch vụ công bố', value: line.publishedServiceValue },
      ...nonZero(revenueDeductions(line).map(row => ({ key: row.key, label: row.label, value: -row.value }))),
      { key: 'net', label: 'Doanh thu thuần', value: lineNetRevenue(line), kind: 'total' as const },
      ...nonZero([
        { key: 'retention', label: 'Phí giữ lại do hủy đơn', value: line.cancellationRetention },
        { key: 'commission', label: 'Công quản lý', value: -costs.commission },
        { key: 'travel', label: 'Di chuyển & xăng', value: -costs.travel },
        { key: 'reflight', label: 'Dự phòng bay lại', value: -costs.reflight },
      ]),
      ...(costs.total ? [{ key: 'contribution', label: 'Lãi góp', value: lineContribution(line), kind: 'total' as const }] : []),
    ]} /></div>
    <div><h3>Dòng tiền trong kỳ</h3><Statement label="Dòng tiền trong kỳ" rows={[
      { key: 'receipts', label: 'Tiền thực thu', value: line.cashReceipts },
      ...cashRefundRows(line).map(row => ({ key: row.key, label: row.label, value: -row.value })),
      { key: 'net', label: 'Dòng tiền thuần', value: lineNetCash(line), kind: 'total' as const },
    ]} /></div>
    <div><h3>Số dư cuối kỳ</h3><Statement label="Số dư" rows={[
      { key: 'deposit', label: 'Cọc đang giữ', value: line.depositsHeld },
      { key: 'outstanding', label: 'Còn phải thu', value: line.outstandingBalance },
      ...nonZero([
        { key: 'pending', label: 'Thanh toán đang chờ', value: line.pendingPayments },
        { key: 'payable', label: 'Phải hoàn khách', value: line.refundPayable },
        { key: 'excess', label: 'Khách trả thừa', value: line.refundableExcess },
      ]),
    ]} /></div>
  </div>
}

export const OpenBalanceBadge = ({ count, warn }: { count: number; warn: boolean }) =>
  <Badge count={count} overflowCount={99} color={warn ? '#c98a12' : '#5f6b63'} size="small" />
