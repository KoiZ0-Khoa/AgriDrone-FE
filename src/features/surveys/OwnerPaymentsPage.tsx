import { CopyReference, readableCode } from '../../components/RecordReference'
import { cancellationPreview, cancellationPreviewText, cancellationResultText } from './pricingWorkflow'
﻿import { ArrowLeftOutlined, CreditCardOutlined, ReloadOutlined } from '@ant-design/icons'
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Pagination, Select, Space, Table, Tag } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { useAuth } from '../auth/AuthContext'
import { ActionModal } from '../../management/ActionModal'
import { text, type Action } from '../../management/actions'
import { OwnerBalanceCheckout } from './OwnerBalanceCheckout'
import { OwnerAppointmentDialog, type OwnerAppointmentAction } from './OwnerAppointmentDialog'
import { cancelOwnerOrder, getOwnerOrder, getOwnerOrderFlights, getOwnerOrderInvoice, getOwnerOrders } from './ownerOrderApi'
import type { OwnerSurveyOrder } from './ownerOrderTypes'
import { canConfirmOwnerAppointment, canRescheduleOwnerAppointment, ownerGuid, ownerOrderStatusQuery, validOwnerVersion } from './ownerOrderWorkflow'
import { getPaymentHistory } from './paymentApi'
import { appointmentStatusColors, appointmentStatusLabels, orderStatusLabels } from './orderWorkflow'
import { SurveyMutationError } from './SurveyMutationError'
import { appointmentTitle, requestKindLabels } from './flightLabels'
import { OrderPaymentSummary } from './OrderPaymentSummary'
import { orderPricingLines, orderPricingText } from './orderPricing'
import { OrderFlightsPanel } from './OrderFlightsPanel'
import { SurveyPaymentPanel } from './SurveyPaymentPanel'
import { SurveyInvoiceLines } from './SurveyInvoiceLines'
import { v3OperationFor, type V3Operation } from './v3Workflow'
import { dateTime, splitDateTime, workflowError } from './workflow'
import { StatusNote } from '../../components/StatusNote'

// Ngày bay kèm khung giờ bắt đầu – kết thúc, hiển thị trên 2 dòng thay vì một chuỗi dài kèm giây.
const appointmentDateParts = (startAt: string, endAt: string) => {
  const start = splitDateTime(startAt), end = splitDateTime(endAt)
  return { date: start.date, time: `${start.time} – ${end.time}` }
}

// Gói (badge serviceCode + tên từ BE), loại khảo sát và đơn giá/trụ đã chốt của đơn.
function OrderService({ order }: { order: OwnerSurveyOrder }) {
  const lines = orderPricingLines(order)
  return <>
    <div><Tag>{order.serviceCode}</Tag>{order.serviceName}</div>
    {order.requestKind ? <div className="form-hint">{requestKindLabels[order.requestKind] ?? order.requestKind}</div> : null}
    {lines.map(item => <div key={item.label} className="form-hint">{lines.length > 1 ? `${item.label}: ` : ''}{orderPricingText(item, order.currency)}</div>)}
  </>
}

export function OwnerPaymentsPage() {
  const { session } = useAuth()
  const orderId = useParams().orderId?.toLowerCase()
  const returned = useLocation().pathname === '/survey-payments/return'
  if (session?.role !== 'OWNER' || !session.tenant) return <CommonState type="forbidden" description="Chỉ chủ đơn vị được xem thanh toán khảo sát." />
  if (orderId && !ownerGuid(orderId)) return <CommonState type="error" description="Liên kết đơn khảo sát không hợp lệ." />
  return orderId
    ? <OwnerOrderDetail key={session.tenant.id + ':' + orderId} token={session.accessToken} tenantId={session.tenant.id} orderId={orderId} />
    : <OwnerOrderList token={session.accessToken} tenantId={session.tenant.id} tenantName={session.tenant.name} returned={returned} />
}

