import { CheckCircleOutlined, ClockCircleOutlined, CloseCircleOutlined, LogoutOutlined, UploadOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Space, Table, Tag } from 'antd'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { StatusNote } from '../../components/StatusNote'
import {
  acceptAssignedOrder,
  checkoutAssignedOrder,
  declineAssignedOrder,
  getManagerOrderDeadlineOverruns,
  submitManagerDeadlineOverrun,
  uploadManagerOverrunEvidence,
} from './managerDeadlineApi'
import type {
  DeadlineEvidenceUploadResult,
  ManagerDeadlineOverrunKind,
  ManagerDeadlineOverrunReasonCode,
  ManagerDeadlineOverrunView,
} from './managerDeadlineTypes'
import {
  assignmentColor,
  assignmentStatusLabel,
  formatOverdueDuration,
  overrunKindLabels,
  overrunReasonCodeLabels,
  overrunReasonCodes,
  overrunReviewStatusColors,
  overrunReviewStatusLabels,
  validateOverrunEvidenceFile,
  validateSubmitOverrunBody,
} from './managerDeadlineWorkflow'
import type { AssignedOrder } from './orderTypes'
import { dateTime, operationFor, workflowError } from './workflow'

type Props = {
  token: string
  order: AssignedOrder
  consistent: boolean
  busy: boolean
  onChanged: () => Promise<void>
}

