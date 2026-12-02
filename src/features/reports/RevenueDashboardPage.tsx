import {
  ArrowDownOutlined, ArrowUpOutlined, CalendarOutlined, DownloadOutlined, InfoCircleOutlined, LeftOutlined, ReloadOutlined, RightOutlined, SearchOutlined, WarningFilled,
} from '@ant-design/icons'
import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { Alert, App, Button, Input, Popover, Segmented, Skeleton, Table, Tag, Tooltip, Typography } from 'antd'
import type { TableColumnsType as ColumnsType } from 'antd'
import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { readableCode } from '../../components/RecordReference'
import { useAuth } from '../auth/AuthContext'
import { orderPricingLines, orderPricingText } from '../surveys/orderPricing'
import * as api from './revenueApi'
import { RevenueTrendChart } from './RevenueTrendChart'
import type { TrendPoint } from './RevenueTrendChart'
import type { FinancialReportLine, MonthlyFinancialReport, RevenueFilters, RevenueServiceFilter } from './revenueTypes'
import {
  REVENUE_MIN_YEAR, currentVnPeriod, incompleteReasons, isFuturePeriod, isUnauthorized, lineMatchesQuery, lineNetRevenue, percentChange, periodBeforeHistory,
  periodInProgress, parseRevenueFilters, recentPeriods, reportNetRevenue, revenueCount, revenueError, revenueMoney, revenueSearchParams, shiftPeriod, shortOrderRef,
  vnDate, vnDateTime,
} from './revenueWorkflow'
import type { RevenuePeriod } from './revenueWorkflow'
import './revenue.css'

