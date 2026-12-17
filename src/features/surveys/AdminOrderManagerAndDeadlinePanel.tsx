import { CheckOutlined, CloseOutlined, FileSearchOutlined, SwapOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Pagination, Select, Space, Table, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError } from '../../api/client'
import {
  assignSystemOrderManager,
  decideOrderDeadlineOverrun,
  getActiveManagerDeadlinePolicy,
  getAdminOrderDeadlineOverruns,
  getAdminOverrunEvidenceUrl,
  getManagerAvailabilityBoard,
} from './managerDeadlineApi'
import type { ManagerDeadlineOverrunReasonCode, ManagerDeadlineOverrunView } from './managerDeadlineTypes'
import {
  assignmentColor,
  assignmentStatusLabel,
  formatOverdueDuration,
  overrunKindLabels,
  overrunReasonCodeLabels,
  overrunReviewStatusColors,
  overrunReviewStatusLabels,
  validateDecideOverrunBody,
} from './managerDeadlineWorkflow'
import type { SystemOrderDetail } from './systemOrderTypes'
import { dateTime, operationFor, workflowError } from './workflow'

type Props = {
  token: string
  order: SystemOrderDetail
  onChanged: () => void
}

export function AdminOrderManagerAndDeadlinePanel({ token, order, onChanged }: Props) {
  const { message } = App.useApp()
  const location = useLocation()
  const overrunsSectionRef = useRef<HTMLDivElement | null>(null)
  const client = useQueryClient()
  const [reassignOpen, setReassignOpen] = useState(false)
  const [deciding, setDeciding] = useState<{ item: ManagerDeadlineOverrunView; approved: boolean } | null>(null)

  useEffect(() => {
    if (location.hash === '#deadline-overruns') {
      overrunsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [location.hash, order.surveyOrderId])

  const overruns = useQuery({
    queryKey: ['admin-order-deadline-overruns', order.surveyOrderId],
    queryFn: ({ signal }) => getAdminOrderDeadlineOverruns(token, order.surveyOrderId, signal),
    retry: false,
  })

  const canReassign = !['COMPLETED', 'CANCELLED'].includes(order.status)

  async function refreshAll() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['system-survey-order', order.surveyOrderId] }),
      client.invalidateQueries({ queryKey: ['system-survey-orders'] }),
      client.invalidateQueries({ queryKey: ['admin-order-deadline-overruns', order.surveyOrderId] }),
      client.invalidateQueries({ queryKey: ['admin-manager-availability-board'] }),
    ])
    onChanged()
  }

  async function openEvidence(overrunId: string) {
    try {
      const { url } = await getAdminOverrunEvidenceUrl(token, order.surveyOrderId, overrunId)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      void message.error(workflowError(error))
    }
  }

  return <>
    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading">
        <div>
          <strong>Phân công vận hành &amp; Hạn hoàn thành lịch bay</strong>
          <span>Theo dõi trạng thái nhận đơn, hạn bay và duyệt gia hạn / hậu kiểm quá hạn</span>
        </div>
        <Space wrap>
          {order.assignmentStatus ? <Tag color={assignmentColor(order.assignmentStatus)}>{assignmentStatusLabel(order.assignmentStatus)}</Tag> : null}
          {order.isDeadlineOverdue && order.assignmentStatus !== 'CHECKED_OUT' ? <Tag color="red">Quá hạn bay</Tag> : null}
          {canReassign ? <Button icon={<SwapOutlined />} onClick={() => setReassignOpen(true)}>{order.assignedManagerProfileId ? 'Đổi người phụ trách' : 'Gán người phụ trách'}</Button> : null}
        </Space>
      </div>

      <dl className="detail-list">
        <div><dt>Quản lý vận hành phụ trách</dt><dd>{order.assignedManagerName ?? (order.assignedManagerProfileId ? 'Đã phân công' : 'Chưa phân công')}</dd></div>
        <div><dt>Trạng thái phân công</dt><dd>{assignmentStatusLabel(order.assignmentStatus)}</dd></div>
        <div><dt>Thời điểm giao / nhận</dt><dd>{order.assignedAt ? `Giao ${dateTime(order.assignedAt)}` : '—'}{order.acceptedAt ? ` · Nhận ${dateTime(order.acceptedAt)}` : ''}</dd></div>
        <div><dt>Thời điểm giải phóng lịch</dt><dd>{order.checkedOutAt ? dateTime(order.checkedOutAt) : 'Chưa giải phóng lịch'}</dd></div>
        <div><dt>Hạn bay ban đầu</dt><dd>{order.initialFlightDeadlineAt ? `${dateTime(order.initialFlightDeadlineAt)}${order.flightDeadlineDays ? ` (${order.flightDeadlineDays} ngày)` : ''}` : '—'}</dd></div>
        <div><dt>Hạn bay hiện tại</dt><dd>{order.currentFlightDeadlineAt ? <><strong>{dateTime(order.currentFlightDeadlineAt)}</strong>{order.deadlineLocalDate ? ` (${order.deadlineLocalDate}, ${order.deadlineTimeZoneId ?? 'Asia/Ho_Chi_Minh'})` : ''}</> : '—'}</dd></div>
      </dl>

      {overruns.isError ? <Alert className="workflow-notice" type="warning" showIcon title="Không tải được danh sách giải trình / gia hạn" description={workflowError(overruns.error)} /> : null}

      <div id="deadline-overruns" ref={overrunsSectionRef} className="workflow-section">
        <strong>Hồ sơ gia hạn & hậu kiểm quá hạn ({overruns.data?.length ?? 0})</strong>
        <Table<ManagerDeadlineOverrunView> rowKey="id" size="small" loading={overruns.isPending}
          dataSource={overruns.data ?? []} pagination={false} scroll={{ x: 960 }}
          locale={{ emptyText: 'Chưa có yêu cầu gia hạn hoặc giải trình quá hạn nào cho đơn này.' }}
          columns={[
            { title: 'Loại hồ sơ', width: 170, render: (_, item) => <><Tag>{overrunKindLabels[item.kind] ?? item.kind}</Tag><div className="form-hint">{dateTime(item.submittedAt)}</div></> },
            { title: 'Lý do & Minh chứng', width: 320, render: (_, item) => <>
              <div><strong>{overrunReasonCodeLabels[item.reasonCode as ManagerDeadlineOverrunReasonCode] ?? item.reasonCode}</strong></div>
              <div className="workflow-prewrap">{item.reasonDescription}</div>
              <div className="form-hint">Minh chứng: {item.evidenceSummary}</div>
            </> },
            { title: 'Gia hạn / Quá hạn', width: 190, render: (_, item) => <>
              {item.requestedExtensionDays ? <div>Xin thêm: <strong>{item.requestedExtensionDays} ngày</strong></div> : null}
              {item.approvedExtensionDays ? <div>Đã duyệt: <strong>{item.approvedExtensionDays} ngày</strong></div> : null}
              {item.newFlightDeadlineAt ? <div className="form-hint">Hạn mới: {dateTime(item.newFlightDeadlineAt)}</div> : null}
              {item.overdueDurationMinutes > 0 ? <div className="form-hint">{formatOverdueDuration(item.overdueDurationMinutes)}</div> : null}
            </> },
            { title: 'Kết quả duyệt', width: 200, render: (_, item) => <>
              <Tag color={overrunReviewStatusColors[item.reviewStatus] ?? 'default'}>{overrunReviewStatusLabels[item.reviewStatus] ?? item.reviewStatus}</Tag>
              {item.reviewNote ? <div className="form-hint workflow-prewrap">{item.reviewNote}</div> : null}
              {item.reviewedAt ? <div className="form-hint">{dateTime(item.reviewedAt)}</div> : null}
            </> },
            { title: 'Thao tác', width: 210, render: (_, item) => <Space wrap>
              <Button size="small" icon={<FileSearchOutlined />} onClick={() => { void openEvidence(item.id) }}>Xem tệp</Button>
              {item.reviewStatus === 'PENDING_ADMIN_REVIEW' ? <>
                <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => setDeciding({ item, approved: true })}>Duyệt</Button>
                <Button size="small" danger icon={<CloseOutlined />} onClick={() => setDeciding({ item, approved: false })}>Từ chối</Button>
              </> : null}
            </Space> },
          ]} />
      </div>
    </section>

    {reassignOpen ? <ReassignManagerModal
      token={token}
      order={order}
      onSuccess={async () => {
        void message.success('Đã cập nhật quản lý vận hành phụ trách cho đơn.')
        setReassignOpen(false)
        await refreshAll()
      }}
      onClose={() => setReassignOpen(false)}
    /> : null}

    {deciding ? <DecideOverrunModal
      token={token}
      orderId={order.surveyOrderId}
      overrun={deciding.item}
      approved={deciding.approved}
      onSuccess={async () => {
        void message.success(deciding.approved ? 'Đã chấp thuận hồ sơ.' : 'Đã từ chối hồ sơ.')
        setDeciding(null)
        await refreshAll()
      }}
      onClose={() => setDeciding(null)}
    /> : null}
  </>
}

