import type { OwnerSurveyInvoice } from './ownerOrderTypes'
import { money } from './paymentWorkflow'
import { priceLabel } from './workflow'

type InvoiceCharges = Pick<OwnerSurveyInvoice, 'verifiedBillablePoleCount' | 'pricePerPole' | 'currency' | 'comboPricing'>

export function SurveyInvoiceChargeLines({ invoice }: { invoice: InvoiceCharges }) {
  const { comboPricing, currency } = invoice
  if (comboPricing) {
    return <>
      <div><dt>Bản đồ nền</dt><dd>{comboPricing.mappingPoleCount.toLocaleString('vi-VN')} trụ × {priceLabel(comboPricing.mappingPricePerPole, currency)} = {money(comboPricing.mappingSubtotal, currency)}</dd></div>
      <div><dt>Sàng lọc bệnh</dt><dd>{comboPricing.plantHealthPoleCount.toLocaleString('vi-VN')} trụ × {priceLabel(comboPricing.plantHealthPricePerPole, currency)} = {money(comboPricing.plantHealthSubtotal, currency)}</dd></div>
    </>
  }
  return <>
    <div><dt>Số trụ tính phí</dt><dd>{invoice.verifiedBillablePoleCount.toLocaleString('vi-VN')} trụ</dd></div>
    <div><dt>Đơn giá</dt><dd>{priceLabel(invoice.pricePerPole, currency)}</dd></div>
  </>
}

// Tổng − cọc đã khấu trừ − phần đã trả thêm = còn lại. paidAmount (BE caf5003) đã gồm cọc, nên phần trả thêm = paid − cọc.
export function SurveyInvoiceLines({ invoice }: { invoice: OwnerSurveyInvoice }) {
  const deposit = invoice.depositCreditedAmount ?? 0
  const otherPaid = Math.max(0, (invoice.paidAmount ?? 0) - deposit)
  const overpayment = invoice.overpaymentAmount ?? 0
  return <dl className="detail-list">
    <div><dt>Phiên bản hóa đơn</dt><dd>{invoice.invoiceRevisionNumber}</dd></div>
    <SurveyInvoiceChargeLines invoice={invoice} />
    <div><dt>Tổng tiền dịch vụ</dt><dd>{money(invoice.totalAmount, invoice.currency)}</dd></div>
    {deposit > 0 ? <div><dt>Tiền cọc đã thanh toán</dt><dd>− {money(deposit, invoice.currency)}</dd></div> : null}
    {otherPaid > 0 ? <div><dt>Đã thanh toán thêm</dt><dd>− {money(otherPaid, invoice.currency)}</dd></div> : null}
    <div><dt>Số tiền còn lại</dt><dd><strong>{money(invoice.dueAmount, invoice.currency)}</strong></dd></div>
    {overpayment > 0 ? <div><dt>Tiền thừa</dt><dd>{money(overpayment, invoice.currency)}</dd></div> : null}
  </dl>
}