const TREND_MONTHS = 6
const HISTORY_STALE_MS = 5 * 60_000
const serviceOptions = [{ value: '', label: 'Tất cả dịch vụ' }, { value: 'MAP', label: 'Bản đồ' }, { value: 'COMBO', label: 'Combo' }]
const serviceShort: Record<string, string> = { MAP: 'Bản đồ', COMBO: 'Combo', UNKNOWN: 'Chưa phân loại' }
const noRetry = (count: number, error: unknown) => !(error instanceof ApiError && [400, 401, 403, 404].includes(error.status)) && count < 2

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function RevenueDashboardPage() {
  const { session, logout } = useAuth()
  const token = session!.accessToken
  const { message } = App.useApp()
  const [params, setParams] = useSearchParams()
  const applied = useMemo(() => parseRevenueFilters(params), [params])
  const reportKey = (filters: RevenueFilters) => ['revenue-report', session!.email, filters.year, filters.month, filters.service ?? 'ALL']

  const report = useQuery({ queryKey: reportKey(applied), queryFn: ({ signal }) => api.getRevenueReport(token, applied, signal), retry: noRetry })

  // Các tháng trước dùng chung cache với báo cáo chính (cùng queryKey) cho biểu đồ và so sánh kỳ trước.
  const trendPeriods = useMemo(() => recentPeriods(applied, TREND_MONTHS), [applied])
  const history = useQueries({
    queries: trendPeriods.slice(0, -1).map(period => {
      const filters = { ...period, service: applied.service }
      return { queryKey: reportKey(filters), queryFn: ({ signal }: { signal: AbortSignal }) => api.getRevenueReport(token, filters, signal), retry: noRetry, staleTime: HISTORY_STALE_MS }
    }),
  })
  const exportLock = useRef(false)
  const exporting = useMutation({
    onSettled: () => { exportLock.current = false },
    mutationFn: async (filters: RevenueFilters & { snapshotId?: string | null }) => {
      const file = await api.exportRevenueReport(token, filters)
      if (file.blob.type && !/spreadsheetml|octet-stream/i.test(file.blob.type)) throw new Error('Máy chủ không trả về tệp Excel hợp lệ.')
      return file
    },
    onSuccess: file => { downloadBlob(file.blob, file.fileName); void message.success(`Đã tải ${file.fileName}`) },
    onError: error => { void message.error(revenueError(error, 'export')) },
  })

  const apply = (next: RevenueFilters) => setParams(revenueSearchParams(next))
  const previous = history.at(-1)?.data
  const trend: TrendPoint[] = trendPeriods.map((period, index) => {
    const data = index === trendPeriods.length - 1 ? report.data : history[index]?.data
    return {
      key: `${period.year}-${period.month}`, label: `T${period.month}`, fullLabel: `Tháng ${period.month}/${period.year}`,
      value: data ? reportNetRevenue(data) : null, current: index === trendPeriods.length - 1,
      onSelect: () => apply({ ...applied, ...period }),
    }
  })

  return <div className="rv-page">
    <header className="rv-header">
      <div>
        <span className="page-kicker">Báo cáo tài chính</span>
        <h1>Doanh thu</h1>
      </div>
      <div className="rv-header-actions">
        <Tooltip title="Lập lại báo cáo"><Button icon={<ReloadOutlined />} aria-label="Tải lại" loading={report.isFetching} onClick={() => { void report.refetch() }} /></Tooltip>
        <Button type="primary" icon={<DownloadOutlined />} loading={exporting.isPending} disabled={exporting.isPending || report.isFetching || !report.data}
          onClick={() => {
            if (exportLock.current || !report.data || report.isFetching) return
            exportLock.current = true
            exporting.mutate({ ...applied, snapshotId: report.data.snapshotId })
          }}>
          {exporting.isPending ? 'Đang xuất…' : 'Xuất Excel'}
        </Button>
      </div>
    </header>

    <div className="rv-toolbar" role="toolbar" aria-label="Bộ lọc báo cáo">
      <PeriodPicker value={applied} onChange={period => apply({ ...applied, ...period })} />
      <Segmented aria-label="Dịch vụ" value={applied.service ?? ''} options={serviceOptions}
        onChange={value => apply({ ...applied, service: (value || null) as RevenueServiceFilter | null })} />
      <div className="rv-toolbar-meta">
        {report.data ? <>
          {periodInProgress(report.data) ? <Tooltip title="Tháng chưa kết thúc, số liệu tính đến thời điểm lập báo cáo."><span className="rv-pill is-live"><i />Tạm tính</span></Tooltip>
            : <span className="rv-pill">Đã kết thúc kỳ</span>}
          <span>Cập nhật {vnDateTime(report.data.generatedAt)}</span>
        </> : null}
      </div>
    </div>

    {report.isPending ? <ReportSkeleton />
      : report.data ? <>
        {report.isError ? <Alert type="error" showIcon
          title={`Không tải lại được báo cáo. Đang hiển thị số liệu lập lúc ${vnDateTime(report.data.generatedAt)}.`}
          description={revenueError(report.error)}
          action={isUnauthorized(report.error) ? <Button size="small" onClick={logout}>Đăng nhập lại</Button> : <Button size="small" onClick={() => { void report.refetch() }}>Thử lại</Button>} /> : null}
        <ReportBody report={report.data} previous={previous} trend={trend} trendLoading={history.some(item => item.isPending)} />
      </>
        : <section className="rv-card"><ReportError error={report.error} retry={() => { void report.refetch() }} relogin={logout} /></section>}
  </div>
}

function PeriodPicker({ value, onChange }: { value: RevenuePeriod; onChange: (period: RevenuePeriod) => void }) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(value.year)
  const current = currentVnPeriod()
  const prev = shiftPeriod(value, -1)
  const next = shiftPeriod(value, 1)
  const pick = (period: RevenuePeriod) => { setOpen(false); onChange(period) }
  const panel = <div className="rv-months">
    <div className="rv-months-head">
      <Button type="text" size="small" icon={<LeftOutlined />} aria-label="Năm trước" disabled={year <= REVENUE_MIN_YEAR} onClick={() => setYear(year - 1)} />
      <strong>{year}</strong>
      <Button type="text" size="small" icon={<RightOutlined />} aria-label="Năm sau" disabled={year >= current.year} onClick={() => setYear(year + 1)} />
    </div>
    <div className="rv-months-grid">
      {Array.from({ length: 12 }, (_, index) => {
        const month = index + 1
        const selected = value.year === year && value.month === month
        return <button type="button" key={month} disabled={isFuturePeriod({ year, month })} aria-pressed={selected}
          className={(selected ? 'is-selected' : '') + (current.year === year && current.month === month ? ' is-today' : '')}
          onClick={() => pick({ year, month })}>Th {month}</button>
      })}
    </div>
  </div>
  return <div className="rv-period">
    <Button icon={<LeftOutlined />} aria-label="Tháng trước" disabled={prev.year < REVENUE_MIN_YEAR} onClick={() => onChange(prev)} />
    <Popover trigger="click" placement="bottomLeft" open={open} content={panel} arrow={false}
      onOpenChange={nextOpen => { setOpen(nextOpen); if (nextOpen) setYear(value.year) }}>
      <Button className="rv-period-label" icon={<CalendarOutlined />}>Tháng {value.month}/{value.year}</Button>
    </Popover>
    <Button icon={<RightOutlined />} aria-label="Tháng sau" disabled={isFuturePeriod(next)} onClick={() => onChange(next)} />
  </div>
}

