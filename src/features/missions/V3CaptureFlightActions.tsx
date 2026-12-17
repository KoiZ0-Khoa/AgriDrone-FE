import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, Modal } from 'antd'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ManagerAttemptFieldCheckinModal } from '../surveys/FieldCheckinEvidencePanel'
import { fieldCheckinStatusLabels } from '../surveys/fieldCheckinWorkflow'
import { getAssignedOrder } from '../surveys/orderApi'
import { ownerGuid, validOwnerVersion } from '../surveys/ownerOrderWorkflow'
import { SurveyMutationError } from '../surveys/SurveyMutationError'
import { completeCaptureFlight, failCaptureFlight, getCaptureAttempts, postponeCaptureAfterPreflightFailure, startCaptureFlight } from '../surveys/v3Api'
import { v3OperationFor, v3ServiceKind, type V3Operation } from '../surveys/v3Workflow'
import { workflowError } from '../surveys/workflow'
import { ApiError } from '../../api/client'
import { StatusNote } from '../../components/StatusNote'
import { ActionModal } from '../../management/ActionModal'
import { text, type Action } from '../../management/actions'
import { dateTime } from './missionWorkflow'

type FlightAction = 'start' | 'complete' | 'fail'
const titles: Record<FlightAction, string> = { start: 'Bắt đầu bay', complete: 'Kết thúc chuyến bay', fail: 'Báo lỗi chuyến bay' }

