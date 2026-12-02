import { Tag } from 'antd'
import { money } from './paymentWorkflow'

export type OrderPaymentSource = {
  status: string
  currency?: string
  depositAmount?: number | null
  invoiceTotalAmount?: number | null
  paidAmount?: number
  dueAmount?: number | null
}

// Tóm tắt thanh toán của một đơn V3 trong bảng (admin và Chủ vườn dùng chung).
// Chưa chốt hóa đơn: hiện tiền cọc; đã chốt: đã thu / tổng và phần còn lại.
export function OrderPaymentSummary({ order }: { order: OrderPaymentSource }) {
  const currency = order.currency ?? 'VND'
  const paid = order.paidAmount ?? 0
  if (order.invoiceTotalAmount == null) return <>
    {order.depositAmount != null ? <div>{order.status === 'AWAITING_DEPOSIT' ? 'Cần cọc' : 'Cọc'} {money(order.depositAmount, currency)}</div> : null}
    {paid > 0 ? <div className="form-hint">Đã thu {money(paid, currency)}</div> : null}
    <div className="form-hint">Chưa chốt hóa đơn</div>
  </>
  return <>
    <div>{money(paid, currency)} <span className="form-hint">/ {money(order.invoiceTotalAmount, currency)}</span></div>
    {order.dueAmount ? <div className="form-hint">Còn lại {money(order.dueAmount, currency)}</div> : <Tag color="green">Đã thanh toán đủ</Tag>}
  </>
}

// Một dòng chữ ngắn cho thẻ/dashboard: số còn phải trả, tiền cọc cần trả hoặc đã thanh toán đủ.
export function orderPaymentText(order: OrderPaymentSource) {
  const currency = order.currency ?? 'VND'
  const paid = order.paidAmount ?? 0
  if (order.invoiceTotalAmount != null) return order.dueAmount ? `Còn lại ${money(order.dueAmount, currency)}` : 'Đã thanh toán đủ'
  if (order.status === 'AWAITING_DEPOSIT' && order.depositAmount) return `Cần cọc ${money(order.depositAmount, currency)}`
  return paid > 0 ? `Đã trả ${money(paid, currency)}` : null
}
