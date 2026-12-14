import type { OrderPricingFields } from './pricingApi'
import { PricingQuoteLines } from './PricingQuoteLines'
import { hasOrderPricing } from './pricingWorkflow'

// Phân tích tiền cọc đã chốt trên đơn (dùng chung owner/admin): khoảng cách, phí sàn, phí di chuyển, cọc = phần sàn + T(d).
export function OrderPricingBreakdown({ order, title = 'Tiền cọc đã chốt' }: { order: OrderPricingFields & { depositAmount?: number | null }; title?: string }) {
  if (!hasOrderPricing(order)) return null
  const version = order.pricingConfigVersion
  return <div className="order-pricing-breakdown">
    <div className="pricing-estimate-heading">
      <strong>{title}</strong>
      <span>{version != null && version > 0 ? `Bảng giá v${version}` : 'Bảng giá tại thời điểm gửi yêu cầu'}</span>
    </div>
    <PricingQuoteLines depositLabel="Tiền cọc" values={{
      distanceKm: order.distanceKm ?? null,
      distanceSource: order.distanceSource ?? null,
      floorFee: order.minimumTripFee ?? null,
      travelFee: order.travelFee ?? null,
      depositServicePart: order.depositServicePart ?? null,
      depositAmount: order.depositAmount ?? null,
    }} />
  </div>
}