function ReportSkeleton() {
  return <>
    <div className="rv-kpis">{Array.from({ length: 4 }, (_, index) => <div key={index} className="rv-card rv-kpi"><Skeleton active paragraph={{ rows: 2 }} title={false} /></div>)}</div>
    <div className="rv-grid"><section className="rv-card rv-span-2"><Skeleton active paragraph={{ rows: 6 }} /></section><section className="rv-card"><Skeleton active paragraph={{ rows: 6 }} /></section></div>
  </>
}

function ReportError({ error, retry, relogin }: { error: unknown; retry: () => void; relogin: () => void }) {
  if (error instanceof ApiError && error.status === 403) return <CommonState type="forbidden" description={revenueError(error)} />
  if (isUnauthorized(error)) return <CommonState type="empty" title="Phiên đăng nhập đã hết hạn" description="Đăng nhập lại để tiếp tục xem báo cáo." action={relogin} actionLabel="Đăng nhập lại" />
  return <CommonState type="error" title="Không thể tải báo cáo doanh thu" description={revenueError(error)} retry={error instanceof ApiError && error.status === 400 ? undefined : retry} />
}

const Money = ({ value, muteZero = false }: { value: number; muteZero?: boolean }) =>
  <span className={'rv-num' + (value < 0 ? ' is-negative' : '') + (muteZero && value === 0 ? ' is-zero' : '')}>{muteZero && value === 0 ? '—' : revenueMoney(value)}</span>

