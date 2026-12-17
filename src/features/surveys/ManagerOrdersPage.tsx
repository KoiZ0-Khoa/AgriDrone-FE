import { CopyReference, readableCode } from '../../components/RecordReference'
import { ArrowLeftOutlined, CopyOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Input, Pagination, Select, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { StatusNote, type StatusTone } from '../../components/StatusNote'

// Chấm màu của dòng trạng thái theo bước đơn: đang chờ người khác / đang chạy / còn lại là trung tính.
const stageTone = (status: string): StatusTone =>
  status.startsWith('AWAITING_') ? 'waiting' : status === 'CAPTURING' || status === 'PROCESSING' ? 'progress' : 'neutral'
import { useAuth } from '../auth/AuthContext'
import { getMapVersions } from '../baseMaps/api'
import { mapState } from '../baseMaps/workflow'
import { DiseaseCaptureScheduleModal } from './DiseaseCaptureScheduleModal'
import { ManagerQualityRefundPanel } from './ManagerQualityRefundPanel'
import { ManagerOrderAssignmentPanel } from './ManagerOrderAssignmentPanel'
import { assignmentColor, assignmentStatusLabel } from './managerDeadlineWorkflow'
import { getAssignedOrder, getAssignedOrders, getOrderScope } from './orderApi'
import type { Appointment, AssignedOrder } from './orderTypes'
import { appointmentStatusLabels, orderStageNotices, matchingOrderSnapshot, orderStatusLabels, canOpenHealthReview, canPrepareCaptureAfterAttempts, canProposeCaptureAppointment, capturePreparationWindow } from './orderWorkflow'
import { appointmentScheduleLabel, appointmentWindowLabel, dateTime, workflowError } from './workflow'
import { AppointmentModal, BoundaryVerificationModal, QualityReflightModal } from './OrderActionModals'
import { PrepareCaptureAttemptModal } from './PrepareCaptureAttemptModal'
import { CaptureAttemptHistory } from './CaptureAttemptHistory'
import type { PrepareCaptureAttemptResult, QualityReflightResult } from './v3Types'
import { getCaptureAttempts } from './v3Api'
import { canCreateQualityReflight, isActiveCaptureAttempt, v3ServiceKind } from './v3Workflow'
import { BoundaryCapturePanel } from './BoundaryCapturePanel'
import { OrthophotoCornersModal } from './BaselineModals'
import { findMissionsBySurveyOrder } from '../missions/missionApi'
import { PrepareMissionModal } from '../missions/PrepareMissionModal'
import { missionPurposeFor, missionPurposeLabels, missionStatusLabel } from '../missions/missionWorkflow'

export function ManagerOrdersPage() {
  const token = useAuth().session!.accessToken
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const query = useQuery({ queryKey: ['manager-orders', page, status], queryFn: ({ signal }) => getAssignedOrders(token, page, status, signal), refetchOnWindowFocus: true, refetchInterval: 10000 })
  const keyword = search.trim().toLocaleLowerCase('vi-VN')
  const visibleItems = (query.data?.items ?? []).filter(order => {
    if (!keyword) return true
    return [order.farmName, order.farmCode, order.orderNumber, order.surveyServiceName]
      .filter(Boolean)
      .some(value => value.toLocaleLowerCase('vi-VN').includes(keyword))
  })
  return <>
    <section className="resource-page-heading"><div><span className="page-kicker">Công việc khảo sát</span><h1>Đơn khảo sát được giao</h1><p>Theo dõi công việc tại các nông trại bạn đang phụ trách.</p></div><Button icon={<ReloadOutlined />} onClick={() => { void query.refetch() }}>Tải lại</Button></section>
    <section className="resource-panel"><div className="workflow-toolbar">
      <Input.Search aria-label="Tìm đơn khảo sát" placeholder="Tìm tên nông trại, mã đơn hoặc dịch vụ…" allowClear value={search} onChange={event => setSearch(event.target.value)} style={{ maxWidth: 320 }} />
      <Select aria-label="Trạng thái đơn khảo sát" value={status} onChange={value => { setPage(1); setStatus(value) }} options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(orderStatusLabels).map(([value, label]) => ({ value, label }))]} />
    </div>
      {query.isError ? <CommonState type="error" description={workflowError(query.error)} retry={() => query.refetch()} /> : <>
        <Table<AssignedOrder> className="manager-orders-table" rowKey="surveyOrderId" loading={query.isPending} dataSource={visibleItems} pagination={false} scroll={{ x: 1050 }} locale={{ emptyText: keyword ? 'Không tìm thấy đơn khớp từ khóa.' : 'Chưa có đơn khảo sát phù hợp.' }} columns={[
          { title: 'Nông trại', render: (_, order) => <><strong>{order.farmName}</strong>{readableCode(order.farmCode) ? <div className="form-hint">{readableCode(order.farmCode)}</div> : null}{readableCode(order.orderNumber) ? <div className="form-hint">{readableCode(order.orderNumber)}</div> : null}</> },
          { title: 'Dịch vụ', dataIndex: 'surveyServiceName' },
          { title: 'Trạng thái', render: (_, order) => <Space orientation="vertical" size={4}><Tag>{orderStatusLabels[order.status] ?? order.status}</Tag>{order.assignmentStatus ? <Tag color={assignmentColor(order.assignmentStatus)}>{assignmentStatusLabel(order.assignmentStatus)}</Tag> : null}{order.currentAppointmentStatus === 'RESCHEDULE_REQUESTED' ? <Tag color="orange">Cần đề xuất lịch mới</Tag> : null}</Space> },
          { title: 'Hạn bay', render: (_, order) => <>
            <div>{order.currentFlightDeadlineAt ? dateTime(order.currentFlightDeadlineAt) : '—'}</div>
            {order.isDeadlineOverdue && order.assignmentStatus !== 'CHECKED_OUT' ? <Tag color="red">Quá hạn</Tag> : null}
            {order.canCheckout ? <Tag color="green">Sẵn sàng giải phóng lịch</Tag> : null}
          </> },
          { title: 'Ngày tạo', render: (_, order) => dateTime(order.createdAt) },
          { title: 'Thao tác', render: (_, order) => <Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(order.surveyOrderId)}`}>Xem công việc →</Link> },
        ]} />
        <Pagination current={page} pageSize={20} total={query.data?.totalCount ?? 0} showSizeChanger={false} onChange={setPage} />
      </>}
    </section>
  </>
}

export function ManagerOrderDetailPage() {
  const { message } = App.useApp()
  const session = useAuth().session!
  const token = session.accessToken
  const { orderId = '' } = useParams()
  const client = useQueryClient()
  const [action, setAction] = useState<'appointment' | 'reflight' | 'boundary' | 'corners' | 'prepare-mission' | 'prepare-capture' | 'schedule-disease' | 'reschedule-disease' | null>(null)
  const [appointment, setAppointment] = useState<Appointment | null>(null)
  const [prepared, setPrepared] = useState<(PrepareCaptureAttemptResult & { orderId: string }) | null>(null)
  const [diseaseSchedule, setDiseaseSchedule] = useState<(PrepareCaptureAttemptResult & { orderId: string; rescheduled: boolean }) | null>(null)
  const [reflight, setReflight] = useState<(QualityReflightResult & { orderId: string; disease: boolean }) | null>(null)
  const context = useQuery({ queryKey: ['manager-order-context', orderId], queryFn: ({ signal }) => getAssignedOrder(token, orderId, signal), retry: false, refetchOnWindowFocus: action === null, refetchInterval: value => action === null && value.state.data && !['COMPLETED', 'CANCELLED'].includes(value.state.data.status) ? 10000 : false })
  const query = useQuery({ queryKey: ['manager-order-scope', orderId], queryFn: ({ signal }) => getOrderScope(token, orderId, signal), retry: false, refetchOnWindowFocus: action === null, refetchInterval: value => action === null && value.state.data && !['COMPLETED', 'CANCELLED'].includes(value.state.data.orderStatus) ? 10000 : false })
  const v3Order = v3ServiceKind(context.data?.surveyServiceCode) !== null
  const attempts = useQuery({ queryKey: ['capture-attempts', orderId], queryFn: ({ signal }) => getCaptureAttempts(token, orderId, signal), enabled: v3Order, retry: false })
  const comboOrder = v3ServiceKind(context.data?.surveyServiceCode) === 'COMBO'
  const diseaseAttempts = attempts.data?.filter(item => !!item.mappingSourceAttemptId) ?? []
  const canLookUpMapping = comboOrder && context.data?.status === 'PROCESSING' && attempts.isSuccess && diseaseAttempts.length === 0
  const mappingVersions = useQuery({
    queryKey: ['combo-mapping-versions', context.data?.farmId, orderId, context.data?.orderVersion],
    queryFn: ({ signal }) => getMapVersions(token, context.data!.farmId, false, signal),
    enabled: canLookUpMapping, retry: false, refetchOnWindowFocus: false,
  })
  const missionsQuery = useQuery({ queryKey: ['order-missions', context.data?.farmId, orderId], queryFn: ({ signal }) => findMissionsBySurveyOrder(token, context.data!.farmId, orderId, signal), enabled: Boolean(context.data) && !v3Order })
  async function refresh() { await Promise.all([client.invalidateQueries({ queryKey: ['manager-order-context', orderId] }), client.invalidateQueries({ queryKey: ['manager-order-scope', orderId] }), client.invalidateQueries({ queryKey: ['manager-orders'] }), client.invalidateQueries({ queryKey: ['capture-attempts', orderId] }), client.invalidateQueries({ queryKey: ['combo-mapping-versions', context.data?.farmId, orderId] })]) }
  const back = <Link className="back-link" to="/manager/orders"><ArrowLeftOutlined /> Đơn khảo sát được giao</Link>
  if (query.isPending || context.isPending) return <>{back}<CommonState type="loading" /></>
  if (query.isError || context.isError) return <>{back}<CommonState type="error" description={workflowError(query.error ?? context.error)} retry={refresh} /></>
  if (!context.data) return <>{back}<CommonState type="forbidden" description="Đơn không còn thuộc các nông trại bạn đang được phân công." /></>
  const scope = query.data, order = context.data
  const consistent = matchingOrderSnapshot(order, scope)
  const stage = consistent ? orderStageNotices[scope.orderStatus] : undefined
  const busy = query.isFetching || context.isFetching
  const rescheduleRequested = order.currentAppointmentStatus === 'RESCHEDULE_REQUESTED'
  const canPropose = canProposeCaptureAppointment(order, scope)
  const diseaseAppointment = order.currentAppointmentPurpose === 'DISEASE_CAPTURE'
  const plannedDisease = diseaseAttempts.find(item => item.status === 'PLANNED' && item.missionId)
  const canScheduleDisease = consistent && canLookUpMapping && mappingVersions.isSuccess &&
    mappingVersions.data.some(map => map.sourceSurveyOrderId === orderId && mapState(map.status) === 'INTERNALAPPROVED' &&
      attempts.data?.some(item => item.status === 'PROCESSING' && !!item.missionId && item.missionId === map.sourceMissionId))
  const canRescheduleDisease = consistent && comboOrder && diseaseAppointment && scope.orderStatus === 'READY_FOR_CAPTURE' &&
    order.currentAppointmentStatus === 'CONFIRMED' && attempts.isSuccess && !!plannedDisease
  const canReflight = consistent && v3Order && attempts.isSuccess && canCreateQualityReflight(scope.orderStatus, attempts.data)
  const preparingCapture = consistent && v3Order && scope.orderStatus === 'READY_FOR_CAPTURE' && attempts.isSuccess && canPrepareCaptureAfterAttempts(attempts.data)
  const captureWindow = preparingCapture ? capturePreparationWindow(order, scope, attempts.data) : null
  const missionPurpose = consistent && !v3Order ? missionPurposeFor(order, scope.orderStatus) : null
  // Lịch đã đề xuất và đang chờ Owner: gộp với ghi chú bước "Chờ chốt lịch bay" thành một dòng trạng thái.
  const proposedPending = consistent && order.currentAppointmentStatus === 'PROPOSED'
  const proposedLabel = appointment?.surveyOrderId === orderId && appointment.appointmentId === order.currentAppointmentId
    ? appointmentScheduleLabel(appointment.scheduledDate, appointment.scheduledStartDate, appointment.scheduledEndDate, appointment.proposedStartAt, appointment.proposedEndAt)
    : order.currentAppointmentStartAt && order.currentAppointmentEndAt ? appointmentScheduleLabel(null, null, null, order.currentAppointmentStartAt, order.currentAppointmentEndAt) : null
  const activeAttempt = v3Order ? [...(attempts.data ?? [])].filter(item => isActiveCaptureAttempt(item) && item.missionId).sort((a, b) => b.attemptIndex - a.attemptIndex)[0] ?? null : null
  const prioritizeAssignment = v3Order && (order.assignmentStatus === 'ASSIGNED' || Boolean(order.canCheckout) || (Boolean(order.isDeadlineOverdue) && order.assignmentStatus !== 'CHECKED_OUT'))
  const showPaymentLink = ['AWAITING_APPOINTMENT', 'AWAITING_DEPOSIT', 'AWAITING_SETTLEMENT'].includes(scope.orderStatus)
  const showBaseMapDraftLink = scope.requiresBaselineMapping && ['AWAITING_BASELINE_REVIEW', 'PROCESSING', 'AWAITING_SETTLEMENT', 'COMPLETED'].includes(scope.orderStatus)
  const assignmentPanel = v3Order ? <ManagerOrderAssignmentPanel token={token} order={order} consistent={consistent} busy={busy} onChanged={refresh} /> : null
  return <>
    {back}
    <section className="resource-page-heading"><div><span className="page-kicker">Đơn khảo sát</span><h1>{order.farmName}</h1><p>{order.surveyServiceName} · {dateTime(order.createdAt)}</p><CopyReference value={scope.orderNumber} label="Sao chép mã đơn" /></div><Space wrap>{showPaymentLink ? <Button icon={<CopyOutlined />} onClick={async () => {
      try { await navigator.clipboard.writeText(new URL(`/survey-payments/${encodeURIComponent(orderId)}`, window.location.origin).href); void message.success('Đã sao chép liên kết thanh toán gửi cho chủ vườn.') }
      catch { void message.error('Không thể sao chép. Hãy cho phép truy cập bộ nhớ tạm của trình duyệt.') }
    }}>Sao chép liên kết thanh toán</Button> : null}<Button icon={<ReloadOutlined />} loading={busy} onClick={() => { setAppointment(null); void refresh() }}>Tải lại</Button></Space></section>
    {!consistent ? <Alert className="workflow-notice" type="warning" showIcon title="Dữ liệu đơn vừa thay đổi. Tải lại trước khi thao tác." /> : null}
    {consistent && rescheduleRequested ? <Alert className="workflow-notice" type="warning" showIcon title="Cần đề xuất lịch bay mới" description="Chủ vườn đã yêu cầu đổi lịch. Đề xuất ngày bay mới bằng nút bên dưới; chủ vườn cần xác nhận lại lịch trước khi tiếp tục." /> : null}
    {prioritizeAssignment ? assignmentPanel : null}
    <section className="resource-panel"><div className="resource-panel-heading"><div><strong>Tiến độ khảo sát</strong><span>{orderStatusLabels[scope.orderStatus] ?? scope.orderStatus}</span></div><Tag>{scope.requiresBaselineMapping ? 'Cần bản đồ nền' : 'Đã có bản đồ nền'}</Tag></div>
      <dl className="detail-list"><div><dt>Nông trại</dt><dd><Link className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}`}>{order.farmName}</Link></dd></div><div><dt>Lịch mong muốn của khách</dt><dd>{order.preferredStartAt && order.preferredEndAt ? appointmentWindowLabel(order.preferredStartAt, order.preferredEndAt) : 'Khách không chọn ngày cụ thể'}</dd></div><div><dt>{diseaseAppointment ? 'Lịch bay bệnh' : 'Lịch bay'}</dt><dd>{order.currentAppointmentStatus ? appointmentStatusLabels[order.currentAppointmentStatus] ?? order.currentAppointmentStatus : 'Chưa có lịch hiện tại'}{diseaseAppointment && order.currentAppointmentStartAt && order.currentAppointmentEndAt ? <div>{appointmentScheduleLabel(null, null, null, order.currentAppointmentStartAt, order.currentAppointmentEndAt)}</div> : null}</dd></div><div><dt>Ranh giới đã xác minh</dt><dd>{scope.currentApprovedBoundary ? `Phiên bản ${scope.currentApprovedBoundary.versionNumber}` : 'Chưa có'}</dd></div><div><dt>Cập nhật</dt><dd>{dateTime(order.updatedAt)}</dd></div></dl>
      {proposedPending ? <StatusNote tone="waiting" title="Đã đề xuất lịch bay, chờ Owner xác nhận" description={proposedLabel ?? 'Chủ vườn xác nhận lịch trước khi đóng cọc.'} />
        : stage && stage.type !== 'warning' ? <StatusNote tone={stageTone(scope.orderStatus)} title={stage.title} description={stage.description} /> : null}
      <div className="flight-action-bar">{canPropose ? <Button type="primary" disabled={busy} onClick={() => setAction('appointment')}>{rescheduleRequested ? 'Đề xuất lịch bay mới' : 'Đề xuất lịch bay'}</Button> : null}
        {captureWindow && prepared?.orderId !== orderId ? <Button type="primary" disabled={busy || attempts.isFetching} onClick={() => setAction('prepare-capture')}>Chuẩn bị lần bay</Button> : null}
        {activeAttempt?.missionId && !canScheduleDisease ? <Link className="primary-action-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}/missions/${encodeURIComponent(activeAttempt.missionId)}?orderId=${encodeURIComponent(orderId)}`}>Mở nhiệm vụ lần bay {activeAttempt.attemptIndex} →</Link> : null}
        {canScheduleDisease ? <Button type="primary" disabled={busy || attempts.isFetching || mappingVersions.isFetching} onClick={() => setAction('schedule-disease')}>Tạo chuyến bay bệnh</Button> : null}
        {canRescheduleDisease ? <Button disabled={busy || attempts.isFetching} onClick={() => setAction('reschedule-disease')}>Đổi lịch bay bệnh</Button> : null}
        {canReflight ? <Button type="primary" disabled={busy || attempts.isFetching} onClick={() => { setReflight(null); setAction('reflight') }}>Bay lại</Button> : null}
        {consistent && !scope.requiresBaselineMapping && scope.orderStatus === 'PENDING_BOUNDARY_VERIFICATION' ? <Button type="primary" disabled={busy} onClick={() => setAction('boundary')}>Xác minh ranh giới</Button> : null}
        {consistent && scope.requiresBaselineMapping && scope.orderStatus === 'AWAITING_BASELINE_REVIEW' ? <Button type="primary" disabled={busy} onClick={() => setAction('corners')}>Đánh dấu 4 góc trên ảnh trực giao</Button> : null}
        {missionPurpose ? <Button disabled={busy} onClick={() => setAction('prepare-mission')}>Chuẩn bị nhiệm vụ bay · {missionPurposeLabels[missionPurpose]}</Button> : null}</div>
      {preparingCapture && order.currentAppointmentStatus === 'CONFIRMED' && !captureWindow ? <Alert className="workflow-notice" showIcon type="warning" title="Chưa thể chuẩn bị lần bay" description={order.currentAppointmentEndAt && Date.parse(order.currentAppointmentEndAt) <= Date.now() ? 'Lịch bay đã hết giờ. Cần chốt lại lịch với chủ vườn.' : 'Thiếu thông tin khung giờ Capture đã xác nhận. Tải lại đơn để kiểm tra.'} /> : null}
      {prepared?.orderId === orderId ? <StatusNote tone="success" title={`Đã chuẩn bị lần bay ${prepared.attemptIndex}`} description={<Link className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}/missions/${encodeURIComponent(prepared.missionId)}?orderId=${encodeURIComponent(orderId)}`}>Mở nhiệm vụ để kiểm tra trước bay →</Link>} /> : null}
      {canLookUpMapping && mappingVersions.isError ? <Alert className="workflow-notice" type="warning" showIcon title="Không kiểm tra được bản đồ đã duyệt" description={workflowError(mappingVersions.error)} /> : null}
      {diseaseSchedule?.orderId === orderId ? <StatusNote tone="success"
        title={diseaseSchedule.rescheduled ? 'Đã đổi lịch bay bệnh' : 'Đã tạo chuyến bay bệnh'}
        description={<Link className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}/missions/${encodeURIComponent(diseaseSchedule.missionId)}?orderId=${encodeURIComponent(orderId)}`}>Mở nhiệm vụ bay bệnh để kiểm tra trước bay →</Link>} /> : null}
      {reflight?.orderId === orderId ? <StatusNote tone="success" title={`Đã tạo lần bay lại (lần ${reflight.successorAttemptIndex})`} description={<>{reflight.disease ? 'Đã xác nhận lịch bay bệnh. Hoàn tất kiểm tra trước bay trên nhiệm vụ mới rồi bắt đầu bay. ' : 'Lịch bay mới đang chờ chủ vườn xác nhận. Sau khi xác nhận, hoàn tất kiểm tra trước bay trên nhiệm vụ mới rồi bắt đầu bay. '}<Link className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}/missions/${encodeURIComponent(reflight.newMissionId)}?orderId=${encodeURIComponent(orderId)}`}>Mở nhiệm vụ mới →</Link></>} /> : null}
      {!v3Order && missionsQuery.isError ? <Alert className="workflow-notice" type="warning" showIcon title="Không tải được danh sách nhiệm vụ bay của đơn này" description={workflowError(missionsQuery.error)} /> : null}
      {!v3Order && missionsQuery.data && missionsQuery.data.length > 0 ? <div className="form-hint">
        <strong>Nhiệm vụ bay: </strong>
        <Space wrap split="·">{missionsQuery.data.map(mission => <Link key={mission.id} className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}/missions/${encodeURIComponent(mission.id)}`}>{readableCode(mission.missionCode)} ({missionStatusLabel(mission.status)}) →</Link>)}</Space>
      </div> : null}
      {v3Order && ['PROCESSING', 'AWAITING_SETTLEMENT', 'COMPLETED'].includes(scope.orderStatus) ? <p><Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(orderId)}/result-review`}>{scope.orderStatus === 'PROCESSING' ? 'Duyệt và chốt kết quả →' : 'Xem kết quả đã chốt →'}</Link></p> : null}
      {!v3Order && canOpenHealthReview(order.surveyServiceCode, scope) ?<p><Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(orderId)}/health-review`}>{scope.orderStatus === 'PENDING_REVIEW' ? 'Kiểm duyệt kết quả sức khỏe cây →' : 'Xem kết quả kiểm duyệt sức khỏe cây →'}</Link></p> : null}
      {showBaseMapDraftLink ? <p><Link className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(order.farmId)}/base-map-drafts?surveyOrderId=${encodeURIComponent(order.surveyOrderId)}`}>Duyệt bản đồ nền →</Link></p> : null}
    </section>
    {!prioritizeAssignment ? assignmentPanel : null}
    {stage?.type === 'warning' ? <Alert className="workflow-notice" type="warning" showIcon title={stage.title} description={stage.description} /> : null}
    {v3Order ? <CaptureAttemptHistory attempts={attempts.data} error={attempts.isError ? attempts.error : null} loading={attempts.isPending} farmId={order.farmId} orderId={orderId} token={token} /> : null}
    {consistent && order.boundaryCaptureSessionId ? <BoundaryCapturePanel key={orderId} token={token} orderId={orderId} farmId={order.farmId} sessionId={order.boundaryCaptureSessionId} /> : null}
    {consistent && scope.orderStatus === 'COMPLETED' && ['MAP', 'COMBO', 'PLANT_HEALTH'].includes(order.surveyServiceCode) ? <ManagerQualityRefundPanel key={orderId} token={token} actor={session.email} orderId={orderId} /> : null}
    <section className="resource-panel workflow-section"><div className="resource-panel-heading"><div><strong>Phạm vi khu vực</strong><span>Các khu vực được trả về trong phạm vi đơn khảo sát</span></div></div><Table rowKey="zoneId" dataSource={scope.zones} pagination={false} scroll={{ x: 500 }} locale={{ emptyText: 'Chưa có khu vực trong phạm vi đơn.' }} columns={[{ title: 'Mã', dataIndex: 'code' }, { title: 'Khu vực', dataIndex: 'name' }, { title: 'Trạng thái', render: (_, zone) => zone.status === 'ACTIVE' ? 'Đang hoạt động' : zone.status }]} /></section>
    {action === 'appointment' ? <AppointmentModal token={token} order={order} scope={scope} close={() => { setAction(null); void refresh() }} done={async result => { setAppointment(result); setAction(null); await refresh() }} /> : null}
    {action === 'reflight' && attempts.data ? <QualityReflightModal token={token} order={order} scope={scope} attempts={attempts.data} close={() => { setAction(null); void refresh() }} done={async (result, disease) => { setReflight({ ...result, orderId, disease }); setAction(null); await refresh() }} /> : null}
    {action === 'boundary' ? <BoundaryVerificationModal token={token} scope={scope} close={() => { setAction(null); void refresh() }} done={async () => { setAction(null); await refresh() }} /> : null}
    {action === 'corners' ? <OrthophotoCornersModal token={token} scope={scope} close={() => { setAction(null); void refresh() }} done={async () => { setAction(null); await refresh() }} /> : null}
    {action === 'prepare-capture' ? <PrepareCaptureAttemptModal key={orderId} token={token} order={order} captureWindow={captureWindow} close={() => { setAction(null); void refresh() }} done={async result => { setPrepared({ ...result, orderId }); setAction(null); await refresh() }} /> : null}
    {(action === 'schedule-disease' || (action === 'reschedule-disease' && plannedDisease)) ? <DiseaseCaptureScheduleModal
      key={`${orderId}:${action}`} token={token} order={order} attempt={action === 'reschedule-disease' ? plannedDisease : undefined}
      close={() => { setAction(null); void refresh() }}
      done={async result => {
        setDiseaseSchedule({ ...result, orderId, rescheduled: action === 'reschedule-disease' })
        setAction(null)
        await Promise.all([refresh(), client.invalidateQueries({ queryKey: ['result-review', orderId] }),
          client.invalidateQueries({ queryKey: ['mission-detail', order.farmId, result.missionId] }),
          client.invalidateQueries({ queryKey: ['mission-checklist', order.farmId, result.missionId] })])
      }} /> : null}
    {action === 'prepare-mission' ? <PrepareMissionModal token={token} order={order} orderStatus={scope.orderStatus} close={() => { setAction(null); void refresh() }} /> : null}
  </>
}