export function ManagerOrderAssignmentPanel({ token, order, consistent, busy, onChanged }: Props) {
  const { message } = App.useApp()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [modal, setModal] = useState<'accept' | 'decline' | 'checkout' | null>(null)
  const [overrunKind, setOverrunKind] = useState<ManagerDeadlineOverrunKind | null>(null)

  const status = order.assignmentStatus ?? null
  const isAssigned = status === 'ASSIGNED'
  const isAccepted = status === 'ACCEPTED'
  const isCheckedOut = status === 'CHECKED_OUT'
  const isOverdue = Boolean(order.isDeadlineOverdue)
  const canDecline = isAssigned && !order.currentAppointmentId

  const overruns = useQuery({
    queryKey: ['manager-order-deadline-overruns', order.surveyOrderId],
    queryFn: ({ signal }) => getManagerOrderDeadlineOverruns(token, order.surveyOrderId, signal),
    enabled: Boolean(status),
    retry: false,
  })

  async function refreshAll() {
    await Promise.all([
      onChanged(),
      client.invalidateQueries({ queryKey: ['manager-order-deadline-overruns', order.surveyOrderId] }),
      client.invalidateQueries({ queryKey: ['manager-my-schedule'] }),
    ])
  }

  const hasValidOverrunExplanation = (overruns.data ?? []).some(
    item => item.kind === 'OVERRUN_EXPLANATION' && item.reviewStatus !== 'REJECTED' &&
      (!order.currentFlightDeadlineAt || Date.parse(item.deadlineAtSubmissionUtc) === Date.parse(order.currentFlightDeadlineAt)),
  )

  return <>
    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading">
        <div>
          <strong>Phân công & Hạn hoàn thành lịch bay</strong>
          <span>Quản lý nhận đơn, hạn bay và giải phóng lịch sau khi bay xong</span>
        </div>
        <Space wrap>
          {status ? <Tag color={assignmentColor(status)}>{assignmentStatusLabel(status)}</Tag> : null}
          {isOverdue && !isCheckedOut ? <Tag color="red">Đã quá hạn bay</Tag> : null}
          {isCheckedOut ? <Tag color="green">Đã giải phóng lịch (Sẵn sàng)</Tag> : null}
        </Space>
      </div>

      <dl className="detail-list">
        <div><dt>Trạng thái phân công</dt><dd>{assignmentStatusLabel(status)}</dd></div>
        <div><dt>Hạn hoàn thành lịch bay</dt><dd>{order.currentFlightDeadlineAt ? <>{dateTime(order.currentFlightDeadlineAt)}{order.flightDeadlineDays ? ` (${order.flightDeadlineDays} ngày)` : ''}</> : 'Chưa áp dụng'}</dd></div>
        {order.acceptedAt ? <div><dt>Thời điểm nhận đơn</dt><dd>{dateTime(order.acceptedAt)}</dd></div> : null}
        {order.checkedOutAt ? <div><dt>Thời điểm giải phóng lịch</dt><dd>{dateTime(order.checkedOutAt)}</dd></div> : null}
      </dl>

      {isAssigned ? <StatusNote tone="waiting" title="Cần xác nhận nhận đơn trước khi đề xuất lịch bay"
        description="Hệ thống đang đánh dấu bạn ở trạng thái Đang bận. Hãy bấm Nhận đơn để bắt đầu đề xuất lịch bay, hoặc Từ chối kèm lý do để trả đơn và giải phóng lịch." /> : null}

      {isAccepted && isOverdue && !hasValidOverrunExplanation ? <Alert className="workflow-notice" type="warning" showIcon
        title="Đơn đã quá hạn hoàn thành lịch bay"
        description="Nếu cần đặt hoặc đổi lịch bay mới, hãy gửi Yêu cầu gia hạn (chờ quản trị viên duyệt). Nếu đã hoàn tất bay và chốt bộ dữ liệu đầu vào, hãy gửi Giải trình quá hạn kèm tệp minh chứng để mở khóa nút Giải phóng lịch ngay." /> : null}

      {isCheckedOut ? <StatusNote tone="success" title="Đã giải phóng lịch bay"
        description="Bạn đã trở về trạng thái Sẵn sàng nhận lịch bay cho đơn mới và vẫn giữ quyền kiểm duyệt kết quả, chốt hóa đơn cho đơn này." /> : null}

      <Space wrap className="workflow-toolbar">
        {isAssigned ? <Button type="primary" icon={<CheckCircleOutlined />} disabled={busy || !consistent} onClick={() => setModal('accept')}>Nhận đơn</Button> : null}
        {canDecline ? <Button danger icon={<CloseCircleOutlined />} disabled={busy || !consistent} onClick={() => setModal('decline')}>Từ chối nhận đơn</Button> : null}
        {isAccepted ? <Button type={order.canCheckout ? 'primary' : 'default'} icon={<LogoutOutlined />} disabled={busy || !consistent || !order.canCheckout} onClick={() => setModal('checkout')}>Giải phóng lịch bay</Button> : null}
        {isAccepted ? <Button icon={<ClockCircleOutlined />} disabled={busy} onClick={() => setOverrunKind('EXTENSION_REQUEST')}>Xin gia hạn hạn bay</Button> : null}
        {isAccepted && isOverdue ? <Button type="primary" ghost icon={<UploadOutlined />} disabled={busy} onClick={() => setOverrunKind('OVERRUN_EXPLANATION')}>Gửi giải trình quá hạn</Button> : null}
      </Space>

      {isAccepted && !order.canCheckout ? <p className="form-hint">
        {isOverdue && !hasValidOverrunExplanation
          ? 'Nút Giải phóng lịch bay sẽ mở ngay sau khi đơn hoàn tất bay/chốt dữ liệu đầu vào và bạn đã gửi Giải trình quá hạn kèm tệp minh chứng.'
          : 'Nút Giải phóng lịch bay chỉ mở sau khi hoàn tất bay và chốt bộ dữ liệu đầu vào (không còn chuyến bay đang diễn ra).'}
      </p> : null}

      {overruns.isError ? <Alert className="workflow-notice" type="warning" showIcon title="Không tải được lịch sử gia hạn / quá hạn" description={workflowError(overruns.error)} /> : null}
      {overruns.data && overruns.data.length > 0 ? <div className="workflow-section">
        <strong>Hồ sơ gia hạn & giải trình quá hạn ({overruns.data.length})</strong>
        <Table<ManagerDeadlineOverrunView> className="manager-schedule-table" rowKey="id" size="small" pagination={false} scroll={{ x: 860 }} dataSource={overruns.data} columns={[
          { title: 'Loại hồ sơ', render: (_, item) => <Tag>{overrunKindLabels[item.kind] ?? item.kind}</Tag> },
          { title: 'Lý do & Minh chứng', render: (_, item) => <>
            <div><strong>{overrunReasonCodeLabels[item.reasonCode as ManagerDeadlineOverrunReasonCode] ?? item.reasonCode}</strong></div>
            <div className="workflow-prewrap">{item.reasonDescription}</div>
            <div className="form-hint">Minh chứng: {item.evidenceSummary}</div>
          </> },
          { title: 'Gia hạn / Quá hạn', render: (_, item) => <>
            {item.requestedExtensionDays ? <div>Xin thêm: <strong>{item.requestedExtensionDays} ngày</strong></div> : null}
            {item.approvedExtensionDays ? <div>Duyệt thêm: <strong>{item.approvedExtensionDays} ngày</strong></div> : null}
            {item.newFlightDeadlineAt ? <div className="form-hint">Hạn mới: {dateTime(item.newFlightDeadlineAt)}</div> : null}
            {item.overdueDurationMinutes > 0 ? <div className="form-hint">{formatOverdueDuration(item.overdueDurationMinutes)}</div> : null}
          </> },
          { title: 'Trạng thái duyệt', render: (_, item) => <>
            <Tag color={overrunReviewStatusColors[item.reviewStatus] ?? 'default'}>{overrunReviewStatusLabels[item.reviewStatus] ?? item.reviewStatus}</Tag>
            {item.reviewNote ? <div className="form-hint workflow-prewrap">Quản trị viên: {item.reviewNote}</div> : null}
            {item.reviewedAt ? <div className="form-hint">{dateTime(item.reviewedAt)}</div> : null}
          </> },
          { title: 'Gửi lúc', render: (_, item) => dateTime(item.submittedAt) },
        ]} />
      </div> : null}
    </section>

    {modal === 'accept' ? <AssignmentActionModal
      title="Xác nhận nhận đơn khảo sát"
      description="Sau khi nhận đơn, bạn có thể đề xuất lịch bay cho chủ vườn và triển khai khảo sát."
      okText="Xác nhận nhận đơn"
      fieldLabel="Ghi chú nhận đơn (không bắt buộc)"
      required={false}
      onSubmit={(textValue, operationId) => acceptAssignedOrder(token, order.surveyOrderId, { expectedOrderVersion: order.orderVersion, operationId, note: textValue || null })}
      onSuccess={async () => {
        void message.success('Đã xác nhận nhận đơn khảo sát.')
        setModal(null)
        await refreshAll()
      }}
      onClose={() => setModal(null)}
    /> : null}

    {modal === 'decline' ? <AssignmentActionModal
      title="Từ chối nhận đơn khảo sát"
      description="Đơn sẽ được trả về cho quản trị viên phân công lại và trạng thái của bạn sẽ trở về Sẵn sàng."
      okText="Xác nhận từ chối"
      danger
      fieldLabel="Lý do từ chối"
      required
      onSubmit={(textValue, operationId) => declineAssignedOrder(token, order.surveyOrderId, { expectedOrderVersion: order.orderVersion, operationId, reason: textValue })}
      onSuccess={async () => {
        void message.success('Đã từ chối đơn và giải phóng trạng thái Sẵn sàng.')
        setModal(null)
        await Promise.all([
          client.invalidateQueries({ queryKey: ['manager-orders'] }),
          client.invalidateQueries({ queryKey: ['manager-my-schedule'] }),
        ])
        navigate('/manager/orders', { replace: true })
      }}
      onClose={() => setModal(null)}
    /> : null}

    {modal === 'checkout' ? <AssignmentActionModal
      title="Giải phóng lịch bay"
      description="Trạng thái của bạn sẽ chuyển về Sẵn sàng để nhận lịch bay cho đơn mới. Bạn vẫn giữ quyền kiểm duyệt kết quả và chốt hóa đơn cho đơn này."
      okText="Xác nhận giải phóng lịch"
      fieldLabel="Ghi chú bàn giao bay (không bắt buộc)"
      required={false}
      onSubmit={(textValue, operationId) => checkoutAssignedOrder(token, order.surveyOrderId, { expectedOrderVersion: order.orderVersion, operationId, note: textValue || null })}
      onSuccess={async () => {
        void message.success('Đã giải phóng lịch bay thành công. Trạng thái của bạn hiện là Sẵn sàng.')
        setModal(null)
        await refreshAll()
      }}
      onClose={() => setModal(null)}
    /> : null}

    {overrunKind ? <SubmitOverrunModal
      token={token}
      orderId={order.surveyOrderId}
      initialKind={overrunKind}
      isOverdue={isOverdue}
      onSuccess={async () => {
        void message.success(overrunKind === 'EXTENSION_REQUEST' ? 'Đã gửi yêu cầu gia hạn hạn bay cho quản trị viên.' : 'Đã gửi giải trình quá hạn. Bạn có thể bấm Giải phóng lịch bay nếu đơn đã đủ điều kiện.')
        setOverrunKind(null)
        await refreshAll()
      }}
      onClose={() => setOverrunKind(null)}
    /> : null}
  </>
}

