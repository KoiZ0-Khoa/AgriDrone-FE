import { ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Space, Table, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { StatusNote } from '../../components/StatusNote'
import { useAuth } from '../auth/AuthContext'
import { getMyManagerSchedule } from './managerDeadlineApi'
import type {
  ManagerDeadlineOverrunReasonCode,
  ManagerDeadlineOverrunView,
  ManagerHistoricalAssignmentItem,
  ManagerScheduledFlightSlot,
} from './managerDeadlineTypes'
import {
  assignmentColor,
  assignmentStatusLabel,
  availabilityColor,
  availabilityLabel,
  checkoutBlockReasonLabels,
  formatOverdueDuration,
  normalizeEnumCode,
  overrunKindLabels,
  overrunReasonCodeLabels,
  overrunReviewStatusColors,
  overrunReviewStatusLabels,
  profileStatusLabels,
} from './managerDeadlineWorkflow'
import { appointmentStatusLabels, orderStatusLabels } from './orderWorkflow'
import { dateTime, dateTimeRangeLabel, workflowError } from './workflow'

const appointmentPurposeLabels: Record<string, string> = {
  CAPTURE: 'Bay khảo sát',
  DISEASE_CAPTURE: 'Bay sàng lọc bệnh',
  BASELINE_MAPPING: 'Khảo sát bản đồ nền',
  PAID_SERVICE: 'Khảo sát dịch vụ',
}

export function ManagerSchedulePage() {
  const token = useAuth().session!.accessToken
  const query = useQuery({
    queryKey: ['manager-my-schedule'],
    queryFn: ({ signal }) => getMyManagerSchedule(token, signal),
    retry: false,
  })

  if (query.isPending) return <CommonState type="loading" title="Đang tải lịch làm việc của bạn" />
  if (query.isError) return <CommonState type="error" description={workflowError(query.error)} retry={() => { void query.refetch() }} />

  const schedule = query.data
  const active = schedule.activeAssignment
  const availabilityCode = normalizeEnumCode(schedule.availability)

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Điều phối cá nhân</span>
        <h1>Lịch làm việc của tôi</h1>
        <p>Theo dõi trạng thái rảnh/bận, hạn hoàn thành lịch bay của đơn đang giữ, điều kiện giải phóng lịch và các hồ sơ gia hạn.</p>
      </div>
      <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button>
    </section>

    <section className="resource-panel">
      <div className="resource-panel-heading">
        <div>
          <strong>Trạng thái hiện tại</strong>
          <span>Hệ thống tự chuyển Đang bận khi được giao đơn và Sẵn sàng sau khi giải phóng lịch bay</span>
        </div>
        <Space wrap>
          <Tag color={availabilityColor(schedule.availability)}>{availabilityLabel(schedule.availability)}</Tag>
          <Tag color={normalizeEnumCode(schedule.profileStatus) === 'ACTIVE' ? 'success' : 'default'}>
            {profileStatusLabels[normalizeEnumCode(schedule.profileStatus)] ?? schedule.profileStatus}
          </Tag>
        </Space>
      </div>

      {active ? <>
        {active.assignmentStatus === 'ASSIGNED' ? (
          <StatusNote tone="waiting" title={`Đơn ${active.orderNumber} đang chờ bạn bấm Nhận đơn`}
            description="Mở chi tiết đơn để bấm Nhận đơn trước khi đề xuất lịch bay, hoặc Từ chối kèm lý do để trở về trạng thái Sẵn sàng."
            extra={<Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(active.orderId)}`}>Mở chi tiết đơn →</Link>} />
        ) : active.isOverdue ? (
          <Alert className="workflow-notice" type="warning" showIcon
            title={`Đơn ${active.orderNumber} đã quá hạn hoàn thành lịch bay (${formatOverdueDuration(active.overdueDurationMinutes)})`}
            description="Mở chi tiết đơn để gửi Yêu cầu gia hạn (nếu cần đặt/đổi lịch bay) hoặc Giải trình quá hạn kèm tệp minh chứng (để mở khóa nút Giải phóng lịch bay)."
            action={<Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(active.orderId)}`}>Xử lý ngay →</Link>} />
        ) : (
          <StatusNote tone="progress" title={`Đang phụ trách đơn ${active.orderNumber} · ${active.farmName}`}
            description={active.canCheckout
              ? 'Đơn đã đủ điều kiện giải phóng lịch bay. Mở chi tiết đơn để hoàn tất bàn giao và nhận đơn mới.'
              : `Chưa đủ điều kiện giải phóng lịch: ${checkoutBlockReasonLabels[active.checkoutBlockReason ?? ''] ?? active.checkoutBlockReason ?? 'chưa hoàn tất bay và chốt bộ dữ liệu đầu vào'}.`}
            extra={<Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(active.orderId)}`}>Mở chi tiết đơn →</Link>} />
        )}

        <dl className="detail-list field-checkin-meta">
          <div><dt>Đơn hàng</dt><dd><Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(active.orderId)}`}><strong>{active.orderNumber}</strong></Link> · <Tag>{active.serviceCode === 'COMBO' ? 'Bản đồ & sàng lọc bệnh' : active.serviceCode === 'MAP' ? 'Bản đồ & đếm trụ' : active.serviceCode}</Tag></dd></div>
          <div><dt>Nông trại / Đơn vị</dt><dd>{active.farmName} · {active.tenantName}</dd></div>
          <div><dt>Trạng thái đơn / phân công</dt><dd><Tag>{orderStatusLabels[active.orderStatus] ?? active.orderStatus}</Tag> <Tag color={assignmentColor(active.assignmentStatus)}>{assignmentStatusLabel(active.assignmentStatus)}</Tag></dd></div>
          <div><dt>Hạn bay ban đầu</dt><dd>{dateTime(active.initialFlightDeadlineAt)}</dd></div>
          <div><dt>Hạn bay hiện tại</dt><dd><strong>{dateTime(active.currentFlightDeadlineAt)}</strong>{active.flightDeadlineDays ? ` (${active.flightDeadlineDays} ngày)` : ''}{active.isOverdue ? <> · <Tag color="red">{formatOverdueDuration(active.overdueDurationMinutes)}</Tag></> : active.daysRemaining != null ? ` (còn ${active.daysRemaining} ngày)` : ''}</dd></div>
          <div><dt>Điều kiện giải phóng lịch</dt><dd>{active.canCheckout ? <Tag color="green">Đủ điều kiện giải phóng lịch</Tag> : checkoutBlockReasonLabels[active.checkoutBlockReason ?? ''] ?? active.checkoutBlockReason ?? 'Chưa đủ điều kiện'}</dd></div>
        </dl>
      </> : (
        <StatusNote tone={availabilityCode === 'AVAILABLE' ? 'success' : 'neutral'}
          title={availabilityCode === 'AVAILABLE' ? 'Bạn đang rảnh và sẵn sàng nhận đơn khảo sát mới' : 'Hiện không có đơn bận chưa giải phóng lịch'}
          description="Khi quản trị viên giao đơn mới, đơn sẽ hiển thị tại đây cùng mốc hạn hoàn thành lịch bay." />
      )}
    </section>

    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Lịch bay sắp tới</strong><span>Các lịch hẹn đang mở của bạn</span></div></div>
      <Table<ManagerScheduledFlightSlot> className="manager-schedule-table" rowKey="appointmentId" size="small" pagination={false} scroll={{ x: 640 }}
        dataSource={schedule.upcomingAppointments}
        locale={{ emptyText: 'Không có lịch bay sắp tới.' }}
        columns={[
          { title: 'Đơn hàng', render: (_, slot) => <Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(slot.orderId)}`}>{slot.orderNumber}</Link> },
          { title: 'Mục đích', render: (_, slot) => appointmentPurposeLabels[normalizeEnumCode(slot.purpose)] ?? slot.purpose },
          { title: 'Khung giờ', render: (_, slot) => dateTimeRangeLabel(slot.startAt, slot.endAt) },
          { title: 'Trạng thái', render: (_, slot) => <Tag>{appointmentStatusLabels[slot.status] ?? slot.status}</Tag> },
        ]} />
    </section>

    {schedule.activeAssignmentOverruns.length > 0 ? (
      <section className="resource-panel workflow-section">
        <div className="resource-panel-heading"><div><strong>Hồ sơ gia hạn / quá hạn của đơn hiện tại</strong></div></div>
        <Table<ManagerDeadlineOverrunView> className="manager-schedule-table" rowKey="id" size="small" pagination={false} scroll={{ x: 760 }}
          dataSource={schedule.activeAssignmentOverruns}
          columns={[
            { title: 'Loại', render: (_, item) => <Tag>{overrunKindLabels[item.kind] ?? item.kind}</Tag> },
            { title: 'Lý do', render: (_, item) => <><strong>{overrunReasonCodeLabels[item.reasonCode as ManagerDeadlineOverrunReasonCode] ?? item.reasonCode}</strong><div className="form-hint">{item.reasonDescription}</div></> },
            { title: 'Trạng thái', render: (_, item) => <><Tag color={overrunReviewStatusColors[item.reviewStatus] ?? 'default'}>{overrunReviewStatusLabels[item.reviewStatus] ?? item.reviewStatus}</Tag>{item.reviewNote ? <div className="form-hint">Quản trị viên: {item.reviewNote}</div> : null}</> },
            { title: 'Gửi lúc', render: (_, item) => dateTime(item.submittedAt) },
          ]} />
      </section>
    ) : null}

    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Đơn đã giải phóng lịch / hoàn tất gần nhất</strong><span>Tối đa 10 đơn gần đây</span></div></div>
      <Table<ManagerHistoricalAssignmentItem> className="manager-schedule-table" rowKey="assignmentId" size="small" pagination={false} scroll={{ x: 680 }}
        dataSource={schedule.recentCompletedAssignments}
        locale={{ emptyText: 'Chưa có lịch sử hoàn tất.' }}
        columns={[
          { title: 'Đơn hàng', render: (_, item) => <><Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(item.orderId)}`}>{item.orderNumber}</Link><div className="form-hint">{item.farmName}</div></> },
          { title: 'Trạng thái', render: (_, item) => <Tag color={assignmentColor(item.status)}>{assignmentStatusLabel(item.status)}</Tag> },
          { title: 'Giải phóng lịch / Đóng', render: (_, item) => dateTime(item.checkedOutAt ?? item.releasedAt) },
          { title: 'Hạn bay', render: (_, item) => item.wasOverdue ? <Tag color="red">Quá hạn</Tag> : <Tag color="green">Đúng hạn</Tag> },
        ]} />
    </section>
  </>
}