function Delta({ current, previous, previousLabel }: { current: number; previous: number | undefined; previousLabel: string }) {
  const change = percentChange(current, previous)
  if (change == null) return <span className="rv-delta is-flat">Chưa có số liệu {previousLabel} để so sánh</span>
  const up = change >= 0
  return <span className={'rv-delta ' + (Math.abs(change) < 0.05 ? 'is-flat' : up ? 'is-up' : 'is-down')}>
    {up ? <ArrowUpOutlined /> : <ArrowDownOutlined />}{Math.abs(change).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
    <small>so với {previousLabel}</small>
  </span>
}

function Kpi({ label, value, hint, footer, count = false, tone }: { label: string; value: number; hint: string; footer: ReactNode; count?: boolean; tone?: 'primary' }) {
  return <section className={'rv-card rv-kpi' + (tone ? ` is-${tone}` : '')}>
    <span className="rv-kpi-label">{label}<Tooltip title={hint}><InfoCircleOutlined aria-label={hint} /></Tooltip></span>
    <strong className={value < 0 ? 'is-negative' : undefined}>{count ? revenueCount(value) : revenueMoney(value)}</strong>
    <div className="rv-kpi-foot">{footer}</div>
  </section>
}

function ReportBody({ report, previous, trend, trendLoading }: {
  report: MonthlyFinancialReport; previous: MonthlyFinancialReport | undefined; trend: TrendPoint[]; trendLoading: boolean
}) {
  const reasons = incompleteReasons(report).filter(reason => !reason.startsWith('Tháng chưa kết thúc'))
  const previousLabel = `T${shiftPeriod(report, -1).month}`
  const netRevenue = reportNetRevenue(report)
  const hasBreakdown = report.completedRefunds != null
  const revenueRefunds = hasBreakdown ? report.completedRefunds! : report.serviceRefunds

  if (report.lines.length === 0) return <>
    <section className="rv-card"><CommonState type="empty" title={`Không có số liệu tháng ${report.month}/${report.year}`}
      description={periodBeforeHistory(report)
        ? `Hệ thống chỉ có lịch sử báo cáo từ ${vnDateTime(report.historyAvailableFrom)}. Chọn kỳ từ thời điểm này trở đi.`
        : 'Không có đơn nào phát sinh biến động hoặc còn số dư trong kỳ và bộ lọc đã chọn.'} /></section>
    <TechnicalInfo report={report} />
  </>

  return <>
    {reasons.length ? <div className="rv-notice" role="status">
      <WarningFilled aria-hidden="true" />
      <div><strong>Số liệu chưa thể chốt kỳ</strong><ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
    </div> : null}

    <div className="rv-kpis">
      <Kpi tone="primary" label="Doanh thu thuần" value={netRevenue}
        hint={hasBreakdown ? 'Giá trị dịch vụ công bố trừ các khoản hoàn đã hoàn tất.' : 'Giá trị dịch vụ công bố trừ hoàn giá trị dịch vụ.'}
        footer={<Delta current={netRevenue} previous={previous ? reportNetRevenue(previous) : undefined} previousLabel={previousLabel} />} />
      <Kpi label="Dòng tiền thuần" value={report.netCash} hint="Tiền thực thu trong kỳ trừ tiền đã hoàn trong kỳ."
        footer={<Delta current={report.netCash} previous={previous?.netCash} previousLabel={previousLabel} />} />
      <Kpi label="Dư nợ phải thu" value={report.outstandingBalances} hint="Số tiền khách còn phải thanh toán tại thời điểm lập báo cáo. Đơn chưa chốt giá không được ước tính."
        footer={<span className="rv-kpi-note">Tính đến {vnDate(report.asOfUtc ?? report.generatedAt)}</span>} />
      <Kpi count label="Đơn công bố trong kỳ" value={report.publishedOrders} hint="Số đơn có giá trị dịch vụ được ghi nhận trong kỳ."
        footer={<span className="rv-kpi-note">
          {report.reconciliationOrders > 0 ? <b className="is-warn">{revenueCount(report.reconciliationOrders)} cần đối soát</b> : 'Không có đơn cần đối soát'}
          {report.unpricedOrders > 0 ? <> · {revenueCount(report.unpricedOrders)} chưa chốt giá</> : null}
        </span>} />
    </div>

    <div className="rv-grid">
      <section className="rv-card rv-span-2">
        <CardHead title="Doanh thu thuần theo tháng" subtitle={`${TREND_MONTHS} tháng gần nhất · bấm vào cột để xem tháng đó`} />
        <RevenueTrendChart points={trend} loading={trendLoading} />
      </section>
      <section className="rv-card">
        <CardHead title="Diễn giải" subtitle={`Tháng ${report.month}/${report.year}`} />
        <dl className="rv-statement">
          <dt>Giá trị dịch vụ công bố</dt><dd><Money value={report.publishedServiceValue} /></dd>
          <dt>{hasBreakdown ? 'Hoàn tiền đã hoàn tất' : 'Hoàn giá trị dịch vụ'}</dt><dd><Money value={-revenueRefunds} /></dd>
          <dt className="is-total">Doanh thu thuần</dt><dd className="is-total"><Money value={netRevenue} /></dd>
        </dl>
        <dl className="rv-statement">
          <dt>Tiền thực thu</dt><dd><Money value={report.cashReceipts} /></dd>
          <dt>Tiền đã hoàn</dt><dd><Money value={-report.cashRefunds} /></dd>
          <dt className="is-total">Dòng tiền thuần</dt><dd className="is-total"><Money value={report.netCash} /></dd>
        </dl>
        {report.cancellationRetention !== 0 ? <p className="rv-footnote">Cọc giữ lại do hủy <Money value={report.cancellationRetention} /> được ghi nhận riêng, không thuộc doanh thu dịch vụ.</p> : null}
      </section>
    </div>

    <div className="rv-grid rv-grid-2">
      {hasBreakdown ? <RefundBreakdown report={report} /> : null}
      <section className="rv-card">
        <CardHead title="Số dư tại thời điểm lập báo cáo" subtitle="Không cộng dồn với nhau — mỗi dòng là một nghĩa vụ riêng" />
        <ul className="rv-balances">
          <BalanceRow label="Cọc đang giữ" hint="Tiền cọc của đơn đang hoạt động, chưa công bố." value={report.depositsHeld} />
          <BalanceRow label="Thanh toán đang chờ" hint="Đã khởi tạo nhưng chưa ghi nhận vào tiền thực thu." value={report.pendingPayments} />
          <BalanceRow label="Tiền thừa cần hoàn" hint="Phần khách đã trả vượt giá trị hóa đơn." value={report.refundableExcess} />
          <BalanceRow label="Nghĩa vụ hoàn tiền" hint="Đã chấp thuận hoàn nhưng chưa chuyển tiền." value={report.refundPayable} />
        </ul>
      </section>
    </div>

    <OrderLines report={report} />
    <TechnicalInfo report={report} />
  </>
}

const CardHead = ({ title, subtitle, extra }: { title: string; subtitle?: string; extra?: ReactNode }) =>
  <div className="rv-card-head"><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>{extra}</div>

const BalanceRow = ({ label, hint, value }: { label: string; hint: string; value: number }) =>
  <li><span>{label}<small>{hint}</small></span><Money value={value} muteZero /></li>

function RefundBreakdown({ report }: { report: MonthlyFinancialReport }) {
  const rows = [
    { label: 'Hoàn tiền thừa', value: report.overpaymentRefunds ?? 0 },
    { label: 'Hủy đơn', value: report.cancellationRefunds ?? 0 },
    { label: 'Không thể bàn giao', value: report.serviceFailureRefunds ?? 0 },
    { label: 'Khiếu nại', value: report.complaintRefunds ?? 0 },
    { label: 'Chưa phân loại', value: report.unclassifiedRefunds ?? 0 },
  ]
  const max = Math.max(...rows.map(row => Math.abs(row.value)), 1)
  return <section className="rv-card">
    <CardHead title="Hoàn tiền theo lý do" subtitle={`Tổng đã hoàn tất ${revenueMoney(report.completedRefunds ?? 0)}`} />
    <ul className="rv-bars">
      {rows.map(row => <li key={row.label} className={row.value === 0 ? 'is-empty' : undefined}>
        <span>{row.label}</span>
        <span className="rv-bar-track"><span style={{ width: `${Math.abs(row.value) / max * 100}%` }} /></span>
        <Money value={row.value} muteZero />
      </li>)}
    </ul>
    {(report.fundingReversals ?? 0) !== 0 ? <p className="rv-footnote">Đảo giao dịch trong kỳ: <Money value={report.fundingReversals ?? 0} /></p> : null}
  </section>
}

type LineView = 'all' | 'reconcile' | 'outstanding' | 'unpriced'
const viewMatches: Record<LineView, (line: FinancialReportLine) => boolean> = {
  all: () => true,
  reconcile: line => line.needsReconciliation,
  outstanding: line => line.outstandingBalance > 0,
  unpriced: line => line.unpriced,
}

function OrderLines({ report }: { report: MonthlyFinancialReport }) {
  const [search, setSearch] = useState('')
  const [view, setView] = useState<LineView>('all')
  const lines = report.lines
  const count = (key: LineView) => lines.filter(viewMatches[key]).length
  const visible = lines.filter(line => viewMatches[view](line) && lineMatchesQuery(line, search))
  const views = ([['all', 'Tất cả'], ['reconcile', 'Cần đối soát'], ['outstanding', 'Còn dư nợ'], ['unpriced', 'Chưa chốt giá']] as const)
    .filter(([key]) => key === 'all' || count(key) > 0)
    .map(([key, label]) => ({ value: key, label: <span className="rv-view">{label}<b>{revenueCount(count(key))}</b></span> }))

  const money = (title: string, value: (line: FinancialReportLine) => number, width = 140): ColumnsType<FinancialReportLine>[number] => ({
    title, key: title, align: 'right', width, sorter: (a, b) => value(a) - value(b), render: (_, line) => <Money value={value(line)} muteZero />,
  })
  const columns: ColumnsType<FinancialReportLine> = [
    { title: 'Đơn hàng', key: 'order', fixed: 'left', width: 240,
      sorter: (a, b) => orderTitle(a).localeCompare(orderTitle(b), 'vi'),
      render: (_, line) => <OrderCell line={line} /> },
    { title: 'Gói & đơn giá', key: 'service', width: 210, filters: (['MAP', 'COMBO', 'UNKNOWN'] as const).map(value => ({ value, text: serviceShort[value] })),
      onFilter: (value, line) => line.service === value,
      render: (_, line) => <PricingCell line={line} /> },
    money('Doanh thu thuần', lineNetRevenue, 130),
    money('Thực thu', line => line.cashReceipts, 110),
    money('Đã hoàn', line => line.cashRefunds, 110),
    money('Dư nợ', line => line.outstandingBalance, 110),
    { title: 'Tình trạng', key: 'flags', width: 150, render: (_, line) => <div className="rv-flags">
      {line.needsReconciliation ? <Tag color="orange">Cần đối soát</Tag> : null}
      {line.unpriced ? <Tag color="gold">Chưa chốt giá</Tag> : null}
      {line.publishedInPeriod ? <Tag color="green">Công bố trong kỳ</Tag> : null}
      {!line.needsReconciliation && !line.unpriced && !line.publishedInPeriod ? <span className="rv-muted">Số dư kỳ trước</span> : null}
    </div> },
  ]

  return <section className="rv-card rv-lines" aria-label="Chi tiết theo đơn">
    <CardHead title="Chi tiết theo đơn" subtitle="Gồm cả đơn cũ không phát sinh trong tháng nhưng còn số dư hoặc cần đối soát. Bấm vào dòng để xem đủ các khoản." />
    <div className="rv-lines-toolbar">
      <Segmented<LineView> value={view} onChange={setView} options={views} />
      <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm nông trại hoặc mã đơn" aria-label="Tìm nông trại hoặc mã đơn"
        value={search} onChange={event => setSearch(event.target.value)} className="rv-search" />
    </div>
    <Table<FinancialReportLine> rowKey="orderId" dataSource={visible} columns={columns} size="middle" scroll={{ x: 1090 }}
      rowClassName={line => line.needsReconciliation ? 'rv-row-reconcile' : ''}
      expandable={{ expandedRowRender: line => <LineDetail line={line} />, expandRowByClick: true }}
      pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50], hideOnSinglePage: true, showTotal: total => `${revenueCount(total)} đơn` }}
      locale={{ emptyText: 'Không có đơn phù hợp với điều kiện tìm kiếm.' }} />
  </section>
}

