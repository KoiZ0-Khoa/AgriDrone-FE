import { CloseOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Input, Segmented, Table, Tag, Tooltip, Typography } from 'antd'
import type { TableColumnsType as ColumnsType } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { readableCode } from '../../components/RecordReference'
import { orderPricingLines, orderPricingText } from '../surveys/orderPricing'
import { CardHead, Money, Statement } from './reportParts'
import type { StatementRow } from './reportParts'
import type { FinancialReportLine } from './revenueTypes'
import { cashRefundRows, lineHasActivity, lineMatchesQuery, lineMetrics, lineNetCash, lineNetRevenue, linesOfMetric, reportLineStatus, reportRequestKindLabel, revenueCount, revenueDeductions, revenueMoney, shortOrderRef, vnDate } from './revenueWorkflow'
import type { LineMetric } from './revenueWorkflow'

export type LineView = 'active' | 'published' | 'reconcile' | 'outstanding' | 'unpriced' | 'all'
const viewMatches: Record<LineView, (line: FinancialReportLine) => boolean> = {
  active: lineHasActivity,
  published: line => line.publishedInPeriod,
  reconcile: line => line.needsReconciliation,
  outstanding: line => line.outstandingBalance > 0,
  unpriced: line => line.unpriced,
  all: () => true,
}
const viewLabels: Record<LineView, string> = { active: 'Có phát sinh', published: 'Đã công bố', reconcile: 'Cần đối soát', outstanding: 'Còn phải thu', unpriced: 'Chưa chốt giá', all: 'Tất cả' }
const serviceShort: Record<string, string> = { MAP: 'Bản đồ', COMBO: 'Combo', UNKNOWN: 'Chưa phân loại' }

// Hồ sơ xử lý của khoản hoàn; đơn LEGACY không có trang hồ sơ.
function refundCaseLink(metric: LineMetric, line: FinancialReportLine) {
  if (line.isLegacy) return null
  const orderId = encodeURIComponent(line.orderId)
  if (metric === 'complaint') return { to: `/system/survey-orders/quality-refunds/${orderId}`, label: 'Hồ sơ khiếu nại' }
  if (metric === 'cancellation') return { to: `/system/survey-orders/${orderId}`, label: 'Hồ sơ hủy đơn' }
  return null
}

