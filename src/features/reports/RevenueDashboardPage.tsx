import { DownloadOutlined, ReloadOutlined, WalletOutlined, WarningFilled } from '@ant-design/icons'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Segmented, Skeleton, Tooltip, Typography } from 'antd'
import { useMemo } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { useAuth } from '../auth/AuthContext'
import { Kpi } from './reportParts'
import type { Comparison } from './reportParts'
import * as api from './revenueApi'
import { OpenBalanceBadge, RevenueDrawer } from './RevenueDrawer'
import type { DrawerState } from './RevenueDrawer'
import { CostStructureCard, RevenueMixCard } from './RevenueInsights'
import { RevenueMonthlyResults } from './RevenueMonthlyResults'
import { RevenuePeriodPicker } from './RevenuePeriodPicker'
import type { MonthlyBreakdownItem, MonthlyFinancialReport, RevenueFilters, RevenuePeriod, RevenueServiceFilter } from './revenueTypes'
import {
  REVENUE_MIN_YEAR, costLabel, incompleteReasons, isUnauthorized, lineHasOpenBalance, metricPanel, parseLineMetric, parseRevenueFilters, parseRevenuePanel, periodBeforeHistory, periodInProgress,
  periodInline, periodLabel, profitLabel, reportNetRevenue, reportPeriod, revenueCount, revenueError, revenueMoney, shiftPeriod, snapshotExpired, vnDateTime,
} from './revenueWorkflow'
import type { RevenuePanel } from './revenueWorkflow'
import './revenue.css'