function OwnerOrderList({ token, tenantId, tenantName, returned }: { token: string; tenantId: string; tenantName: string; returned: boolean }) {
  const [params, setParams] = useSearchParams()
  const rawPage = Number(params.get('page') ?? '1')
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1
  const rawStatus = params.get('status') ?? ''
  const status = Object.hasOwn(ownerOrderStatusQuery, rawStatus) ? rawStatus : ''
  const query = useQuery({ queryKey: ['owner-survey-orders', tenantId, page, status], queryFn: ({ signal }) => getOwnerOrders(token, page, status, signal), retry: false })
  function changePage(next: number) { const value = new URLSearchParams(params); value.set('page', String(next)); setParams(value) }
  return <>
    <section className="resource-page-heading"><div><span className="page-kicker">{tenantName}</span><h1>Đơn khảo sát & thanh toán</h1><p>Xem lịch hẹn, xác nhận thời gian và thanh toán dịch vụ.</p></div><Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button></section>
    {returned ? <StatusNote tone="neutral" title="Kiểm tra kết quả thanh toán" description="Chọn đơn vừa thanh toán để xem kết quả từ máy chủ. Nếu giao dịch đang xử lý, chờ hệ thống cập nhật trước khi thao tác tiếp." /> : null}
    <section className="resource-panel"><div className="workflow-toolbar"><Select aria-label="Trạng thái đơn khảo sát của Owner" value={status} onChange={value => { const next = new URLSearchParams(); if (value) next.set('status', value); next.set('page', '1'); setParams(next) }} options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.keys(ownerOrderStatusQuery).map(value => ({ value, label: orderStatusLabels[value] ?? value }))]} /></div>
      {query.isError ? <CommonState type="error" description={workflowError(query.error)} retry={() => query.refetch()} /> : <>
        <Table<OwnerSurveyOrder> className="owner-orders-table" rowKey="surveyOrderId" loading={query.isPending} dataSource={query.data?.items ?? []} pagination={false} scroll={{ x: 1150 }} locale={{ emptyText: 'Chưa có đơn khảo sát phù hợp.' }} columns={[
          { title: 'Nông trại', width: 190, render: (_, order) => <><strong>{order.farmName}</strong>{readableCode(order.orderNumber) ? <div className="form-hint">{readableCode(order.orderNumber)}</div> : null}</> },
          { title: 'Gói & loại khảo sát', width: 240, render: (_, order) => <OrderService order={order} /> },
          { title: 'Số lần bay', width: 100, render: (_, order) => order.flightCount == null ? '—' : <>{order.flightCount} lượt{order.flightCount ? <div className="form-hint">{order.completedFlightCount ?? 0} đạt</div> : null}</> },
          { title: 'Thanh toán', width: 180, render: (_, order) => <OrderPaymentSummary order={order} /> },
          { title: 'Trạng thái', width: 160, render: (_, order) => <Tag>{orderStatusLabels[order.status] ?? order.status}</Tag> },
          { title: 'Lịch hiện tại', width: 160, render: (_, order) => order.currentAppointment ? <>{dateTime(order.currentAppointment.startAt)}<div className="form-hint">{appointmentStatusLabels[order.currentAppointment.status] ?? order.currentAppointment.status}</div></> : order.status === 'AWAITING_APPOINTMENT' ? 'Chờ Manager đề xuất' : <span className="form-hint">—</span> },
          { title: 'Thao tác', render: (_, order) => <Link className="workflow-detail-link" to={'/survey-payments/' + encodeURIComponent(order.surveyOrderId)}>Xem đơn & thanh toán →</Link> },
        ]} />
        <Pagination current={page} pageSize={20} total={query.data?.totalCount ?? 0} showSizeChanger={false} onChange={changePage} />
      </>}
    </section>
  </>
}

