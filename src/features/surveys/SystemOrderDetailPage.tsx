import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { CancellationRefundsPanel } from './CancellationRefundsPanel'
import { OrderPricingBreakdown } from './OrderPricingBreakdown'
import { useQuery } from '@tanstack/react-query'
import { Button, Space, Tag } from 'antd'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { CopyReference, readableCode } from '../../components/RecordReference'
import { ActionModal } from '../../management/ActionModal'
import type { Action } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { readAuthUserId } from '../auth/authStorage'
import { appointmentTitle, requestKindLabels } from './flightLabels'
import { OrderFlightsPanel } from './OrderFlightsPanel'
import { orderPricingLines, orderPricingText } from './orderPricing'
import { appointmentStatusLabels, orderStatusLabels } from './orderWorkflow'
import { ownerGuid } from './ownerOrderWorkflow'
import { PaymentHistoryTable } from './PaymentHistoryTable'
import { money } from './paymentWorkflow'
import { SurveyInvoiceLines } from './SurveyInvoiceLines'
import { SurveyMutationError } from './SurveyMutationError'
import { canCancelSystemOrder, systemOrderCancellationAction } from './systemOrderActions'
import { getSystemOrder, getSystemOrderInvoice, getSystemOrderPayments } from './systemOrderApi'
import type { SystemOrderDetail } from './systemOrderTypes'
import { AdminOrderManagerAndDeadlinePanel } from './AdminOrderManagerAndDeadlinePanel'
import { AdminOrderFieldCheckinPanel } from './FieldCheckinEvidencePanel'
import { appointmentScheduleLabel, dateTime } from './workflow'

const listLink = (key: string, value: string) => `/system/survey-orders?${new URLSearchParams({ [key]: value })}`

// /system/survey-orders/:orderId — chi tiết một đơn V3 cho System Admin (BE caf5003): thông tin đơn, Manager phụ trách,
// lịch bay, các lượt bay, đơn giá chốt, hóa đơn và lịch sử giao dịch. Chỉ đọc, trừ thao tác Hủy đơn sẵn có.
export function SystemOrderDetailPage() {
  const token = useAuth().session!.accessToken
  const orderId = useParams().orderId?.toLowerCase() ?? ''
  const back = <Link className="back-link" to="/system/survey-orders"><ArrowLeftOutlined /> Đơn khảo sát</Link>
  if (!ownerGuid(orderId)) return <>{back}<CommonState type="error" description="Liên kết đơn khảo sát không hợp lệ." /></>
  return <OrderDetail key={orderId} token={token} orderId={orderId} back={back} />
}