const CONTEXT_STALE_MS = 5 * 60_000
const serviceOptions = [{ value: '', label: 'Tất cả' }, { value: 'MAP', label: 'Bản đồ' }, { value: 'COMBO', label: 'Gói kết hợp' }]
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
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => parseRevenueFilters(params), [params])
  const { service, ...period } = filters
  const reportQuery = (target: RevenueFilters) => ({
    queryKey: ['revenue-report', session!.email, api.revenueQuery(target)],
    queryFn: ({ signal }: { signal: AbortSignal }) => api.getRevenueReport(token, target, signal),
    retry: noRetry,
  })

  // Đổi kỳ thì giữ khung số liệu cũ (làm mờ) cho tới khi có kỳ mới, tránh nhấp nháy khung chờ.
  const report = useQuery({ ...reportQuery(filters), placeholderData: keepPreviousData })
  // Biểu đồ luôn hiện 12 tháng của năm chứa kỳ đang xem: một lần gọi theo năm, dùng chung cache khi chuyển sang tab Năm.
  const year = useQuery({ ...reportQuery({ periodType: 'YEAR', year: filters.year, service }), staleTime: CONTEXT_STALE_MS, placeholderData: keepPreviousData })
  const previousPeriod = shiftPeriod(period as RevenuePeriod, -1)
  const previous = useQuery({ ...reportQuery({ ...previousPeriod, service }), staleTime: CONTEXT_STALE_MS, enabled: previousPeriod.year >= REVENUE_MIN_YEAR })

  const location = useLocation()
  const navigate = useNavigate()
  const stale = report.isPlaceholderData
  const ready = !!report.data && !report.isFetching
  const openCount = report.data && !stale ? report.data.lines.filter(lineHasOpenBalance).length : 0
  const exporting = useMutation({
    mutationFn: async (current: MonthlyFinancialReport) => {
      // Bản báo cáo chỉ giữ 30 phút ở máy chủ: hết hạn thì lập lại để tệp Excel khớp số trên màn hình.
      const source = snapshotExpired(current) ? await client.fetchQuery({ ...reportQuery(filters), staleTime: 0 }) : current
      const file = await api.exportRevenueReport(token, { ...filters, snapshotId: source.snapshotId })
      if (file.blob.type && !/spreadsheetml|octet-stream/i.test(file.blob.type)) throw new Error('Máy chủ không trả về tệp Excel hợp lệ.')
      return file
    },
    onSuccess: file => { downloadBlob(file.blob, file.fileName); void message.success(`Đã tải ${file.fileName}`) },
    onError: error => { void message.error(revenueError(error, 'export')) },
  })

  const apply = (next: RevenueFilters) => setParams(api.revenueQuery(next))
  // Drawer nằm trên URL: mở hồ sơ khiếu nại rồi bấm Quay lại vẫn về đúng tab và bộ lọc.
  // Link cũ chỉ có ?metric= vẫn mở đúng tab chứa khoản đó.
  const metric = parseLineMetric(params.get('metric'))
  const panel = parseRevenuePanel(params.get('panel')) ?? (metric ? metricPanel(metric) : null)
  const drawer: DrawerState | null = panel ? { panel, metric, reconcile: params.get('view') === 'reconcile', scope: params.get('scope') === 'period' ? 'period' : 'all' } : null
  const setDrawer = (next: DrawerState) => {
    const query = new URLSearchParams(api.revenueQuery(filters))
    query.set('panel', next.panel)
    if (next.metric) query.set('metric', next.metric)
    if (next.reconcile) query.set('view', 'reconcile')
    if (next.scope === 'period') query.set('scope', 'period')
    // Mở Drawer thêm một mục lịch sử để nút Quay lại đóng Drawer; đổi tab/bộ lọc bên trong thì thay mục hiện tại.
    setParams(query, drawer ? { replace: true, state: location.state } : { state: { revenueDrawer: true } })
  }
  const closeDrawer = () => {
    if ((location.state as { revenueDrawer?: boolean } | null)?.revenueDrawer) navigate(-1)
    else setParams(api.revenueQuery(filters), { replace: true })
  }
  const openPanel = (next: RevenuePanel, extra: Partial<DrawerState> = {}) => setDrawer({ panel: next, metric: null, reconcile: false, scope: 'all', ...extra })
  const reload = () => { void client.invalidateQueries({ queryKey: ['revenue-report', session!.email] }) }

  // Biểu đồ phải cùng năm và dịch vụ với báo cáo đang hiện.
  const months = year.data && report.data && year.data.year === report.data.year && year.data.service === report.data.service ? year.data.monthlyBreakdown : undefined
  const comparable = !stale && previous.data && !periodBeforeHistory(previous.data) ? previous.data : undefined
  const comparison: Comparison = stale || previous.isLoading ? { state: 'loading' }
    : comparable ? { state: 'ready', label: `${report.data && periodInProgress(report.data) ? 'cả ' : ''}${periodInline(previousPeriod, filters.year)}` } : { state: 'none' }

  return <div className="rv-page">
    <section className="resource-page-heading">
      <div><span className="page-kicker">Báo cáo tài chính</span><h1>Doanh thu</h1><p>Doanh thu, chi phí ước tính, lãi lỗ và dòng tiền của dịch vụ khảo sát.</p></div>
      <div className="rv-header-actions">
        <Tooltip title="Tải lại số liệu"><Button icon={<ReloadOutlined />} aria-label="Tải lại số liệu" loading={report.isFetching && !stale} onClick={reload} /></Tooltip>
        <Button icon={<WalletOutlined />} disabled={!report.data} onClick={() => openPanel('balances')}
          aria-label={`Số dư & Đối soát${openCount ? `: ${openCount} đơn còn số dư hoặc cần xử lý` : ''}`}>
          Số dư & Đối soát{openCount ? <OpenBalanceBadge count={openCount} warn={(report.data?.reconciliationOrders ?? 0) > 0} /> : null}
        </Button>
        <Button type="primary" icon={<DownloadOutlined />} loading={exporting.isPending} disabled={!ready || exporting.isPending} onClick={() => { if (report.data) exporting.mutate(report.data) }}>
          {exporting.isPending ? 'Đang xuất…' : 'Xuất Excel'}
        </Button>
      </div>
    </section>

    <div className="rv-toolbar" role="group" aria-label="Bộ lọc báo cáo">
      <RevenuePeriodPicker value={period as RevenuePeriod} onChange={next => apply({ ...next, service })} />
      <Segmented aria-label="Dịch vụ" value={service ?? ''} options={serviceOptions}
        onChange={value => apply({ ...(period as RevenuePeriod), service: (value || null) as RevenueServiceFilter | null })} />
      <div className="rv-toolbar-meta" role="status">
        {stale ? 'Đang tải số liệu…' : report.data ? <>
          {periodInProgress(report.data)
            ? <Tooltip title="Kỳ chưa kết thúc nên số liệu còn thay đổi. Định phí đã tính đủ cả tháng hiện tại." trigger={['hover', 'focus']}><button type="button" className="rv-pill is-live"><i />Tạm tính</button></Tooltip>
            : <span className="rv-pill">Đã kết thúc kỳ</span>}
          <span>Số liệu lúc {vnDateTime(report.data.generatedAt)}</span>
        </> : null}
      </div>
    </div>

    {report.isPending ? <ReportSkeleton />
      : report.data ? <>
        {report.isError ? <Alert type="error" showIcon
          title={`Không tải lại được báo cáo. Đang hiển thị số liệu lập lúc ${vnDateTime(report.data.generatedAt)}.`}
          description={revenueError(report.error)}
          action={isUnauthorized(report.error) ? <Button size="small" onClick={logout}>Đăng nhập lại</Button> : <Button size="small" onClick={reload}>Thử lại</Button>} /> : null}
        <div className={'rv-body' + (stale ? ' is-stale' : '')} aria-busy={stale} inert={stale || undefined}>
          <ReportBody report={report.data} onOpen={openPanel} previous={comparable} comparison={comparison}
            months={months} monthsLoading={year.isFetching} onSelectMonth={(nextYear, month) => apply({ periodType: 'MONTH', year: nextYear, month, service })} />
        </div>
        <RevenueDrawer report={report.data} state={stale ? null : drawer} onChange={setDrawer} onClose={closeDrawer} />
      </>
        : <section className="rv-card"><ReportError error={report.error} retry={reload} relogin={logout} /></section>}
  </div>
}

