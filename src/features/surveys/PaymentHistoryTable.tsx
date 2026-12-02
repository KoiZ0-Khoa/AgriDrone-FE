import { Table, Tag } from 'antd'
import { CopyReference } from '../../components/RecordReference'
import { money, paymentIsPaid, paymentPurposeLabels, paymentStatusLabels, type PaymentHistoryItem } from './paymentWorkflow'
import { dateTime } from './workflow'

// Bảng lịch sử thanh toán của một đơn (Chủ vườn và System Admin dùng chung).
export function PaymentHistoryTable({ payments, loading, failed }: { payments: PaymentHistoryItem[]; loading: boolean; failed: boolean }) {
  return <Table<PaymentHistoryItem> rowKey="surveyPaymentId" loading={loading} dataSource={payments} pagination={false} scroll={{ x: 650 }} locale={{ emptyText: failed ? 'Chưa tải được lịch sử.' : 'Chưa có giao dịch.' }} columns={[
    { title: 'Khoản thanh toán', render: (_, item) => paymentPurposeLabels[item.purpose] ?? item.purpose },
    { title: 'Số tiền', render: (_, item) => money(item.amount, item.currency) },
    { title: 'Trạng thái', render: (_, item) => <Tag color={paymentIsPaid(item.status) ? 'success' : item.status === 'FAILED' ? 'error' : 'default'}>{paymentStatusLabels[item.status] ?? item.status}</Tag> },
    { title: 'Thời điểm', render: (_, item) => dateTime(item.confirmedAt ?? item.createdAt) },
  ]} expandable={{ expandedRowRender: item => <><CopyReference value={item.providerReference ?? item.surveyPaymentId} label="Sao chép mã giao dịch" /><p>Cổng thanh toán: {item.provider}</p>{item.events.map((event, index) => <p key={index}>{event.eventType} · {dateTime(event.occurredAt)}</p>)}</> }} />
}
