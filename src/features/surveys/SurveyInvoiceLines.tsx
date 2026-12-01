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

export function SurveyInvoiceLines({ invoice }: { invoice: OwnerSurveyInvoice }) {
  return <dl className="detail-list">
    <div><dt>Phiên bản hóa đơn</dt><dd>{invoice.invoiceRevisionNumber}</dd></div>
    <SurveyInvoiceChargeLines invoice={invoice} />
    <div><dt>Tổng tiền dịch vụ</dt><dd>{money(invoice.totalAmount, invoice.currency)}</dd></div>
    <div><dt>Số tiền còn lại</dt><dd>{money(invoice.dueAmount, invoice.currency)}</dd></div>
  </dl>
}