// BE cũ chưa trả farmName (hoặc nông trại đã bị xóa): rơi về mã đơn rút gọn.
const orderTitle = (line: FinancialReportLine) => line.farmName?.trim() || `Đơn ${shortOrderRef(line.orderNumber)}`

const pricingLines = (line: FinancialReportLine) => orderPricingLines({ ...line, serviceCode: line.service })

function PricingCell({ line }: { line: FinancialReportLine }) {
  const lines = pricingLines(line)
  return <div className="rv-pricing">
    <span className={`rv-service is-${line.service.toLowerCase()}`}>{serviceShort[line.service] ?? line.service}</span>
    {lines.map(item => <small key={item.label}>{lines.length > 1 ? `${item.label}: ` : ''}{orderPricingText(item)}</small>)}
    {!lines.length ? <small className="rv-muted">{line.isLegacy ? 'Đơn cũ, không có đơn giá V3' : 'Chưa có đơn giá chốt'}</small> : null}
  </div>
}

// Chỉ đơn V3 có trang quản lý đơn; đơn LEGACY không có link (BE caf5003 không trả đơn LEGACY ở /v3/system-admin/survey-orders).
function OrderCell({ line }: { line: FinancialReportLine }) {
  const ref = shortOrderRef(line.orderNumber)
  const meta = [readableCode(line.farmCode), line.orderCreatedAt ? `Tạo ${vnDate(line.orderCreatedAt)}` : null].filter(Boolean).join(' · ')
  return <div className="rv-order">
    <strong>{line.isLegacy
      ? <>{orderTitle(line)} <Tag className="rv-legacy">Legacy</Tag></>
      : <Link to={`/system/survey-orders?orderId=${encodeURIComponent(line.orderId)}`} onClick={event => event.stopPropagation()} title="Mở đơn trong Quản lý đơn khảo sát">{orderTitle(line)}</Link>}</strong>
    <span>
      <Tooltip title={`Mã đơn đầy đủ: ${line.orderNumber}`}>
        <Typography.Text className="rv-ref" copyable={{ text: line.orderNumber, tooltips: ['Sao chép mã đơn', 'Đã sao chép'] }} onClick={event => event.stopPropagation()}>{ref}</Typography.Text>
      </Tooltip>
      {meta ? <span className="rv-muted"> · {meta}</span> : null}
    </span>
  </div>
}