function AssignmentActionModal({
  title, description, okText, danger = false, fieldLabel, required, onSubmit, onSuccess, onClose,
}: {
  title: string
  description: string
  okText: string
  danger?: boolean
  fieldLabel: string
  required: boolean
  onSubmit: (value: string, operationId: string) => Promise<unknown>
  onSuccess: () => Promise<void>
  onClose: () => void
}) {
  const [form] = Form.useForm<{ text: string }>()
  const opRef = useRef<ReturnType<typeof operationFor> | null>(null)
  const mutation = useMutation({
    mutationFn: async (values: { text?: string }) => {
      const cleaned = (values.text ?? '').trim()
      if (required && !cleaned) throw new Error(`Vui lòng nhập ${fieldLabel.toLowerCase()}.`)
      opRef.current = operationFor(opRef.current, { title, cleaned })
      return onSubmit(cleaned, opRef.current.key)
    },
    onSuccess,
  })
  return <Modal open title={title} okText={okText} cancelText="Hủy" confirmLoading={mutation.isPending}
    okButtonProps={{ danger }} onOk={() => form.submit()} onCancel={() => { if (!mutation.isPending) onClose() }}
    closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
    <p>{description}</p>
    <Form form={form} layout="vertical" disabled={mutation.isPending} onFinish={values => mutation.mutate(values)}>
      <Form.Item name="text" label={fieldLabel} rules={[
        ...(required ? [{ required: true, whitespace: true, message: `Vui lòng nhập ${fieldLabel.toLowerCase()}.` }] : []),
        { max: 500, message: 'Tối đa 500 ký tự.' },
      ]}>
        <Input.TextArea rows={3} maxLength={500} showCount />
      </Form.Item>
    </Form>
    {mutation.isError ? <Alert showIcon type="error" title={workflowError(mutation.error)}
      description={mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}
  </Modal>
}

type OverrunFormValues = {
  kind: ManagerDeadlineOverrunKind
  reasonCode: ManagerDeadlineOverrunReasonCode
  reasonDescription: string
  evidenceSummary: string
  requestedExtensionDays?: number | null
}

function SubmitOverrunModal({
  token, orderId, initialKind, isOverdue, onSuccess, onClose,
}: {
  token: string
  orderId: string
  initialKind: ManagerDeadlineOverrunKind
  isOverdue: boolean
  onSuccess: () => Promise<void>
  onClose: () => void
}) {
  const [form] = Form.useForm<OverrunFormValues>()
  const selectedKind = Form.useWatch('kind', form) ?? initialKind
  const [evidence, setEvidence] = useState<DeadlineEvidenceUploadResult | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const opRef = useRef<ReturnType<typeof operationFor> | null>(null)

  const upload = useMutation({
    mutationFn: (file: File) => uploadManagerOverrunEvidence(token, orderId, file),
    onSuccess: result => { setEvidence(result); setFileError(null) },
  })

  const submit = useMutation({
    mutationFn: async (values: OverrunFormValues) => {
      if (!evidence) throw new Error('Vui lòng tải tệp minh chứng (PNG, JPEG hoặc PDF ≤ 5 MB) trước khi gửi.')
      const payload = {
        kind: values.kind,
        reasonCode: values.reasonCode,
        reasonDescription: values.reasonDescription.trim(),
        evidenceReference: evidence.evidenceReference,
        evidenceSummary: values.evidenceSummary.trim(),
        requestedExtensionDays: values.kind === 'EXTENSION_REQUEST' ? Number(values.requestedExtensionDays) : null,
      }
      opRef.current = operationFor(opRef.current, payload)
      const fullBody = { ...payload, operationId: opRef.current.key }
      const err = validateSubmitOverrunBody(fullBody)
      if (err) throw new Error(err)
      return submitManagerDeadlineOverrun(token, orderId, fullBody)
    },
    onSuccess,
  })

  function onFileSelected(file: File | undefined) {
    if (!file) return
    const validationError = validateOverrunEvidenceFile(file)
    if (validationError) {
      setFileError(validationError)
      return
    }
    setFileError(null)
    upload.mutate(file)
  }

  return <Modal open width={620} title={selectedKind === 'EXTENSION_REQUEST' ? 'Xin gia hạn hạn hoàn thành lịch bay' : 'Gửi giải trình quá hạn bay'}
    okText="Gửi hồ sơ" cancelText="Hủy" confirmLoading={submit.isPending}
    okButtonProps={{ disabled: upload.isPending || !evidence }}
    onOk={() => form.submit()} onCancel={() => { if (!submit.isPending && !upload.isPending) onClose() }}
    closable={!submit.isPending && !upload.isPending} mask={{ closable: !submit.isPending && !upload.isPending }}>
    <p>{selectedKind === 'EXTENSION_REQUEST'
      ? 'Yêu cầu gia hạn cần quản trị viên phê duyệt trước khi bạn có thể đề xuất hoặc đổi lịch bay vượt mốc hạn hiện tại.'
      : 'Sau khi gửi giải trình quá hạn kèm minh chứng hợp lệ, bạn được mở khóa nút Giải phóng lịch bay ngay; hồ sơ sẽ được quản trị viên hậu kiểm.'}</p>
    <Form form={form} layout="vertical" disabled={submit.isPending}
      initialValues={{ kind: initialKind, reasonCode: 'WEATHER_ADVERSE', requestedExtensionDays: initialKind === 'EXTENSION_REQUEST' ? 3 : null }}
      onFinish={values => submit.mutate(values)}>
      <Form.Item name="kind" label="Loại hồ sơ" rules={[{ required: true }]}>
        <Select options={[
          { value: 'EXTENSION_REQUEST', label: overrunKindLabels.EXTENSION_REQUEST },
          { value: 'OVERRUN_EXPLANATION', label: overrunKindLabels.OVERRUN_EXPLANATION, disabled: !isOverdue },
        ]} />
      </Form.Item>
      {selectedKind === 'EXTENSION_REQUEST' ? <Form.Item name="requestedExtensionDays" label="Số ngày xin gia hạn thêm (1–90 ngày)"
        rules={[{ required: true, message: 'Nhập số ngày xin gia hạn.' }, { type: 'integer', min: 1, max: 90, message: 'Nhập số nguyên từ 1 đến 90 ngày.' }]}>
        <InputNumber min={1} max={90} precision={0} style={{ width: '100%' }} />
      </Form.Item> : null}
      <Form.Item name="reasonCode" label="Mã lý do" rules={[{ required: true, message: 'Chọn mã lý do.' }]}>
        <Select options={overrunReasonCodes.map(code => ({ value: code, label: overrunReasonCodeLabels[code] }))} />
      </Form.Item>
      <Form.Item name="reasonDescription" label="Mô tả chi tiết lý do (10–1000 ký tự)"
        rules={[{ required: true, whitespace: true, message: 'Nhập mô tả lý do.' }, { min: 10, max: 1000, message: 'Nhập từ 10 đến 1000 ký tự.' }]}>
        <Input.TextArea rows={3} maxLength={1000} showCount />
      </Form.Item>
      <Form.Item label="Tệp minh chứng (PNG, JPEG hoặc PDF tối đa 5 MB)" required>
        <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
          disabled={upload.isPending || submit.isPending}
          onChange={e => onFileSelected(e.target.files?.[0])} />
        {upload.isPending ? <p className="form-hint">Đang tải minh chứng lên kho lưu trữ…</p> : null}
        {evidence ? <p className="form-hint">Đã tải lên: <strong>{evidence.contentType}</strong> ({Math.round(evidence.sizeBytes / 1024)} KB)</p> : null}
        {fileError ? <Alert className="workflow-notice" showIcon type="error" title={fileError} /> : null}
        {upload.isError ? <Alert className="workflow-notice" showIcon type="error" title={workflowError(upload.error)} /> : null}
      </Form.Item>
      <Form.Item name="evidenceSummary" label="Tóm tắt minh chứng (5–300 ký tự)"
        rules={[{ required: true, whitespace: true, message: 'Nhập tóm tắt minh chứng.' }, { min: 5, max: 300, message: 'Nhập từ 5 đến 300 ký tự.' }]}>
        <Input maxLength={300} placeholder="Ví dụ: Bản tin cảnh báo mưa bão & ảnh chụp thực địa" />
      </Form.Item>
    </Form>
    {submit.isError ? <Alert showIcon type="error" title={workflowError(submit.error)}
      description={submit.error instanceof ApiError && submit.error.code ? <code>{submit.error.code}</code> : undefined} /> : null}
  </Modal>
}