function OrderDetail({ token, orderId, back }: { token: string; orderId: string; back: ReactNode }) {
  const requesterId = readAuthUserId(token)
  const [action, setAction] = useState<Action | null>(null)
  const query = useQuery({ queryKey: ['system-survey-order', orderId], queryFn: ({ signal }) => getSystemOrder(token, orderId, signal), retry: false })
  const payments = useQuery({ queryKey: ['system-survey-order-payments', orderId], queryFn: ({ signal }) => getSystemOrderPayments(token, orderId, signal), retry: false, enabled: !!query.data })
  const invoice = useQuery({ queryKey: ['system-survey-order-invoice', orderId], queryFn: ({ signal }) => getSystemOrderInvoice(token, orderId, signal), retry: false, enabled: !!query.data })
  const refreshing = query.isFetching || payments.isFetching || invoice.isFetching
  const refresh = () => { void Promise.all([query.refetch(), payments.refetch(), invoice.refetch()]) }
  if (query.isPending) return <>{back}<CommonState type="loading" title="Đang tải đơn khảo sát" /></>
  if (!query.data) return <>{back}<SurveyMutationError error={query.error} /><Button onClick={refresh}>Tải lại đơn</Button></>
  const order = query.data
  return <>{back}
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Đơn khảo sát · {order.tenantName}</span>
        <h1>{order.farmName}</h1>
        <p><Tag>{orderStatusLabels[order.status] ?? order.status}</Tag></p>
        <div className="order-meta-line"><Tag>{order.serviceCode === 'COMBO' ? 'Bản đồ & sàng lọc bệnh' : order.serviceCode === 'MAP' ? 'Bản đồ & đếm trụ' : order.serviceCode}</Tag><strong>{order.serviceName}</strong>
          {order.requestKind ? <span>{requestKindLabels[order.requestKind] ?? order.requestKind}</span> : null}
          <span>{order.flightCount} lượt bay</span>
        </div>
        <CopyReference value={order.orderNumber} label="Sao chép mã đơn" />
      </div>
      <Space wrap>
        {requesterId && canCancelSystemOrder(order) ? <Button danger onClick={() => setAction(systemOrderCancellationAction(token, requesterId, order))}>Hủy đơn</Button> : null}
        <Button icon={<ReloadOutlined />} loading={refreshing} onClick={refresh}>Tải lại</Button>
      </Space>
    </section>
    <SurveyMutationError error={query.isError ? query.error : null} />

    <section className="resource-panel">
      <div className="resource-panel-heading"><div><strong>Thông tin đơn</strong></div></div>
      <dl className="detail-list">
        <div><dt>Đơn vị</dt><dd><Link to={listLink('tenantId', order.tenantId)}>{order.tenantName}</Link></dd></div>
        <div><dt>Nông trại</dt><dd><Link to={listLink('farmId', order.farmId)}>{order.farmName}</Link>{readableCode(order.farmCode) ? <span className="inline-muted"> · {readableCode(order.farmCode)}</span> : null}</dd></div>
        <div><dt>Quản lý vận hành phụ trách</dt><dd>{order.assignedManagerName ?? (order.assignedManagerProfileId ? 'Đã phân công' : 'Chưa phân công')}</dd></div>
        <div><dt>Tạo lúc</dt><dd>{dateTime(order.createdAt)}</dd></div>
        <div><dt>Cập nhật</dt><dd>{dateTime(order.updatedAt)}</dd></div>
      </dl>
    </section>

    <AdminOrderManagerAndDeadlinePanel token={token} order={order} onChanged={refresh} />

    <PricingSection order={order} />

    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>{order.currentAppointment ? appointmentTitle(order.currentAppointment) : 'Lịch bay'}</strong></div>
        {order.currentAppointment ? <Tag>{appointmentStatusLabels[order.currentAppointment.status] ?? order.currentAppointment.status}</Tag> : null}</div>
      {order.currentAppointment
        ? <dl className="detail-list"><div><dt>Ngày bay</dt><dd>{appointmentScheduleLabel(null, null, null, order.currentAppointment.startAt, order.currentAppointment.endAt)}</dd></div></dl>
        : <p className="form-hint">Không có lịch bay đang mở.</p>}
    </section>

    <OrderFlightsPanel flights={order.flights} flightCount={order.flightCount} completedFlightCount={order.completedFlightCount} />

    <AdminOrderFieldCheckinPanel token={token} order={order} />

    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Hóa đơn khảo sát</strong></div></div>
      {invoice.isError ? <SurveyMutationError error={invoice.error} />
        : invoice.isPending ? <p>Đang tải hóa đơn…</p>
        : invoice.data ? <SurveyInvoiceLines invoice={invoice.data} />
        : <p className="form-hint">Đơn chưa chốt hóa đơn.</p>}
    </section>

    <CancellationRefundsPanel token={token} orderId={order.surveyOrderId} orderNumber={order.orderNumber} cancelled={order.status === 'CANCELLED'} />
    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Lịch sử thanh toán</strong></div>
        <Link className="workflow-detail-link" to={'/system/survey-orders/quality-refunds/' + encodeURIComponent(order.surveyOrderId)}>Hồ sơ báo sai và hoàn tiền →</Link></div>
      {payments.isError ? <SurveyMutationError error={payments.error} /> : null}
      <PaymentHistoryTable payments={payments.data?.payments ?? []} loading={payments.isPending} failed={payments.isError} />
    </section>
    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}
  </>
}

// Đơn giá chốt từng phần, tiền cọc và tình hình thanh toán (cùng quy tắc paid/due với hóa đơn).
function PricingSection({ order }: { order: SystemOrderDetail }) {
  const lines = orderPricingLines(order)
  return <section className="resource-panel workflow-section">
    <div className="resource-panel-heading"><div><strong>Đơn giá & thanh toán</strong><span>Đơn giá đã chốt khi đặt đơn</span></div></div>
    <dl className="detail-list is-ledger">
      {lines.length ? lines.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{orderPricingText(item, order.currency)}{item.subtotal != null ? <> = <strong>{money(item.subtotal, order.currency)}</strong></> : null}</dd></div>)
        : <div><dt>Đơn giá</dt><dd className="form-hint">Chưa có đơn giá chốt</dd></div>}
      <div><dt>Tiền cọc</dt><dd>{order.depositAmount != null ? money(order.depositAmount, order.currency) : '—'}</dd></div>
      <div><dt>Tổng hóa đơn</dt><dd>{order.invoiceTotalAmount != null ? money(order.invoiceTotalAmount, order.currency) : 'Chưa chốt hóa đơn'}</dd></div>
      <div><dt>Đã thanh toán</dt><dd>{money(order.paidAmount, order.currency)}</dd></div>
      {order.dueAmount != null ? <div><dt>Còn lại</dt><dd>{order.dueAmount ? <strong>{money(order.dueAmount, order.currency)}</strong> : <Tag color="green">Đã thanh toán đủ</Tag>}</dd></div> : null}
    </dl>
    <OrderPricingBreakdown order={order} title="Tiền cọc & phí di chuyển đã chốt" />
  </section>
}