function ReassignManagerModal({
  token, order, onSuccess, onClose,
}: {
  token: string
  order: SystemOrderDetail
  onSuccess: () => Promise<void>
  onClose: () => void
}) {
  const [form] = Form.useForm<{ managerProfileId: string; reason: string; flightDeadlineDays?: number | null }>()
  const [page, setPage] = useState(1)
  const opRef = useRef<ReturnType<typeof operationFor> | null>(null)

  const policyQuery = useQuery({
    queryKey: ['manager-deadline-policy-active'],
    queryFn: ({ signal }) => getActiveManagerDeadlinePolicy(token, signal),
    retry: false,
  })
  const boardQuery = useQuery({
    queryKey: ['assignable-managers-board', page],
    queryFn: ({ signal }) => getManagerAvailabilityBoard(token, page, { onlyAssignable: true }, 20, signal),
    retry: false,
  })

  const mutation = useMutation({
    mutationFn: async (values: { managerProfileId: string; reason: string; flightDeadlineDays?: number | null }) => {
      const payload = {
        expectedOrderVersion: order.orderVersion,
        managerProfileId: values.managerProfileId,
        reason: values.reason.trim(),
        flightDeadlineDays: values.flightDeadlineDays ?? null,
      }
      opRef.current = operationFor(opRef.current, payload)
      return assignSystemOrderManager(token, order.surveyOrderId, { ...payload, operationId: opRef.current.key })
    },
    onSuccess,
  })

  const policy = policyQuery.data
  const noPolicy = policyQuery.isSuccess && !policy
  const candidates = boardQuery.data?.items ?? []

  return <Modal open width={600} title={order.assignedManagerProfileId ? 'Đổi người phụ trách đơn' : 'Gán người phụ trách đơn'}
    okText="Xác nhận phân công" cancelText="Hủy" confirmLoading={mutation.isPending}
    okButtonProps={{ disabled: noPolicy || !boardQuery.isSuccess }}
    onOk={() => form.submit()} onCancel={() => { if (!mutation.isPending) onClose() }}
    closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
    <p>Chỉ hiển thị quản lý vận hành đang ở trạng thái <strong>Sẵn sàng</strong> và không giữ đơn bận nào. Khi phân công mới, người phụ trách cũ (nếu đang bận vì đơn này) sẽ tự động được giải phóng về Sẵn sàng.</p>
    {noPolicy ? <Alert className="workflow-notice" type="warning" showIcon title="Chưa cấu hình chính sách hạn bay"
      description={<>Cần ban hành chính sách hạn bay trước khi phân công. <Link to="/system/managers/deadline-policies">Cấu hình ngay →</Link></>} /> : null}
    <Form form={form} layout="vertical" disabled={mutation.isPending} onFinish={values => mutation.mutate(values)}>
      <Form.Item name="managerProfileId" label="Chọn quản lý vận hành sẵn sàng" rules={[{ required: true, message: 'Chọn quản lý vận hành phụ trách.' }]}>
        <Select showSearch optionFilterProp="label" loading={boardQuery.isPending} placeholder="Chọn người sẵn sàng nhận đơn"
          options={candidates.map(m => ({ value: m.managerProfileId, label: `${m.fullName} · ${m.email}${m.phoneNumber ? ` · ${m.phoneNumber}` : ''}` }))} />
      </Form.Item>
      <Pagination size="small" hideOnSinglePage current={page} pageSize={20} total={boardQuery.data?.totalCount ?? 0} showSizeChanger={false} onChange={next => { form.setFieldValue('managerProfileId', undefined); setPage(next) }} />
      {boardQuery.isError ? <Alert className="workflow-notice" type="error" title={workflowError(boardQuery.error)} /> : boardQuery.isSuccess && candidates.length === 0 ? <p className="form-hint">Hiện không có quản lý vận hành nào sẵn sàng nhận đơn ở trang này.</p> : null}
      {policy ? <Form.Item name="flightDeadlineDays"
        label={policy.allowPerOrderOverride ? `Số ngày hạn bay cho lượt giao mới (tùy chọn, ${policy.minAllowedDeadlineDays}–${policy.maxAllowedDeadlineDays} ngày)` : 'Số ngày hạn bay'}
        extra={policy.allowPerOrderOverride ? `Để trống để áp dụng mức mặc định ${policy.defaultDeadlineDays} ngày theo chính sách v${policy.versionNumber}.` : `Chính sách v${policy.versionNumber} áp dụng cố định ${policy.defaultDeadlineDays} ngày (không cho ghi đè).`}
        rules={policy.allowPerOrderOverride ? [{ type: 'integer', min: policy.minAllowedDeadlineDays, max: policy.maxAllowedDeadlineDays, message: `Nhập từ ${policy.minAllowedDeadlineDays} đến ${policy.maxAllowedDeadlineDays} ngày.` }] : []}>
        <InputNumber disabled={!policy.allowPerOrderOverride} min={policy.minAllowedDeadlineDays} max={policy.maxAllowedDeadlineDays} precision={0} style={{ width: '100%' }} placeholder={`Mặc định ${policy.defaultDeadlineDays} ngày`} />
      </Form.Item> : null}
      <Form.Item name="reason" label="Lý do phân công / thay đổi" rules={[{ required: true, whitespace: true, message: 'Nhập lý do.' }, { max: 500 }]}>
        <Input.TextArea rows={3} maxLength={500} showCount />
      </Form.Item>
    </Form>
    {mutation.isError ? <Alert showIcon type="error" title={workflowError(mutation.error)}
      description={mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}
  </Modal>
}

function DecideOverrunModal({
  token, orderId, overrun, approved, onSuccess, onClose,
}: {
  token: string
  orderId: string
  overrun: ManagerDeadlineOverrunView
  approved: boolean
  onSuccess: () => Promise<void>
  onClose: () => void
}) {
  const [form] = Form.useForm<{ reviewNote: string; approvedExtensionDays?: number | null }>()
  const isExtension = overrun.kind === 'EXTENSION_REQUEST'

  const mutation = useMutation({
    mutationFn: async (values: { reviewNote: string; approvedExtensionDays?: number | null }) => {
      const body = {
        approved,
        reviewNote: values.reviewNote.trim(),
        approvedExtensionDays: approved && isExtension ? (values.approvedExtensionDays ?? overrun.requestedExtensionDays ?? null) : null,
      }
      const err = validateDecideOverrunBody(body, overrun.kind)
      if (err) throw new Error(err)
      return decideOrderDeadlineOverrun(token, orderId, overrun.id, body)
    },
    onSuccess,
  })

  return <Modal open title={approved
    ? (isExtension ? 'Chấp thuận yêu cầu gia hạn hạn bay' : 'Chấp thuận giải trình quá hạn (lý do chính đáng)')
    : (isExtension ? 'Từ chối yêu cầu gia hạn hạn bay' : 'Từ chối giải trình (ghi nhận vi phạm KPI)')}
    okText={approved ? 'Xác nhận chấp thuận' : 'Xác nhận từ chối'} cancelText="Hủy"
    okButtonProps={{ danger: !approved }} confirmLoading={mutation.isPending}
    onOk={() => form.submit()} onCancel={() => { if (!mutation.isPending) onClose() }}
    closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
    <p>
      <strong>{overrunKindLabels[overrun.kind]}</strong> · {overrunReasonCodeLabels[overrun.reasonCode as ManagerDeadlineOverrunReasonCode] ?? overrun.reasonCode}
    </p>
    <p className="workflow-prewrap">{overrun.reasonDescription}</p>
    {!isExtension ? <p className="form-hint">Hậu kiểm sau khi giải phóng lịch không khóa lại trạng thái Sẵn sàng của quản lý vận hành.</p> : null}
    <Form form={form} layout="vertical" disabled={mutation.isPending}
      initialValues={{ approvedExtensionDays: overrun.requestedExtensionDays ?? undefined }}
      onFinish={values => mutation.mutate(values)}>
      {approved && isExtension ? <Form.Item name="approvedExtensionDays" label="Số ngày duyệt gia hạn (1–180 ngày)"
        extra={`Quản lý vận hành đề nghị ${overrun.requestedExtensionDays ?? '—'} ngày. Để trống để dùng đúng số ngày đã đề nghị.`}
        rules={[{ type: 'integer', min: 1, max: 180, message: 'Nhập số nguyên từ 1 đến 180 ngày.' }]}>
        <InputNumber min={1} max={180} precision={0} style={{ width: '100%' }} />
      </Form.Item> : null}
      <Form.Item name="reviewNote" label="Ghi chú quyết định của quản trị viên" rules={[{ required: true, whitespace: true, message: 'Nhập ghi chú quyết định.' }, { max: 500 }]}>
        <Input.TextArea rows={3} maxLength={500} showCount />
      </Form.Item>
    </Form>
    {mutation.isError ? <Alert showIcon type="error" title={workflowError(mutation.error)}
      description={mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}
  </Modal>
}
