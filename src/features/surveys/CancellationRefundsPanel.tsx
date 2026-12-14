import { useMutation, useQuery } from '@tanstack/react-query'
import { App, Button, Checkbox, Form, Input, Modal, Table, Tag } from 'antd'
import { useRef, useState } from 'react'
import { StatusNote } from '../../components/StatusNote'
import { money } from './paymentWorkflow'
import { mutationNeedsReload, SurveyMutationError } from './SurveyMutationError'
import { getCancellationRefunds, recordCancellationRefundTransfer, type CancellationRefund } from './systemOrderApi'
import { dateTime } from './workflow'

export const cancellationRefundStatusLabels: Record<string, string> = {
  PENDING: 'Chờ chuyển khoản', RESERVED: 'Chờ chuyển khoản', EXECUTING: 'Đang xử lý', COMPLETED: 'Đã hoàn tiền', CANCELLED: 'Đã hủy lệnh',
}
const statusColors: Record<string, string> = { PENDING: 'orange', RESERVED: 'orange', EXECUTING: 'blue', COMPLETED: 'green', CANCELLED: 'default' }
export const canRecordCancellationRefund = (refund: CancellationRefund) => ['PENDING', 'RESERVED', 'EXECUTING'].includes(refund.status)

// Chi tiết đơn của Admin: lệnh hoàn tiền sau khi hủy và thao tác ghi nhận đã chuyển khoản.
export function CancellationRefundsPanel({ token, orderId, orderNumber, cancelled }: { token: string; orderId: string; orderNumber: string; cancelled: boolean }) {
  const [transfer, setTransfer] = useState<CancellationRefund | null>(null)
  const query = useQuery({ queryKey: ['system-survey-order-cancellation-refunds', orderId], queryFn: ({ signal }) => getCancellationRefunds(token, orderId, signal), retry: false, enabled: cancelled })
  if (!cancelled) return null
  const refunds = query.data ?? []
  const pending = refunds.filter(canRecordCancellationRefund)
  return <section className="resource-panel workflow-section">
    <div className="resource-panel-heading"><div><strong>Hoàn tiền sau hủy đơn</strong><span>Khoản hoàn khi khách hủy trước hạn hoặc khi hủy do lỗi phía AgriDrone</span></div>
      <Button loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button></div>
    {query.isError ? <SurveyMutationError error={query.error} /> : null}
    {pending.length ? <StatusNote tone="waiting" title={`Còn ${pending.length} khoản cần chuyển khoản cho khách`}
      description="Hệ thống chưa lưu tài khoản nhận cho khoản hoàn khi hủy đơn. Liên hệ chủ vườn để lấy thông tin tài khoản trước khi chuyển." /> : null}
    <Table<CancellationRefund> rowKey="refundObligationId" dataSource={refunds} loading={query.isPending} pagination={false} size="small" scroll={{ x: 560 }}
      locale={{ emptyText: query.isError ? 'Chưa tải được lệnh hoàn' : 'Đơn không có khoản hoàn tiền' }} columns={[
        { title: 'Số tiền', render: (_, item) => <strong>{money(item.amount, item.currency)}</strong> },
        { title: 'Trạng thái', render: (_, item) => <Tag color={statusColors[item.status]}>{cancellationRefundStatusLabels[item.status] ?? item.status}</Tag> },
        { title: 'Hoàn tất lúc', render: (_, item) => item.completedAt ? dateTime(item.completedAt) : '—' },
        { title: '', width: 180, render: (_, item) => canRecordCancellationRefund(item)
          ? <Button type="primary" disabled={query.isFetching} onClick={() => setTransfer(item)}>Ghi nhận chuyển khoản</Button> : null },
      ]} />
    {transfer ? <RecordTransferModal token={token} orderId={orderId} orderNumber={orderNumber} refund={transfer} close={() => setTransfer(null)} refresh={async () => { await query.refetch() }} /> : null}
  </section>
}

function RecordTransferModal({ token, orderId, orderNumber, refund, close, refresh }: {
  token: string; orderId: string; orderNumber: string; refund: CancellationRefund; close: () => void; refresh: () => Promise<void>
}) {
  const { message } = App.useApp()
  const [reference, setReference] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  // Một operationId cho mỗi lần mở modal: gửi lại sau lỗi mạng vẫn là cùng một thao tác.
  const operationId = useRef(crypto.randomUUID())
  const submitting = useRef(false)
  const mutation = useMutation({
    retry: false,
    mutationFn: () => recordCancellationRefundTransfer(token, orderId, refund.refundObligationId, {
      operationId: operationId.current, transferReference: reference.trim(), amount: refund.amount,
    }),
    onSuccess: async () => { close(); void message.success('Đã ghi nhận hoàn tiền. Hệ thống đã gửi email báo cho khách.'); await refresh() },
    onSettled: () => { submitting.current = false },
  })
  const conflict = mutationNeedsReload(mutation.error)
  const blocked = mutation.isPending || conflict
  const ready = confirmed && reference.trim().length > 0
  return <Modal open title={`Ghi nhận hoàn tiền · ${orderNumber}`} okText="Ghi nhận đã chuyển" cancelText={conflict ? 'Đóng và tải lại' : 'Hủy'}
    confirmLoading={mutation.isPending} okButtonProps={{ disabled: blocked || !ready }} cancelButtonProps={{ disabled: mutation.isPending }}
    closable={!mutation.isPending} keyboard={!mutation.isPending} mask={{ closable: false }}
    onOk={() => { if (!blocked && ready && !submitting.current) { submitting.current = true; mutation.mutate() } }}
    onCancel={() => { if (conflict) void refresh(); close() }}>
    <StatusNote tone="waiting" title={`Số tiền cần hoàn: ${money(refund.amount, refund.currency)}`} description="Chuyển đúng số tiền này trong ứng dụng ngân hàng trước, sau đó ghi nhận mã giao dịch tại đây." />
    <Form layout="vertical" disabled={blocked}>
      <Form.Item label="Mã giao dịch ngân hàng" required htmlFor="cancellation-refund-reference">
        <Input id="cancellation-refund-reference" value={reference} maxLength={150} autoComplete="off" onChange={event => setReference(event.target.value)} />
      </Form.Item>
      <Checkbox checked={confirmed} onChange={event => setConfirmed(event.target.checked)}>Ngân hàng đã xác nhận chuyển khoản thành công.</Checkbox>
    </Form>
    <SurveyMutationError error={mutation.error} />
  </Modal>
}
