import { Tag } from 'antd'
import type { OwnerSurveyInvoice } from './ownerOrderTypes'
import { money } from './paymentWorkflow'
import { DistanceSourceTag } from './PricingQuoteLines'
import { invoiceBreakdown } from './pricingWorkflow'
import { priceLabel } from './workflow'

type InvoiceCharges = Pick<OwnerSurveyInvoice, 'verifiedBillablePoleCount' | 'pricePerPole' | 'currency' | 'comboPricing' | 'totalAmount'
  | 'minimumTripFee' | 'travelFee' | 'distanceKm' | 'distanceSource'>

export function SurveyInvoiceChargeLines({ invoice }: { invoice: InvoiceCharges }) {
  const { comboPricing, currency } = invoice
  const poleLines = comboPricing ? <>
    <div><dt>Bản đồ nền</dt><dd>{comboPricing.mappingPoleCount.toLocaleString('vi-VN')} trụ × {priceLabel(comboPricing.mappingPricePerPole, currency)} = {money(comboPricing.mappingSubtotal, currency)}</dd></div>
    <div><dt>Sàng lọc bệnh</dt><dd>{comboPricing.plantHealthPoleCount.toLocaleString('vi-VN')} trụ × {priceLabel(comboPricing.plantHealthPricePerPole, currency)} = {money(comboPricing.plantHealthSubtotal, currency)}</dd></div>
  </> : <>
    <div><dt>Số trụ tính phí</dt><dd>{invoice.verifiedBillablePoleCount.toLocaleString('vi-VN')} trụ</dd></div>
    <div><dt>Đơn giá</dt><dd>{priceLabel(invoice.pricePerPole, currency)}</dd></div>
  </>

  // Bảng giá V3: phí dịch vụ = max(phí sàn, tiền theo trụ) + phí di chuyển. Chỉ diễn giải khi khớp đúng tổng BE đã chốt.
  const b = invoiceBreakdown(invoice)
  if (!b.hasDynamicLines || !b.consistent) return poleLines
  return <>
    {poleLines}
    {!comboPricing && !b.zeroPoles ? <div><dt>Tiền theo số trụ</dt><dd>{invoice.verifiedBillablePoleCount.toLocaleString('vi-VN')} trụ × {priceLabel(invoice.pricePerPole, currency)} = {money(b.poleTotal, currency)}</dd></div> : null}
    <div><dt>Phí dịch vụ</dt><dd>
      <strong>{money(b.serviceFee, currency)}</strong>
      {b.zeroPoles ? <div className="form-hint">Không có trụ tính phí nên không tính phí dịch vụ.</div>
        : <div className="form-hint">= max(phí sàn {money(b.floorFee, currency)}; tiền theo trụ {money(b.poleTotal, currency)}){b.floorApplied ? <> <Tag color="gold">Áp dụng phí sàn</Tag></> : null}</div>}
    </dd></div>
    {b.travelFee > 0 || invoice.distanceKm != null ? <div><dt>Phí di chuyển{invoice.distanceKm != null ? ` (${invoice.distanceKm.toLocaleString('vi-VN')} km)` : ''}</dt><dd>
      {money(b.travelFee, currency)}{invoice.distanceSource ? <> <DistanceSourceTag source={invoice.distanceSource} /></> : null}
    </dd></div> : null}
  </>
}

// Tổng − cọc đã khấu trừ − phần đã trả thêm = còn lại. paidAmount (BE caf5003) đã gồm cọc, nên phần trả thêm = paid − cọc.
export function SurveyInvoiceLines({ invoice }: { invoice: OwnerSurveyInvoice }) {
  const deposit = invoice.depositCreditedAmount ?? 0
  const otherPaid = Math.max(0, (invoice.paidAmount ?? 0) - deposit)
  const overpayment = invoice.overpaymentAmount ?? 0
  const withTravel = (invoice.travelFee ?? 0) > 0
  return <dl className="detail-list is-ledger">
    <div><dt>Phiên bản hóa đơn</dt><dd>{invoice.invoiceRevisionNumber}</dd></div>
    <SurveyInvoiceChargeLines invoice={invoice} />
    <div><dt>{withTravel ? 'Tổng tiền (gồm phí di chuyển)' : 'Tổng tiền dịch vụ'}</dt><dd>{money(invoice.totalAmount, invoice.currency)}</dd></div>
    {deposit > 0 ? <div><dt>Tiền cọc đã thanh toán</dt><dd>− {money(deposit, invoice.currency)}</dd></div> : null}
    {otherPaid > 0 ? <div><dt>Đã thanh toán thêm</dt><dd>− {money(otherPaid, invoice.currency)}</dd></div> : null}
    <div><dt>Số tiền còn lại</dt><dd><strong>{money(invoice.dueAmount, invoice.currency)}</strong></dd></div>
    {overpayment > 0 ? <div><dt>Tiền thừa</dt><dd>{money(overpayment, invoice.currency)}</dd></div> : null}
  </dl>
}