function OwnerOrderDetail({ token, tenantId, orderId }: { token: string; tenantId: string; orderId: string }) {
  const client = useQueryClient()
  const writes = useIsMutating({ mutationKey: ['owner-order-write', tenantId, orderId] })
  const [action, setAction] = useState<OwnerAppointmentAction | null>(null)
  const [notice, setNotice] = useState('')
  const [cancelAction, setCancelAction] = useState<Action | null>(null)
  const query = useQuery({ queryKey: ['owner-survey-order', tenantId, orderId], queryFn: ({ signal }) => getOwnerOrder(token, orderId, signal), retry: false,
    refetchOnWindowFocus: writes === 0, refetchInterval: value => writes === 0 && value.state.data && !['COMPLETED', 'CANCELLED'].includes(value.state.data.status) ? 10000 : false })
  const invoiceKey = ['owner-survey-invoice', tenantId, orderId] as const
  const canViewInvoice = query.data?.status === 'AWAITING_SETTLEMENT' || query.data?.status === 'COMPLETED'
  const invoice = useQuery({ queryKey: invoiceKey, queryFn: ({ signal }) => getOwnerOrderInvoice(token, orderId, signal),
    enabled: canViewInvoice && !query.isError, retry: false })
  const history = useQuery({ queryKey: ['owner-payment-history', tenantId, orderId], queryFn: ({ signal }) => getPaymentHistory(token, orderId, signal), retry: false,
    enabled: !!query.data && !query.isError, refetchOnWindowFocus: writes === 0,
    refetchInterval: value => writes === 0 && value.state.data?.payments.some(item => ['PENDING', 'PROCESSING'].includes(item.status)) ? 10000 : false })
  const flightsKey = ['owner-survey-flights', tenantId, orderId] as const
  const flights = useQuery({ queryKey: flightsKey, queryFn: ({ signal }) => getOwnerOrderFlights(token, orderId, signal), retry: false,
    enabled: !!query.data && !query.isError, refetchOnWindowFocus: writes === 0,
    refetchInterval: () => writes === 0 && query.data && !['COMPLETED', 'CANCELLED'].includes(query.data.status) ? 10000 : false })
  const refetchOrder = query.refetch
  const refreshOrder = useCallback(async () => {
    await refetchOrder()
    await client.invalidateQueries({ queryKey: ['owner-survey-orders', tenantId] })
  }, [client, refetchOrder, tenantId])
  useEffect(() => { if (history.dataUpdatedAt) void refreshOrder() }, [history.dataUpdatedAt, refreshOrder])
  async function refresh() { setAction(null); await Promise.all([refreshOrder(), history.refetch()]); await Promise.all([client.invalidateQueries({ queryKey: invoiceKey }), client.invalidateQueries({ queryKey: flightsKey })]) }
  const back = <Link className="back-link" to="/survey-payments"><ArrowLeftOutlined /> Đơn khảo sát & thanh toán</Link>
  if (query.isPending) return <>{back}<CommonState type="loading" title="Đang tải đơn khảo sát" /></>
  if (!query.data) return <>{back}<SurveyMutationError error={query.error} /><Button onClick={() => { void query.refetch() }}>Tải lại đơn</Button></>
  const order = query.data, appointment = order.currentAppointment
  const waitingAppointment = ['AWAITING_APPOINTMENT', 'AWAITING_DEPOSIT', 'READY_FOR_CAPTURE'].includes(order.status)
  const busy = query.isFetching || query.isError || writes > 0
  const canCancel = appointment?.purpose !== 'DISEASE_CAPTURE' && validOwnerVersion(order.orderVersion) && ['AWAITING_APPOINTMENT', 'AWAITING_DEPOSIT', 'READY_FOR_CAPTURE'].includes(order.status)
  function askToCancel() {
    let operation: V3Operation | null = null
    let successText = 'Đã hủy đơn khảo sát'
    // Khách hủy trước hạn: giữ 30% phí sàn, hoàn phí di chuyển T(d). Đơn cũ không có phần sàn thì giữ toàn bộ cọc.
    const preview = cancellationPreview('CUSTOMER_BEFORE_CAPTURE', order)
    setCancelAction({
      title: 'Hủy đơn khảo sát',
      description: 'Đơn sẽ chuyển sang Đã hủy. ' + cancellationPreviewText(preview, order.currency ?? 'VND')
        + (preview.refund > 0 ? ' Khoản hoàn được chuyển khoản sau khi System Admin xử lý.' : ''),
      danger: true,
      fields: [{ key: 'reason', label: 'Lý do hủy', kind: 'multiline', max: 500 }],
      run: async values => {
        const body = { expectedOrderVersion: order.orderVersion, reasonCode: 'CUSTOMER_BEFORE_CAPTURE', reasonDescription: text(values, 'reason') }
        operation = await v3OperationFor(operation, body)
        const { operationId, payloadFingerprint } = operation
        const result = await cancelOwnerOrder(token, orderId, { ...body, operationId, payloadFingerprint })
        if (result.requestId && !result.success) throw new Error('Đơn vừa chuyển sang bước bay nên không hủy trực tiếp được. Hệ thống đã ghi nhận yêu cầu hủy để System Admin xem xét.')
        if (!result.success || result.orderId.toLowerCase() !== orderId) throw new Error('Chưa xác nhận được kết quả hủy. Hãy tải lại đơn khảo sát.')
        successText = cancellationResultText(result, order.currency ?? 'VND')
        setNotice(successText)
      },
      after: refresh,
      get success() { return successText },
    })
  }
  return <>{back}
    <section className="resource-page-heading"><div><span className="page-kicker">Đơn khảo sát & thanh toán</span><h1>{order.farmName}</h1><p>{orderStatusLabels[order.status] ?? order.status}</p><OrderHeaderMeta order={order} /><CopyReference value={order.orderNumber} label="Sao chép mã đơn" /></div><Button icon={<ReloadOutlined />} disabled={writes > 0 || !!action} loading={query.isFetching} onClick={() => { void refresh() }}>Tải lại</Button></section>
    {notice ? <StatusNote tone="success" title={notice} /> : null}
    <SurveyMutationError error={query.isError ? query.error : null} />
    {order.status === 'COMPLETED' ? <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><strong>Kết quả khảo sát</strong>
        <Link className="workflow-detail-link" to={`/survey-payments/${encodeURIComponent(orderId)}/result`}>Xem kết quả đã phát hành →</Link>
      </div>
    </section> : null}
    {!validOwnerVersion(order.orderVersion) ? <Alert className="workflow-notice" showIcon type="warning" title="Thông tin đơn chưa đầy đủ. Tải lại trước khi xác nhận lịch hoặc thanh toán." /> : null}
    <section className="resource-panel"><div className="resource-panel-heading"><div><strong>{appointmentTitle(appointment)}</strong><span>{appointment?.purpose === 'DISEASE_CAPTURE' ? 'Manager đã xác nhận lịch bay bệnh' : appointment ? 'Manager đề xuất, bạn xác nhận' : waitingAppointment ? 'Chờ Manager đề xuất lịch' : 'Không có lịch bay đang mở'}</span></div>{appointment ? <Tag color={appointmentStatusColors[appointment.status]}>{appointmentStatusLabels[appointment.status] ?? appointment.status}</Tag> : null}</div>
      {appointment ? <><div className="appointment-schedule"><strong>{appointmentDateParts(appointment.startAt, appointment.endAt).date}</strong><span>{appointmentDateParts(appointment.startAt, appointment.endAt).time}</span></div>
        <Space wrap>{canConfirmOwnerAppointment(order) ? <Button type="primary" disabled={busy || !!action} onClick={() => { setNotice(''); setAction({ kind: 'confirm', snapshot: order }) }}>Xác nhận lịch</Button> : null}
          {canRescheduleOwnerAppointment(order) ? <Button disabled={busy || !!action} onClick={() => { setNotice(''); setAction({ kind: 'reschedule', snapshot: order }) }}>Yêu cầu đổi lịch</Button> : null}
        </Space>
        {appointment.status === 'PROPOSED' && Date.parse(appointment.endAt) <= Date.now() ? <p className="form-hint">Lịch hẹn đã hết thời gian xác nhận. Hãy yêu cầu Manager đề xuất lại.</p> : null}
        {appointment.status === 'RESCHEDULE_REQUESTED' ? <p className="form-hint">Lịch đang chờ đổi (bạn đã yêu cầu đổi lịch). Chờ Manager đề xuất thời gian mới.</p> : null}
      </> : waitingAppointment ? <p>Chờ Manager đề xuất lịch bay. Lịch chỉ chính thức khi bạn xác nhận.</p> : <p className="form-hint">Đơn đã qua bước bay. Xem các lần bay bên dưới.</p>}
    </section>
    <OrderFlightsPanel flights={flights.data} loading={flights.isPending} error={flights.isError ? flights.error : null} flightCount={order.flightCount} completedFlightCount={order.completedFlightCount} />
    <div className="workflow-section"><SurveyPaymentPanel order={order} history={history} refreshOrder={refreshOrder} disabled={busy || !!action || !!cancelAction} /></div>
    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Hóa đơn khảo sát</strong></div><CreditCardOutlined aria-hidden="true" /></div>
      {canViewInvoice && invoice.isError ? <SurveyMutationError error={invoice.error} />
        : canViewInvoice && invoice.data ? <><SurveyInvoiceLines invoice={invoice.data} />
          <OwnerBalanceCheckout token={token} tenantId={tenantId} order={order} invoice={invoice.data} history={history.isError ? undefined : history.data}
            disabled={busy || !!action || !!cancelAction || invoice.isFetching} refresh={refresh} />
        </>
        : canViewInvoice && invoice.isFetching ? <p>Đang tải hóa đơn…</p>
        : <p className="form-hint">Hóa đơn được hiển thị sau khi chốt kết quả khảo sát.</p>}
    </section>
    {canCancel ? <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Hủy đơn khảo sát</strong></div>
        <Button danger disabled={busy || !!action || !!cancelAction} onClick={askToCancel}>Hủy đơn</Button>
      </div>
    </section> : null}
    {cancelAction ? <ActionModal action={cancelAction} close={() => setCancelAction(null)} /> : null}
    {action ? <OwnerAppointmentDialog token={token} tenantId={tenantId} action={action} current={order} disabled={query.isFetching || query.isError} close={() => { setAction(null); void refresh() }} done={async () => {
      setNotice(action.kind === 'confirm' ? 'Đã xác nhận lịch bay. Trả cọc nếu còn thiếu; khoản còn lại được chốt sau khi duyệt kết quả.' : 'Đã gửi yêu cầu đổi lịch. Chờ Manager đề xuất lại.')
      setAction(null); await refresh()
    }} /> : null}
  </>
}

// Dòng tóm tắt dưới tên nông trại: gói, loại khảo sát, số lượt bay, đơn giá chốt.
function OrderHeaderMeta({ order }: { order: OwnerSurveyOrder }) {
  const lines = orderPricingLines(order)
  const prices = lines.map(item => (lines.length > 1 ? `${item.label} ` : '') + orderPricingText(item, order.currency))
  const parts = [
    order.requestKind ? requestKindLabels[order.requestKind] ?? order.requestKind : null,
    order.flightCount == null ? null : `${order.flightCount} lượt bay`,
    ...prices,
  ].filter(Boolean)
  return <div className="order-meta-line"><Tag>{order.serviceCode}</Tag><strong>{order.serviceName}</strong>{parts.map(part => <span key={part}>{part}</span>)}</div>
}
