import { SearchOutlined } from '@ant-design/icons'
import { Input, Segmented, Table, Tag, Tooltip, Typography } from 'antd'
import type { TableColumnsType as ColumnsType } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { readableCode } from '../../components/RecordReference'
import { orderPricingLines, orderPricingText } from '../surveys/orderPricing'
import { CardHead, Money, Statement } from './reportParts'
import type { StatementRow } from './reportParts'
import type { FinancialReportLine } from './revenueTypes'
import { cashRefundRows, lineHasActivity, lineMatchesQuery, lineNetCash, lineNetRevenue, reportLineStatus, reportRequestKindLabel, revenueCount, revenueDeductions, shortOrderRef, vnDate } from './revenueWorkflow'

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

export function RevenueOrderLines({ lines, view, onViewChange }: { lines: FinancialReportLine[]; view: LineView; onViewChange: (view: LineView) => void }) {
  const [search, setSearch] = useState('')
  const count = (key: LineView) => lines.filter(viewMatches[key]).length
  const shownView = view === 'all' || count(view) > 0 ? view : 'all'
  // Đơn mới nhất lên đầu; BE trả theo mã đơn vốn là chuỗi sinh tự động.
  const visible = lines.filter(line => viewMatches[shownView](line) && lineMatchesQuery(line, search))
    .sort((a, b) => (b.orderCreatedAt ?? '').localeCompare(a.orderCreatedAt ?? ''))
  const views = (Object.keys(viewLabels) as LineView[]).filter(key => key === 'all' || count(key) > 0)
    .map(key => ({ value: key, label: <span className="rv-view">{viewLabels[key]}<b>{revenueCount(count(key))}</b></span> }))

  const money = (title: string, value: (line: FinancialReportLine) => number, width: number, emphasis = false): ColumnsType<FinancialReportLine>[number] => ({
    title, key: title, align: 'right', width, className: emphasis ? 'rv-money-emphasis' : undefined,
    sorter: (a, b) => value(a) - value(b), render: (_, line) => <Money value={value(line)} muteZero />,
  })
  const columns: ColumnsType<FinancialReportLine> = [
    { title: 'Mã đơn', key: 'order', width: 125, sorter: (a, b) => a.orderNumber.localeCompare(b.orderNumber, 'vi'), render: (_, line) => <OrderCell line={line} /> },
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
    money('Doanh thu thuần', lineNetRevenue, 135, true),
    money('Dòng tiền thuần', lineNetCash, 135),
    { title: 'Số dư', key: 'balances', align: 'right', width: 125, sorter: (a, b) => a.outstandingBalance - b.outstandingBalance, render: (_, line) => {
      const balances = ([['phải thu', line.outstandingBalance], ['giữ cọc', line.depositsHeld], ['phải hoàn', line.refundPayable + line.refundableExcess]] as const).filter(([, value]) => value !== 0)
      return balances.length ? <div className="rv-line-balances">{balances.map(([label, value]) => <span key={label}><Money value={value} /><small>{label}</small></span>)}</div> : <span className="rv-muted">—</span>
    } },
  ]

  return <section className="rv-card rv-lines" id="chi-tiet-don" aria-label="Chi tiết theo đơn">
    <CardHead title="Chi tiết theo đơn" subtitle="Đơn có công bố, thu, hoàn hoặc còn số dư trong kỳ. Mở rộng một dòng để xem đơn giá và từng khoản thu, hoàn." />
    <div className="rv-lines-toolbar">
      <div className="rv-scroll-x"><Segmented<LineView> aria-label="Lọc đơn" value={shownView} onChange={onViewChange} options={views} /></div>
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
