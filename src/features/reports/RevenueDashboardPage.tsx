import { DownloadOutlined, ReloadOutlined, WarningFilled } from '@ant-design/icons'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Segmented, Skeleton, Tooltip, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { useAuth } from '../auth/AuthContext'
import { CardHead, Kpi, Statement } from './reportParts'
import type { Comparison, StatementRow } from './reportParts'
import * as api from './revenueApi'
import { RevenueMonthlyResults } from './RevenueMonthlyResults'
import { RevenueOrderLines } from './RevenueOrderLines'
import type { LineView } from './RevenueOrderLines'
import { RevenuePeriodPicker } from './RevenuePeriodPicker'
import type { MonthlyBreakdownItem, MonthlyFinancialReport, RevenueFilters, RevenuePeriod, RevenueServiceFilter } from './revenueTypes'
import {
  REVENUE_MIN_YEAR, cashRefundRows, costLabel, costRows, incompleteReasons, isUnauthorized, parseRevenueFilters, periodBeforeHistory, periodInProgress, periodInline, periodLabel,
  linesOfMetric, parseLineMetric, profitLabel, reportNetRevenue, reportPeriod, revenueCount, revenueDeductions, revenueError, revenueMoney, shiftPeriod, snapshotExpired, vnDateTime,
} from './revenueWorkflow'
import type { LineMetric } from './revenueWorkflow'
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

  const stale = report.isPlaceholderData
  const ready = !!report.data && !report.isFetching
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
  // Khoản đang xem nằm trên URL: mở hồ sơ hoàn tiền rồi bấm Quay lại vẫn thấy đúng danh sách đơn.
  const metric = parseLineMetric(params.get('metric'))
  const selectMetric = (next: LineMetric | null) => setParams(`${api.revenueQuery(filters)}${next ? `&metric=${next}` : ''}`, { replace: next === metric })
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
          <ReportBody report={report.data} metric={metric} onSelectMetric={selectMetric} previous={comparable} comparison={comparison}
            months={months} monthsLoading={year.isFetching} onSelectMonth={(nextYear, month) => apply({ periodType: 'MONTH', year: nextYear, month, service })} />
        </div>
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