export function V3CaptureFlightActions({ token, orderId, farmId, missionId, missionVersion, scheduled, preflightSuitable, refreshMission }: {
  token: string; orderId: string; farmId: string; missionId: string; missionVersion?: number; scheduled: boolean
  preflightSuitable: boolean | null | undefined; refreshMission: () => Promise<void>
}) {
  const { message } = App.useApp()
  const client = useQueryClient()
  const [confirmation, setConfirmation] = useState<{ action: FlightAction; orderVersion: number; attemptVersion: number } | null>(null)
  const [postponement, setPostponement] = useState<Action | null>(null)
  const [checkinModalOpen, setCheckinModalOpen] = useState(false)
  const [failureReason, setFailureReason] = useState('')
  const [evidence, setEvidence] = useState('')
  const operation = useRef<V3Operation | null>(null)
  const submittedAt = useRef<string | null>(null)
  const submitting = useRef(false)
  const enabled = ownerGuid(orderId)
  const order = useQuery({ queryKey: ['manager-order-context', orderId], queryFn: ({ signal }) => getAssignedOrder(token, orderId, signal), enabled, retry: false })
  const attempts = useQuery({ queryKey: ['capture-attempts', orderId], queryFn: ({ signal }) => getCaptureAttempts(token, orderId, signal), enabled, retry: false })
  const attempt = attempts.data?.find(item => item.missionId === missionId)
  const orderVersion = order.data?.orderVersion ?? 0
  const attemptVersion = attempt?.version ?? 0
  const linked = order.data?.surveyOrderId === orderId && order.data.farmId === farmId && !!v3ServiceKind(order.data.surveyServiceCode) && !!attempt && ownerGuid(attempt.captureAttemptId)
  const captureReady = scheduled && order.data?.status === 'READY_FOR_CAPTURE' && (attempt?.status === 'PLANNED' || attempt?.status === 'PREFLIGHT_READY')
  const canStart = captureReady && preflightSuitable === true
  const appointmentId = order.data?.currentAppointmentId ?? ''
  const appointmentVersion = order.data?.currentAppointmentVersion ?? 0
  const expectedMissionVersion = missionVersion ?? 0
  const canPostpone = captureReady && preflightSuitable === false && order.data?.currentAppointmentStatus === 'CONFIRMED' &&
    ownerGuid(appointmentId) && validOwnerVersion(appointmentVersion) && validOwnerVersion(expectedMissionVersion)
  const canEnd = !scheduled && order.data?.status === 'CAPTURING' && attempt?.status === 'IN_FLIGHT'
  const busy = order.isFetching || attempts.isFetching
  const stale = !!confirmation && (orderVersion !== confirmation.orderVersion || attemptVersion !== confirmation.attemptVersion)
  const ready = linked && !busy && !order.isError && !attempts.isError && validOwnerVersion(orderVersion) && validOwnerVersion(attemptVersion)
  async function refresh() {
    await Promise.all([order.refetch(), attempts.refetch(), refreshMission(), client.invalidateQueries({ queryKey: ['manager-order-scope', orderId] }), client.invalidateQueries({ queryKey: ['manager-orders'] })])
  }
  const mutation = useMutation({
    retry: false,
    mutationFn: async (action: FlightAction) => {
      if (!ready || stale || !attempt || (action === 'start' ? !canStart : !canEnd)) throw new Error('Đơn hoặc lần bay đã thay đổi. Tải lại trước khi tiếp tục.')
      const expected = { expectedOrderVersion: orderVersion, expectedAttemptVersion: attemptVersion }
      async function identify(body: object) {
        const next = await v3OperationFor(operation.current, body)
        operation.current = next
        return { operationId: next.operationId, payloadFingerprint: next.payloadFingerprint }
      }
      if (action === 'start') {
        const body = { ...expected, missionId }
        return startCaptureFlight(token, orderId, attempt.captureAttemptId, { ...body, ...await identify(body) })
      }
      submittedAt.current ??= new Date().toISOString()
      if (action === 'complete') {
        const body = {
          ...expected,
          endedAt: submittedAt.current,
          flightCompletedReceipt: 'System Manager xác nhận chuyến bay đã kết thúc.',
        }
        return completeCaptureFlight(token, orderId, attempt.captureAttemptId, { ...body, ...await identify(body) })
      }
      const body = { ...expected, failedAt: submittedAt.current, failureReason: failureReason.trim(), failureIncidentEvidence: evidence.trim() }
      return failCaptureFlight(token, orderId, attempt.captureAttemptId, { ...body, ...await identify(body) })
    },
    onSuccess: async (_result, action) => {
      setConfirmation(null)
      await refresh()
      void message.success(`Đã ghi nhận ${titles[action].toLowerCase()} cho lần bay.`)
    },
    onError: async error => { if (error instanceof ApiError && error.status === 409) await refresh() },
    onSettled: () => { submitting.current = false },
  })
  function open(action: FlightAction) {
    mutation.reset()
    operation.current = null
    submittedAt.current = null
    setFailureReason('')
    setEvidence('')
    setConfirmation({ action, orderVersion, attemptVersion })
  }
  function openPostponement() {
    if (!ready || !canPostpone || !attempt) return
    const attemptId = attempt.captureAttemptId
    let operation: V3Operation | null = null
    setPostponement({
      title: 'Hoãn lịch bay',
      description: 'Lần bay hiện tại sẽ được hủy và đơn chuyển về chờ lịch hẹn mới. Khoản cọc được giữ nguyên.',
      submitLabel: 'Xác nhận hoãn lịch',
      fields: [{ key: 'reason', label: 'Lý do hoãn lịch', kind: 'multiline', max: 500 }],
      run: async values => {
        const body = {
          appointmentId, expectedAppointmentVersion: appointmentVersion, expectedMissionVersion,
          expectedOrderVersion: orderVersion, expectedAttemptVersion: attemptVersion, reason: text(values, 'reason'),
        }
        operation = await v3OperationFor(operation, body)
        const result = await postponeCaptureAfterPreflightFailure(token, orderId, attemptId, { ...body, operationId: operation.operationId })
        if (!result.success || result.orderId !== orderId || result.attemptId !== attemptId) throw new Error('Chưa xác nhận được việc hoãn lịch. Tải lại để kiểm tra trạng thái đơn.')
      },
      after: refresh,
      success: 'Đã hoãn lịch bay. Đơn đang chờ lịch hẹn mới.',
    })
  }
  if (!enabled) return <StatusNote title="Chưa mở được thao tác bay" description="Mở nhiệm vụ từ đơn khảo sát để thực hiện chuyến bay." extra={<Link to="/manager/orders">Đơn khảo sát được giao</Link>} />
  if (order.isError || attempts.isError) return <Alert type="error" showIcon title="Không tải được đơn hoặc lần bay" description={workflowError(order.error ?? attempts.error)} action={<Button onClick={() => { void refresh() }}>Tải lại</Button>} />
  if (order.isPending || attempts.isPending) return <p className="form-hint">Đang tải lần bay…</p>
  if (!linked) return <Alert type="warning" showIcon title="Nhiệm vụ không thuộc lần bay của đơn này." />
  const selected = confirmation?.action
  const missingFailureDetails = selected === 'fail' && (!failureReason.trim() || !evidence.trim())
  const checkinKnown = typeof attempt.hasValidFieldCheckin === 'boolean'
  const hasFieldCheckin = attempt.hasValidFieldCheckin === true
  return <>
    {scheduled && preflightSuitable !== true ? <p className="form-hint">Cần checklist có kết quả phù hợp để bắt đầu bay.</p> : null}
    {scheduled && checkinKnown ? (
      hasFieldCheckin ? (
        <StatusNote
          tone={attempt.latestFieldCheckinStatus === 'FLAGGED_OUT_OF_RANGE' ? 'waiting' : 'success'}
          title={attempt.latestFieldCheckinStatus ? fieldCheckinStatusLabels[attempt.latestFieldCheckinStatus] : 'Đã xác minh hiện trường'}
          description={attempt.latestFieldCheckinAt
            ? `Đã ghi nhận ảnh hiện trường trên ứng dụng di động lúc ${dateTime(attempt.latestFieldCheckinAt)}.`
            : 'Đã ghi nhận ảnh hiện trường trên ứng dụng di động.'}
          extra={<Button onClick={() => setCheckinModalOpen(true)}>Xem ảnh xác minh</Button>}
        />
      ) : (
        <Alert className="workflow-notice" type="warning" showIcon
          title="Chưa xác minh hiện trường trên ứng dụng di động"
          description="Hãy mở ứng dụng di động để chụp ảnh xác minh tại nông trại kèm vị trí GPS trước khi cất cánh. Trạng thái sẽ tự động cập nhật ngay khi gửi xong." />
      )
    ) : null}
    <div className="flight-action-bar">
      {scheduled ? <Button type="primary" disabled={!ready || !canStart} onClick={() => open('start')}>{titles.start}</Button> : <>
        <Button type="primary" disabled={!ready || !canEnd} onClick={() => open('complete')}>{titles.complete}</Button>
        <Button danger disabled={!ready || !canEnd} onClick={() => open('fail')}>{titles.fail}</Button>
      </>}
      {!scheduled && checkinKnown && (hasFieldCheckin || attempt.latestFieldCheckinAt) ? (
        <Button onClick={() => setCheckinModalOpen(true)}>Xem ảnh xác minh</Button>
      ) : null}
      {canPostpone ? <Button disabled={!ready} onClick={openPostponement}>Hoãn lịch bay</Button> : null}
    </div>
    {checkinModalOpen ? (
      <ManagerAttemptFieldCheckinModal
        token={token}
        orderId={orderId}
        attemptId={attempt.captureAttemptId}
        attemptIndex={attempt.attemptIndex}
        onClose={() => setCheckinModalOpen(false)}
      />
    ) : null}
    {postponement ? <ActionModal action={postponement} close={() => setPostponement(null)} /> : null}
    <Modal open={!!confirmation} title={selected ? titles[selected] : undefined} okText="Xác nhận" cancelText="Hủy"
      confirmLoading={mutation.isPending} closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}
      cancelButtonProps={{ disabled: mutation.isPending }} okButtonProps={{ danger: selected === 'fail', disabled: !ready || stale || missingFailureDetails || (selected === 'start' ? !canStart : !canEnd) }}
      onCancel={() => { if (!mutation.isPending) setConfirmation(null) }}
      onOk={() => {
        if (!selected || !ready || stale || missingFailureDetails || submitting.current) return
        submitting.current = true
        mutation.mutate(selected)
      }}>
      {selected === 'start' ? <p>Máy chủ sẽ kiểm tra lịch hẹn, khoản cọc, drone, checklist và xác minh check-in hiện trường trước khi ghi nhận bắt đầu bay.</p> : null}
      {selected === 'complete' ? <p>Xác nhận drone đã hạ cánh và chuyến bay đã kết thúc.</p> : null}
      {selected === 'fail' ? <Form layout="vertical">
        <Form.Item label="Lý do sự cố" required>
          <Input.TextArea maxLength={500} value={failureReason} disabled={mutation.isPending || !!submittedAt.current} onChange={event => setFailureReason(event.target.value)} />
        </Form.Item>
        <Form.Item label="Bằng chứng sự cố" required>
          <Input.TextArea maxLength={500} value={evidence} disabled={mutation.isPending || !!submittedAt.current} onChange={event => setEvidence(event.target.value)} />
        </Form.Item>
      </Form> : null}
      {submittedAt.current ? <p className="form-hint">Thời điểm ghi nhận {dateTime(submittedAt.current)}</p> : null}
      {stale ? <Alert type="warning" showIcon title="Đơn hoặc lần bay đã đổi phiên bản. Mở lại thao tác để kiểm tra." /> : null}
      <SurveyMutationError error={mutation.error} />
    </Modal>
  </>
}