function LineDetail({ line }: { line: FinancialReportLine }) {
  const groups: { title: string; rows: [string, number | undefined][] }[] = [
    { title: 'Doanh thu', rows: [['Giá trị dịch vụ công bố', line.publishedServiceValue], ['Hoàn giá trị dịch vụ', line.serviceRefunds], ['Hoàn đã hoàn tất', line.completedRefunds], ['Doanh thu thuần', lineNetRevenue(line)], ['Cọc giữ lại do hủy', line.cancellationRetention]] },
    { title: 'Dòng tiền', rows: [['Tiền thực thu', line.cashReceipts], ['Tiền đã hoàn', line.cashRefunds], ['Đảo giao dịch', line.fundingReversals], ['Thanh toán đang chờ', line.pendingPayments]] },
    { title: 'Số dư', rows: [['Dư nợ', line.outstandingBalance], ['Cọc đang giữ', line.depositsHeld], ['Tiền thừa cần hoàn', line.refundableExcess], ['Nghĩa vụ hoàn', line.refundPayable]] },
  ]
  const pricing = pricingLines(line)
  return <div className="rv-detail">
    {line.serviceName || pricing.length ? <dl>
      <dt className="rv-detail-title">Gói & đơn giá</dt>
      {line.serviceName ? <div><dt>Gói dịch vụ</dt><dd>{line.serviceName}</dd></div> : null}
      {pricing.map(item => <div key={item.label}><dt>{item.label}: {orderPricingText(item)}</dt><dd>{item.subtotal == null ? '—' : <Money value={item.subtotal} />}</dd></div>)}
    </dl> : null}
    {groups.map(group => <dl key={group.title}>
      <dt className="rv-detail-title">{group.title}</dt>
      {group.rows.filter(([, value]) => value != null).map(([label, value]) => <div key={label}><dt>{label}</dt><dd><Money value={value!} muteZero /></dd></div>)}
    </dl>)}
  </div>
}