// `metric`: chỉ hiện các đơn tạo nên một khoản trong báo cáo, kèm cột số tiền của khoản đó. Trang đặt `key` theo metric
// nên ô tìm kiếm, sắp xếp và phân trang bắt đầu lại mỗi khi đổi khoản.
export function RevenueOrderLines({ lines, view, onViewChange, metric, onClearMetric }: {
  lines: FinancialReportLine[]; view: LineView; onViewChange: (view: LineView) => void; metric: LineMetric | null; onClearMetric: () => void
}) {
  const metricBar = useRef<HTMLParagraphElement>(null)
  // Theo location.key để bấm lại đúng khoản đang lọc vẫn đưa người dùng tới danh sách.
  const { key: visit } = useLocation()
  useEffect(() => {
    if (!metric) return
    document.getElementById('chi-tiet-don')?.scrollIntoView({ block: 'start' })
    metricBar.current?.focus({ preventScroll: true })
  }, [metric, visit])
  const metricLines = metric ? linesOfMetric(lines, metric) : []
  const metricValue = (line: FinancialReportLine) => metric ? lineMetrics[metric].value(line) : 0
  const [search, setSearch] = useState('')
  const count = (key: LineView) => lines.filter(viewMatches[key]).length
  const shownView = view === 'all' || count(view) > 0 ? view : 'all'
  // Đơn mới nhất lên đầu; BE trả theo mã đơn vốn là chuỗi sinh tự động.
  const visible = (metric ? metricLines : lines.filter(viewMatches[shownView])).filter(line => lineMatchesQuery(line, search))
    .sort((a, b) => Math.abs(metricValue(b)) - Math.abs(metricValue(a)) || (b.orderCreatedAt ?? '').localeCompare(a.orderCreatedAt ?? ''))
  const views = (Object.keys(viewLabels) as LineView[]).filter(key => key === 'all' || count(key) > 0)
    .map(key => ({ value: key, label: <span className="rv-view">{viewLabels[key]}<b>{revenueCount(count(key))}</b></span> }))

  const money = (title: string, value: (line: FinancialReportLine) => number, width: number, emphasis = false): ColumnsType<FinancialReportLine>[number] => ({
    title, key: title, align: 'right', width, className: emphasis ? 'rv-money-emphasis' : undefined,
    sorter: (a, b) => value(a) - value(b), render: (_, line) => <Money value={value(line)} muteZero />,
  })
  const columns: ColumnsType<FinancialReportLine> = [
    { title: 'Mã đơn', key: 'order', width: 125, sorter: (a, b) => a.orderNumber.localeCompare(b.orderNumber, 'vi'), render: (_, line) => <OrderCell line={line} /> },
    // Đặt ngay sau mã đơn để trên điện thoại thấy được số tiền mà không phải cuộn ngang.
    ...(metric ? [{ title: lineMetrics[metric].label, key: 'metric', align: 'right' as const, width: 140, className: 'rv-money-emphasis', sorter: (a: FinancialReportLine, b: FinancialReportLine) => metricValue(a) - metricValue(b),
      render: (_: unknown, line: FinancialReportLine) => {
        const link = refundCaseLink(metric, line)
        return <div className="rv-metric-cell"><Money value={metricValue(line)} />{link ? <Link to={link.to} onClick={event => event.stopPropagation()}>{link.label}</Link> : null}</div>
      } }] : []),
    { title: 'Chủ vườn & nông trại', key: 'customer', width: 180, sorter: (a, b) => (a.farmName ?? '').localeCompare(b.farmName ?? '', 'vi'),
      render: (_, line) => <div className="rv-order">
        <strong title={line.ownerName}>{line.ownerName?.trim() || '—'}</strong>
        <span title={line.farmName}>{[line.farmName?.trim(), readableCode(line.farmCode)].filter(Boolean).join(' · ') || '—'}</span>
      </div> },
    { title: 'Dịch vụ', key: 'service', width: 125, render: (_, line) => <div className="rv-order">
      <strong>{serviceShort[line.service] ?? line.service}</strong><span>{reportRequestKindLabel(line)}</span>
    </div> },
    { title: 'Trạng thái', key: 'status', width: 165, render: (_, line) =>
      <Tag className="rv-line-status" color={line.needsReconciliation ? 'orange' : line.publishedInPeriod ? 'green' : undefined}>{reportLineStatus(line)}</Tag> },
    ...(metric === 'net-revenue' ? [] : [money('Doanh thu thuần', lineNetRevenue, 135, !metric)]),
    ...(metric === 'net-cash' ? [] : [money('Dòng tiền thuần', lineNetCash, 135)]),
    ...(metric ? [] : [{ title: 'Số dư', key: 'balances', align: 'right' as const, width: 125, sorter: (a: FinancialReportLine, b: FinancialReportLine) => a.outstandingBalance - b.outstandingBalance, render: (_: unknown, line: FinancialReportLine) => {
      const balances = ([['phải thu', line.outstandingBalance], ['giữ cọc', line.depositsHeld], ['phải hoàn', line.refundPayable + line.refundableExcess]] as const).filter(([, value]) => value !== 0)
      return balances.length ? <div className="rv-line-balances">{balances.map(([label, value]) => <span key={label}><Money value={value} /><small>{label}</small></span>)}</div> : <span className="rv-muted">—</span>
    } }]),
  ]

  return <section className="rv-card rv-lines" id="chi-tiet-don" aria-label="Chi tiết theo đơn">
    <CardHead title="Chi tiết theo đơn" subtitle={`${metric ? 'Các đơn tạo nên con số bạn vừa chọn.' : 'Đơn có công bố, thu, hoàn hoặc còn số dư trong kỳ.'} Mở rộng một dòng để xem đơn giá và từng khoản thu, hoàn.`} />
    <div className="rv-lines-toolbar">
      {metric
        ? <div className="rv-metric-bar">
          <p ref={metricBar} tabIndex={-1}>{lineMetrics[metric].label}: <strong>{revenueMoney(metricLines.reduce((sum, line) => sum + metricValue(line), 0))}</strong> <span>từ {revenueCount(metricLines.length)} đơn</span></p>
          <Button icon={<CloseOutlined />} onClick={onClearMetric}>Bỏ lọc</Button>
        </div>
        : <div className="rv-scroll-x"><Segmented<LineView> aria-label="Lọc đơn" value={shownView} onChange={onViewChange} options={views} /></div>}
      <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm nông trại hoặc mã đơn" aria-label="Tìm nông trại hoặc mã đơn"
        value={search} onChange={event => setSearch(event.target.value)} className="rv-search" />
    </div>
    <Table<FinancialReportLine> rowKey="orderId" dataSource={visible} columns={columns} size="middle" scroll={{ x: 1038 }}
      rowClassName={line => line.needsReconciliation ? 'rv-row-reconcile' : ''}
      expandable={{ expandedRowRender: line => <LineDetail line={line} />, expandRowByClick: true }}
      pagination={{ defaultPageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50], hideOnSinglePage: true, showTotal: total => `${revenueCount(total)} đơn` }}
      locale={{ emptyText: 'Không có đơn phù hợp với điều kiện tìm kiếm.' }} />
  </section>
}