function ReportBody({ report, metric, onSelectMetric, previous, comparison, months, monthsLoading, onSelectMonth }: {
  report: MonthlyFinancialReport; metric: LineMetric | null; onSelectMetric: (metric: LineMetric | null) => void; previous: MonthlyFinancialReport | undefined; comparison: Comparison
  months: MonthlyBreakdownItem[] | null | undefined; monthsLoading: boolean; onSelectMonth: (year: number, month: number) => void
}) {
  const [view, setView] = useState<LineView>('active')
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

  const showReconciliation = () => {
    if (metric) onSelectMetric(null)
    setView('reconcile')
    document.getElementById('chi-tiet-don')?.scrollIntoView({ block: 'start' })
  }
  // Link cũ trỏ tới khoản không còn đơn nào thì hiện danh sách thường.
  const shownMetric = metric && linesOfMetric(report.lines, metric).length ? metric : null
  const margin = costs?.estimatedNetProfitMarginPercent
  return <>
    {reasons.length ? <div className="rv-notice" role="status">
      <WarningFilled aria-hidden="true" />
      <div><strong>Cần kiểm tra trước khi chốt số</strong><ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
      {report.reconciliationOrders > 0 ? <Button onClick={showReconciliation}>Xem đơn cần đối soát</Button> : null}
    </div> : null}

    <div className="rv-kpis">
      <Kpi label="Doanh thu thuần" value={reportNetRevenue(report)} previous={previous && reportNetRevenue(previous)} comparison={comparison}
        hint="Giá trị dịch vụ của các đơn công bố kết quả trong kỳ, trừ tiền hoàn khiếu nại. Hoàn tiền do hủy đơn, lỗi dịch vụ hay trả thừa không trừ vào đây."
        note={`${revenueCount(report.publishedOrders)} đơn công bố`} />
      <Kpi label={`${costLabel(service)} ước tính`} value={costs?.totalOperatingCosts ?? null} previous={previous?.operatingCosts?.totalOperatingCosts} comparison={comparison} direction="neutral"
        hint={service ? 'Công quản lý vận hành, di chuyển và dự phòng bay lại của dịch vụ này. Định phí chung không chia cho từng dịch vụ.' : 'Chi phí ước tính: định phí, công quản lý vận hành, di chuyển và dự phòng bay lại.'}
        note={!costs ? 'Máy chủ chưa trả số liệu chi phí' : service ? 'Chưa gồm định phí' : `Định phí ${revenueMoney(costs.monthlyFixedCost)}`} />
      <Kpi label={`${profitLabel(service)} ước tính`} value={costs?.estimatedNetProfit ?? null} previous={previous?.operatingCosts?.estimatedNetProfit} comparison={comparison}
        hint={`Ước tính: doanh thu thuần cộng phí giữ lại do hủy đơn, trừ ${service ? 'chi phí trực tiếp' : 'tổng chi phí'}.`}
        note={!costs ? 'Máy chủ chưa trả số liệu chi phí' : margin == null ? 'Chưa có doanh thu để tính biên lợi nhuận' : `Biên lợi nhuận ${margin.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`} />
      <Kpi label="Dòng tiền thuần" value={report.netCash} previous={previous?.netCash} comparison={comparison}
        hint="Tiền khách thực trả trong kỳ, gồm cả cọc, trừ toàn bộ tiền đã hoàn. Khác doanh thu vì cọc được thu trước khi công bố kết quả."
        note={`Đã hoàn ${revenueMoney(report.cashRefunds)}`} />
    </div>

    <div className="rv-grid">
      <RevenueMonthlyResults period={period} service={service} months={months} loading={monthsLoading} report={report} onSelectMonth={onSelectMonth} />
      <ProfitAndLoss report={report} label={label} onSelect={onSelectMetric} />
    </div>

    <div className="rv-grid is-even">
      <section className="rv-card">
        <CardHead title="Dòng tiền" subtitle={label} />
        <Statement label="Dòng tiền" onSelect={onSelectMetric} rows={[
          { key: 'receipts', label: 'Tiền thực thu', detail: 'Cọc và thanh toán khách đã chuyển', value: report.cashReceipts, metric: 'receipts' },
          ...cashRefundRows(report).map(row => ({ key: row.key, metric: row.key, label: row.label, detail: row.hint, value: -row.value })),
          ...(report.cashRefunds === 0 ? [{ key: 'no-refund', label: 'Tiền đã hoàn', value: 0 }] : []),
          { key: 'net', label: 'Dòng tiền thuần', value: report.netCash, kind: 'result', metric: 'net-cash' },
        ]} />
      </section>
      <section className="rv-card">
        <CardHead title="Số dư và nghĩa vụ" subtitle={`Tính đến ${vnDateTime(report.asOfUtc ?? report.generatedAt)}`} />
        <Statement label="Số dư và nghĩa vụ" onSelect={onSelectMetric} rows={[
          { key: 'outstanding', label: 'Còn phải thu', detail: 'Đơn đã chốt giá nhưng khách chưa trả đủ', value: report.outstandingBalances, metric: 'outstanding' },
          { key: 'deposits', label: 'Cọc đang giữ', detail: 'Của các đơn chưa công bố kết quả', value: report.depositsHeld, metric: 'deposits' },
          { key: 'pending', label: 'Thanh toán đang chờ', detail: 'Chưa tính vào tiền thực thu', value: report.pendingPayments, metric: 'pending' },
          { key: 'payable', label: 'Phải hoàn khách', detail: 'Đã duyệt nhưng chưa chuyển khoản', value: report.refundPayable, metric: 'payable' },
          { key: 'excess', label: 'Khách trả thừa', detail: 'Chưa hoàn lại cho khách', value: report.refundableExcess, metric: 'excess' },
        ]} />
      </section>
    </div>

    {report.lines.length ? <RevenueOrderLines key={shownMetric ?? 'list'} lines={report.lines} view={view} onViewChange={setView} metric={shownMetric} onClearMetric={() => onSelectMetric(null)} /> : null}
    <TechnicalInfo report={report} />
  </>
}

function ProfitAndLoss({ report, label, onSelect }: { report: MonthlyFinancialReport; label: string; onSelect: (metric: LineMetric) => void }) {
  const { service } = report
  const costs = report.operatingCosts
  const rows: StatementRow[] = [
    { key: 'published', label: 'Giá trị dịch vụ công bố', value: report.publishedServiceValue, metric: 'published' },
    ...revenueDeductions(report).map(row => ({ key: row.key, metric: row.key, label: row.label, value: -row.value })),
    { key: 'net-revenue', label: 'Doanh thu thuần', value: reportNetRevenue(report), kind: 'total', metric: 'net-revenue' },
    ...(costs ? [
      ...(report.cancellationRetention ? [{ key: 'retention', label: 'Phí giữ lại do hủy đơn', detail: 'Cộng vào lợi nhuận', value: report.cancellationRetention, metric: 'retention' as const }] : []),
      ...costRows(costs, service).map(row => ({ key: row.key, label: row.label, detail: row.detail, value: -row.value })),
      { key: 'profit', label: profitLabel(service), value: costs.estimatedNetProfit, kind: 'result' as const },
    ] : []),
  ]
  return <section className="rv-card">
    <CardHead title="Lãi và lỗ" subtitle={label} />
    <Statement label="Lãi và lỗ" rows={rows} onSelect={onSelect} />
    {costs ? <p className="rv-footnote">
      {costs.usesMultipleConfigVersions ? 'Chi phí ước tính theo bảng giá có hiệu lực của từng tháng.' : costs.pricingConfigSource === 'DEFAULT_CONFIG' ? 'Chi phí ước tính theo cấu hình mặc định.' : `Chi phí ước tính theo bảng giá phiên bản ${costs.pricingConfigVersion}.`}
      {' '}<Link to="/system/pricing-config">Xem bảng giá</Link>
    </p> : null}
  </section>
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
