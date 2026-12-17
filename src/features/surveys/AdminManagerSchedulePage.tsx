import { CalendarOutlined, FileSearchOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, App, Button, Checkbox, Drawer, Input, Pagination, Select, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { useAuth } from '../auth/AuthContext'
import {
  getAdminManagerSchedule,
  getAdminOverrunEvidenceUrl,
  getManagerAvailabilityBoard,
} from './managerDeadlineApi'
import type {
  ManagerAvailabilityBoardFilters,
  ManagerAvailabilityBoardItem,
  ManagerDeadlineOverrunReasonCode,
  ManagerDeadlineOverrunView,
  ManagerHistoricalAssignmentItem,
} from './managerDeadlineTypes'
import {
  assignmentBlockReasonLabels,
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

export function AdminManagerSchedulePage() {
  const { message } = App.useApp()
  const token = useAuth().session!.accessToken
  const [page, setPage] = useState(1)
  const [availability, setAvailability] = useState('')
  const [onlyAssignable, setOnlyAssignable] = useState(false)
  const [hasOverdueDeadline, setHasOverdueDeadline] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [selectedProfileId, setSelectedProfileId] = useState('')

  const filters: ManagerAvailabilityBoardFilters = {
    availability: availability || undefined,
    onlyAssignable: onlyAssignable ? true : undefined,
    hasOverdueDeadline: hasOverdueDeadline ? true : undefined,
    search: search || undefined,
  }

  const board = useQuery({
    queryKey: ['admin-manager-availability-board', page, filters],
    queryFn: ({ signal }) => getManagerAvailabilityBoard(token, page, filters, 20, signal),
    retry: false,
  })

  const detail = useQuery({
    queryKey: ['admin-manager-schedule-detail', selectedProfileId],
    queryFn: ({ signal }) => getAdminManagerSchedule(token, selectedProfileId, signal),
    enabled: Boolean(selectedProfileId),
    retry: false,
  })

  async function openEvidence(orderId: string, overrunId: string) {
    try {
      const { url } = await getAdminOverrunEvidenceUrl(token, orderId, overrunId)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      void message.error(workflowError(error))
    }
  }

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Điều phối nhân sự vận hành</span>
        <h1>Bảng điều phối lịch quản lý vận hành</h1>
        <p>Theo dõi trạng thái rảnh/bận, đơn đang giữ chưa giải phóng lịch, cảnh báo quá hạn bay và khả năng nhận đơn mới.</p>
      </div>
      <Button icon={<ReloadOutlined />} loading={board.isFetching} onClick={() => { void board.refetch() }}>Tải lại</Button>
    </section>

    <section className="resource-panel">
      <div className="workflow-toolbar">
        <Input.Search allowClear placeholder="Tìm theo tên, email hoặc SĐT…" style={{ maxWidth: 280 }}
          value={searchInput} onChange={e => setSearchInput(e.target.value)}
          onSearch={value => { setPage(1); setSearch(value.trim()) }} />
        <Select aria-label="Lọc trạng thái nhận việc" value={availability} style={{ minWidth: 180 }}
          onChange={value => { setPage(1); setAvailability(value) }}
          options={[
            { value: '', label: 'Tất cả trạng thái' },
            { value: 'AVAILABLE', label: 'Sẵn sàng' },
            { value: 'BUSY', label: 'Đang bận' },
            { value: 'UNAVAILABLE', label: 'Chưa sẵn sàng' },
          ]} />
        <Checkbox checked={onlyAssignable} onChange={e => { setPage(1); setOnlyAssignable(e.target.checked) }}>Chỉ người nhận được đơn mới</Checkbox>
        <Checkbox checked={hasOverdueDeadline} onChange={e => { setPage(1); setHasOverdueDeadline(e.target.checked) }}>Đang có đơn quá hạn</Checkbox>
      </div>

      {board.isError ? <CommonState type="error" description={workflowError(board.error)} retry={() => { void board.refetch() }} /> : <>
        <Table<ManagerAvailabilityBoardItem> rowKey="managerProfileId" loading={board.isPending}
          dataSource={board.data?.items ?? []} pagination={false} scroll={{ x: 1150 }}
          locale={{ emptyText: 'Không có quản lý vận hành phù hợp bộ lọc.' }}
          columns={[
            { title: 'Quản lý vận hành', width: 240, render: (_, item) => <>
              <strong>{item.fullName}</strong>
              <div className="form-hint">{item.email}</div>
              <div className="form-hint">{item.phoneNumber || 'Chưa có SĐT'}</div>
            </> },
            { title: 'Trạng thái', width: 170, render: (_, item) => <Space orientation="vertical" size={4}>
              <Tag color={availabilityColor(item.availability)}>{availabilityLabel(item.availability)}</Tag>
              <Tag color={normalizeEnumCode(item.profileStatus) === 'ACTIVE' ? 'success' : 'default'}>
                {profileStatusLabels[normalizeEnumCode(item.profileStatus)] ?? item.profileStatus}
              </Tag>
            </Space> },
            { title: 'Nhận đơn mới', width: 220, render: (_, item) => item.canBeAssignedNewOrder
              ? <Tag color="green">Sẵn sàng nhận đơn</Tag>
              : <>
                <Tag color="default">Chưa thể gán thêm</Tag>
                {item.assignmentBlockReason ? <div className="form-hint">{assignmentBlockReasonLabels[item.assignmentBlockReason] ?? item.assignmentBlockReason}</div> : null}
              </> },
            { title: 'Đơn đang giữ (chưa giải phóng lịch)', width: 320, render: (_, item) => {
              const active = item.activeAssignment
              if (!active) return <span className="form-hint">Không giữ đơn bận nào</span>
              return <>
                <div>
                  <Link className="workflow-detail-link" to={`/system/survey-orders/${encodeURIComponent(active.orderId)}`}>
                    <strong>{active.orderNumber}</strong>
                  </Link>
                  {' · '}{active.farmName}
                </div>
                <Space wrap size={4}>
                  <Tag>{active.serviceCode === 'COMBO' ? 'Bản đồ & sàng lọc bệnh' : active.serviceCode === 'MAP' ? 'Bản đồ & đếm trụ' : active.serviceCode}</Tag>
                  <Tag color={assignmentColor(active.assignmentStatus)}>{assignmentStatusLabel(active.assignmentStatus)}</Tag>
                  <Tag>{orderStatusLabels[active.orderStatus] ?? active.orderStatus}</Tag>
                </Space>
                <div className="form-hint">
                  Hạn bay: {active.currentFlightDeadlineAt ? dateTime(active.currentFlightDeadlineAt) : '—'}
                  {active.isOverdue ? <> · <Tag color="red">{formatOverdueDuration(active.overdueDurationMinutes)}</Tag></> : active.daysRemaining != null ? ` (còn ${active.daysRemaining} ngày)` : ''}
                </div>
                {active.pendingOverrunRequestCount > 0 ? <Tag color="orange">{active.pendingOverrunRequestCount} hồ sơ quá hạn chờ quản trị viên duyệt</Tag> : null}
                {!active.canCheckout && active.checkoutBlockReason ? <div className="form-hint">Chưa giải phóng lịch: {checkoutBlockReasonLabels[active.checkoutBlockReason] ?? active.checkoutBlockReason}</div> : null}
              </>
            } },
            { title: 'Thao tác', width: 140, render: (_, item) => (
              <Button icon={<CalendarOutlined />} onClick={() => setSelectedProfileId(item.managerProfileId)}>Xem lịch</Button>
            ) },
          ]} />
        <Pagination current={page} pageSize={20} total={board.data?.totalCount ?? 0} showSizeChanger={false} onChange={setPage} />
      </>}
    </section>

    <Drawer open={Boolean(selectedProfileId)} size={720} title="Chi tiết lịch quản lý vận hành" onClose={() => setSelectedProfileId('')}>
      {detail.isPending ? <CommonState type="loading" /> : detail.isError ? <CommonState type="error" description={workflowError(detail.error)} retry={() => { void detail.refetch() }} /> : detail.data ? <>
        <div className="resource-panel-heading">
          <div>
            <strong>{detail.data.summary.fullName}</strong>
            <span>{detail.data.summary.email}{detail.data.summary.phoneNumber ? ` · ${detail.data.summary.phoneNumber}` : ''}</span>
          </div>
          <Tag color={availabilityColor(detail.data.summary.availability)}>{availabilityLabel(detail.data.summary.availability)}</Tag>
        </div>

        {detail.data.summary.activeAssignment ? <section className="resource-panel workflow-section">
          <div className="resource-panel-heading">
            <strong>Đơn đang giữ · {detail.data.summary.activeAssignment.orderNumber}</strong>
            <Link className="workflow-detail-link" to={`/system/survey-orders/${encodeURIComponent(detail.data.summary.activeAssignment.orderId)}`}>Mở chi tiết đơn →</Link>
          </div>
          <dl className="detail-list">
            <div><dt>Nông trại / Đơn vị</dt><dd>{detail.data.summary.activeAssignment.farmName} · {detail.data.summary.activeAssignment.tenantName}</dd></div>
            <div><dt>Trạng thái phân công</dt><dd><Tag color={assignmentColor(detail.data.summary.activeAssignment.assignmentStatus)}>{assignmentStatusLabel(detail.data.summary.activeAssignment.assignmentStatus)}</Tag></dd></div>
            <div><dt>Hạn bay ban đầu</dt><dd>{dateTime(detail.data.summary.activeAssignment.initialFlightDeadlineAt)}</dd></div>
            <div><dt>Hạn bay hiện tại</dt><dd>{dateTime(detail.data.summary.activeAssignment.currentFlightDeadlineAt)} {detail.data.summary.activeAssignment.isOverdue ? <Tag color="red">{formatOverdueDuration(detail.data.summary.activeAssignment.overdueDurationMinutes)}</Tag> : null}</dd></div>
            <div><dt>Điều kiện giải phóng lịch</dt><dd>{detail.data.summary.activeAssignment.canCheckout ? <Tag color="green">Đủ điều kiện</Tag> : checkoutBlockReasonLabels[detail.data.summary.activeAssignment.checkoutBlockReason ?? ''] ?? detail.data.summary.activeAssignment.checkoutBlockReason ?? 'Chưa đủ điều kiện'}</dd></div>
          </dl>
        </section> : <Alert type="info" showIcon title="Quản lý vận hành hiện không giữ đơn bận nào." />}

        {detail.data.summary.upcomingAppointments.length > 0 ? <section className="resource-panel workflow-section">
          <strong>Lịch bay sắp tới ({detail.data.summary.upcomingAppointments.length})</strong>
          <ul>
            {detail.data.summary.upcomingAppointments.map(slot => (
              <li key={slot.appointmentId}>
                <Link to={`/system/survey-orders/${encodeURIComponent(slot.orderId)}`}>{slot.orderNumber}</Link>
                {' · '}{dateTimeRangeLabel(slot.startAt, slot.endAt)} · <Tag>{appointmentStatusLabels[slot.status] ?? slot.status}</Tag>
              </li>
            ))}
          </ul>
        </section> : null}

        {detail.data.activeAssignmentOverruns.length > 0 ? <section className="resource-panel workflow-section">
          <strong>Hồ sơ gia hạn / quá hạn của đơn hiện tại</strong>
          <Table<ManagerDeadlineOverrunView> rowKey="id" size="small" pagination={false} scroll={{ x: 640 }} dataSource={detail.data.activeAssignmentOverruns} columns={[
            { title: 'Loại', render: (_, item) => <Tag>{overrunKindLabels[item.kind] ?? item.kind}</Tag> },
            { title: 'Lý do', render: (_, item) => <><div><strong>{overrunReasonCodeLabels[item.reasonCode as ManagerDeadlineOverrunReasonCode] ?? item.reasonCode}</strong></div><div className="form-hint">{item.reasonDescription}</div></> },
            { title: 'Trạng thái', render: (_, item) => <Tag color={overrunReviewStatusColors[item.reviewStatus] ?? 'default'}>{overrunReviewStatusLabels[item.reviewStatus] ?? item.reviewStatus}</Tag> },
            { title: 'Thao tác', render: (_, item) => <Space wrap>
              <Button size="small" icon={<FileSearchOutlined />} onClick={() => { void openEvidence(item.surveyOrderId, item.id) }}>Minh chứng</Button>
              <Link className="workflow-detail-link" to={`/system/survey-orders/${encodeURIComponent(item.surveyOrderId)}`}>Xử lý tại đơn →</Link>
            </Space> },
          ]} />
        </section> : null}

        <section className="resource-panel workflow-section">
          <strong>Lịch sử tối đa 10 đơn đã giải phóng lịch / đóng gần nhất</strong>
          <Table<ManagerHistoricalAssignmentItem> rowKey="assignmentId" size="small" pagination={false} scroll={{ x: 620 }}
            dataSource={detail.data.recentCompletedAssignments}
            locale={{ emptyText: 'Chưa có lịch sử đơn hoàn tất.' }}
            columns={[
              { title: 'Đơn', render: (_, item) => <><Link to={`/system/survey-orders/${encodeURIComponent(item.orderId)}`}>{item.orderNumber}</Link><div className="form-hint">{item.farmName}</div></> },
              { title: 'Trạng thái', render: (_, item) => <Tag color={assignmentColor(item.status)}>{assignmentStatusLabel(item.status)}</Tag> },
              { title: 'Giải phóng lịch / Đóng', render: (_, item) => dateTime(item.checkedOutAt ?? item.releasedAt) },
              { title: 'Đúng hạn', render: (_, item) => item.wasOverdue ? <Tag color="red">Quá hạn</Tag> : <Tag color="green">Đúng hạn</Tag> },
            ]} />
        </section>
      </> : null}
    </Drawer>
  </>
}