// Chỉ đơn V3 có trang quản lý đơn; đơn LEGACY không có link (BE caf5003 không trả đơn LEGACY ở /v3/system-admin/survey-orders).
function OrderCell({ line }: { line: FinancialReportLine }) {
  const ref = shortOrderRef(line.orderNumber)
  return <div className="rv-order">
    <strong>
      <Tooltip title={`Mã đơn đầy đủ: ${line.orderNumber}`}>
        <Typography.Text className="rv-ref" copyable={{ text: line.orderNumber, tooltips: ['Sao chép mã đơn', 'Đã sao chép'] }} onClick={event => event.stopPropagation()}>
          {line.isLegacy ? ref : <Link to={`/system/survey-orders?orderId=${encodeURIComponent(line.orderId)}`} title="Mở đơn trong Quản lý đơn khảo sát">{ref}</Link>}
        </Typography.Text>
      </Tooltip>
    </strong>
    <span>{line.orderCreatedAt ? `Tạo ${vnDate(line.orderCreatedAt)}` : '—'}</span>
  </div>
}

const nonZero = (rows: StatementRow[]) => rows.filter(row => row.value !== 0)

function LineDetail({ line }: { line: FinancialReportLine }) {
  const pricing = orderPricingLines({ ...line, serviceCode: line.service })
  const travelDetail = line.distanceKm == null ? undefined : `${line.distanceKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`
  return <div className="rv-detail">
    <div><h3>Gói & đơn giá</h3>
      {line.serviceName ? <p>{line.serviceName}</p> : null}
      {pricing.length ? <Statement label="Gói và đơn giá" rows={[
        ...pricing.map(item => ({ key: item.label, label: item.label, detail: orderPricingText(item), value: item.subtotal ?? 0 })),
        ...(line.travelFee == null ? [] : [{ key: 'travel', label: 'Phí di chuyển', detail: travelDetail, value: line.travelFee }]),
      ]} /> : <p className="rv-muted">{line.isLegacy ? 'Đơn cũ, không có đơn giá V3.' : 'Chưa có đơn giá chốt.'}</p>}
    </div>
    <div><h3>Doanh thu trong kỳ</h3><Statement label="Doanh thu trong kỳ" rows={[
      { key: 'published', label: 'Giá trị dịch vụ công bố', value: line.publishedServiceValue },
      ...nonZero(revenueDeductions(line).map(row => ({ key: row.key, label: row.label, value: -row.value }))),
      { key: 'net', label: 'Doanh thu thuần', value: lineNetRevenue(line), kind: 'total' as const },
      ...nonZero([{ key: 'retention', label: 'Phí giữ lại do hủy đơn', detail: 'Tính vào lợi nhuận, không thuộc doanh thu', value: line.cancellationRetention }]),
    ]} /></div>
    <div><h3>Dòng tiền trong kỳ</h3><Statement label="Dòng tiền trong kỳ" rows={[
      { key: 'receipts', label: 'Tiền thực thu', value: line.cashReceipts },
      ...cashRefundRows(line).map(row => ({ key: row.key, label: row.label, value: -row.value })),
      { key: 'net', label: 'Dòng tiền thuần', value: lineNetCash(line), kind: 'total' as const },
    ]} /></div>
    <div><h3>Số dư</h3><Statement label="Số dư" rows={[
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