function TechnicalInfo({ report }: { report: MonthlyFinancialReport }) {
  return <details className="rv-tech">
    <summary>Thông tin kỹ thuật của báo cáo</summary>
    <dl>
      <div><dt>Kỳ báo cáo</dt><dd>{vnDateTime(report.startUtc)} – {vnDateTime(report.endUtc)} (không gồm mốc cuối)</dd></div>
      <div><dt>Lập lúc</dt><dd>{vnDateTime(report.generatedAt)}</dd></div>
      {report.asOfUtc ? <div><dt>Số liệu tính đến</dt><dd>{vnDateTime(report.asOfUtc)}</dd></div> : null}
      <div><dt>Phiên bản công thức</dt><dd>{report.formulaVersion}</dd></div>
      <div><dt>Lưu lịch sử từ</dt><dd>{vnDateTime(report.historyAvailableFrom)}</dd></div>
      {report.service ? <div><dt>Bộ lọc dịch vụ</dt><dd>Đơn chưa phân loại không thuộc bộ lọc này, nên Bản đồ + Combo có thể nhỏ hơn “Tất cả dịch vụ”.</dd></div> : null}
      <div className="rv-tech-wide"><dt>Fingerprint</dt><dd><Typography.Text copyable={{ text: report.reportFingerprint }} code ellipsis>{report.reportFingerprint}</Typography.Text></dd></div>
    </dl>
  </details>
}