function ReportSkeleton() {
  return <div className="rv-body" role="status" aria-label="Đang tải báo cáo doanh thu">
    <div className="rv-kpis">{Array.from({ length: 4 }, (_, index) => <div key={index} className="rv-card"><Skeleton active paragraph={{ rows: 2 }} title={false} /></div>)}</div>
    <div className="rv-grid"><section className="rv-card"><Skeleton active paragraph={{ rows: 8 }} /></section><section className="rv-card"><Skeleton active paragraph={{ rows: 8 }} /></section></div>
  </div>
}

function ReportError({ error, retry, relogin }: { error: unknown; retry: () => void; relogin: () => void }) {
  if (error instanceof ApiError && error.status === 403) return <CommonState type="forbidden" description={revenueError(error)} />
  if (isUnauthorized(error)) return <CommonState type="empty" title="Phiên đăng nhập đã hết hạn" description="Đăng nhập lại để tiếp tục xem báo cáo." action={relogin} actionLabel="Đăng nhập lại" />
  return <CommonState type="error" title="Không thể tải báo cáo doanh thu" description={revenueError(error)} retry={error instanceof ApiError && error.status === 400 ? undefined : retry} />
}

function ReportBody({ report, onOpen, previous, comparison, months, monthsLoading, onSelectMonth }: {
  report: MonthlyFinancialReport; onOpen: (panel: RevenuePanel, extra?: Partial<DrawerState>) => void; previous: MonthlyFinancialReport | undefined; comparison: Comparison
  months: MonthlyBreakdownItem[] | null | undefined; monthsLoading: boolean; onSelectMonth: (year: number, month: number) => void
}) {
  const { service } = report
  const period = reportPeriod(report)
  const costs = report.operatingCosts
  const reasons = incompleteReasons(report)
  const label = periodLabel(period)

  // Kỳ không có đơn nhưng vẫn có định phí thì vẫn là một kỳ lỗ, không phải kỳ trống.
  if (report.lines.length === 0 && !costs?.totalOperatingCosts) return <>
    <section className="rv-card"><CommonState type="empty" title={`Không có số liệu ${periodInline(period)}`}
      description={periodBeforeHistory(report)
        ? `Hệ thống chỉ có lịch sử báo cáo từ ${vnDateTime(report.historyAvailableFrom)}. Chọn kỳ từ thời điểm này trở đi.`
        : 'Không có đơn nào phát sinh hoặc còn số dư trong kỳ và dịch vụ đã chọn.'} /></section>
    <TechnicalInfo report={report} />
  </>

  const showReconciliation = () => onOpen('balances', { reconcile: true })
  const margin = costs?.estimatedNetProfitMarginPercent
  return <>
    {reasons.length ? <div className="rv-notice" role="status">
      <WarningFilled aria-hidden="true" />
      <div><strong>Cần kiểm tra trước khi chốt số</strong><ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
      {report.reconciliationOrders > 0 ? <Button onClick={showReconciliation}>Xem đơn cần đối soát</Button> : null}
    </div> : null}

    <div className="rv-kpis">
      <Kpi label="Doanh thu thuần" value={reportNetRevenue(report)} previous={previous && reportNetRevenue(previous)} comparison={comparison} onOpen={() => onOpen('revenue')}
        hint="Giá trị dịch vụ của các đơn công bố kết quả trong kỳ, trừ tiền hoàn khiếu nại. Hoàn tiền do hủy đơn, lỗi dịch vụ hay trả thừa không trừ vào đây."
        note={`${revenueCount(report.publishedOrders)} đơn công bố`} />
      <Kpi label={`${costLabel(service)} ước tính`} value={costs?.totalOperatingCosts ?? null} previous={previous?.operatingCosts?.totalOperatingCosts} comparison={comparison} direction="neutral" onOpen={() => onOpen('cost')}
        hint={service ? 'Công quản lý vận hành, di chuyển và dự phòng bay lại của dịch vụ này. Định phí chung không chia cho từng dịch vụ.' : 'Chi phí ước tính: định phí, công quản lý vận hành, di chuyển và dự phòng bay lại.'}
        note={!costs ? 'Máy chủ chưa trả số liệu chi phí' : service ? 'Chưa gồm định phí' : `Định phí ${revenueMoney(costs.monthlyFixedCost)}`} />
      <Kpi label={`${profitLabel(service)} ước tính`} value={costs?.estimatedNetProfit ?? null} previous={previous?.operatingCosts?.estimatedNetProfit} comparison={comparison} onOpen={() => onOpen('profit')}
        hint={`Ước tính: doanh thu thuần cộng phí giữ lại do hủy đơn, trừ ${service ? 'chi phí trực tiếp' : 'tổng chi phí'}.`}
        note={!costs ? 'Máy chủ chưa trả số liệu chi phí' : margin == null ? 'Chưa có doanh thu để tính biên lợi nhuận' : `Biên lợi nhuận ${margin.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`} />
      <Kpi label="Dòng tiền thuần" value={report.netCash} previous={previous?.netCash} comparison={comparison} onOpen={() => onOpen('cash')}
        hint="Tiền khách thực trả trong kỳ, gồm cả cọc, trừ toàn bộ tiền đã hoàn. Khác doanh thu vì cọc được thu trước khi công bố kết quả."
        note={`Đã hoàn ${revenueMoney(report.cashRefunds)}`} />
    </div>

    <RevenueMonthlyResults period={period} service={service} months={months} loading={monthsLoading} report={report} onSelectMonth={onSelectMonth} />

    <div className="rv-grid is-even">
      <CostStructureCard report={report} label={label} onOpen={() => onOpen('cost')} />
      <RevenueMixCard report={report} label={label} onOpen={() => onOpen('revenue')} />
    </div>

    <TechnicalInfo report={report} />
  </>
}

function TechnicalInfo({ report }: { report: MonthlyFinancialReport }) {
  return <details className="rv-tech">
    <summary>Thông tin kỹ thuật của báo cáo</summary>
    <dl>
      <div><dt>Kỳ báo cáo</dt><dd>{vnDateTime(report.startUtc)} – {vnDateTime(report.endUtc)} (không gồm mốc cuối)</dd></div>
      <div><dt>Lập lúc</dt><dd>{vnDateTime(report.generatedAt)}</dd></div>
      <div><dt>Phiên bản công thức</dt><dd>{report.formulaVersion}</dd></div>
      <div><dt>Lưu lịch sử từ</dt><dd>{vnDateTime(report.historyAvailableFrom)}</dd></div>
      {report.service ? <div><dt>Bộ lọc dịch vụ</dt><dd>Đơn chưa phân loại không thuộc bộ lọc này, nên Bản đồ + Gói kết hợp có thể nhỏ hơn “Tất cả”.</dd></div> : null}
      <div className="rv-tech-wide"><dt>Mã kiểm chứng</dt><dd><Typography.Text copyable={{ text: report.reportFingerprint }} code ellipsis>{report.reportFingerprint}</Typography.Text></dd></div>
    </dl>
  </details>
}
