import { StatusNote } from '../../components/StatusNote'
import type { SurveyRequestQuote } from './pricingApi'
import { PricingQuoteLines } from './PricingQuoteLines'

// Biên nhận sau khi gửi: tiền cọc đã được BE chốt theo bảng giá tại thời điểm gửi (quote snapshot).
export function SurveyReceiptQuote({ quote }: { quote: SurveyRequestQuote }) {
  const version = quote.pricingConfigVersion
  return <div className="pricing-receipt-quote">
    <StatusNote tone="neutral"
      title={version != null && version > 0 ? `Tiền cọc đã được chốt theo bảng giá v${version}` : 'Tiền cọc đã được chốt theo bảng giá hiện hành'}
      description="Khi yêu cầu được duyệt, đơn khảo sát giữ đúng số tiền cọc này. Tổng cuối tính theo số trụ thực tế." />
    <PricingQuoteLines depositLabel="Tiền cọc đã chốt" values={{
      distanceKm: quote.distanceKm ?? null,
      distanceSource: quote.distanceSource ?? null,
      serviceFee: quote.estimatedServiceFee ?? null,
      travelFee: quote.travelFee ?? null,
      totalInvoice: quote.indicativeTotalAmount ?? null,
      depositServicePart: quote.depositServicePart ?? null,
      depositAmount: quote.depositAmount,
      remaining: quote.indicativeTotalAmount != null ? Math.max(0, quote.indicativeTotalAmount - quote.depositAmount) : null,
    }} />
    {quote.distanceSource === 'FALLBACK_HAVERSINE' ? <p className="pricing-audit">Khoảng cách đang là ước tính; AgriDrone có thể điều chỉnh khi xét duyệt.</p> : null}
  </div>
}
