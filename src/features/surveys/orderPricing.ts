// Đơn giá đã chốt của đơn V3 (báo cáo doanh thu + danh sách đơn admin, BE caf5003).
// MAP: một dòng bản đồ (đơn giá = pricePerPole). COMBO: tách bản đồ + sàng lọc bệnh; V3 COMBO không có chiết khấu.
export type OrderPricingSource = {
  serviceCode: string
  pricePerPole?: number | null
  mappingPricePerPole?: number | null
  plantHealthPricePerPole?: number | null
  mappingPoleCount?: number | null
  plantHealthPoleCount?: number | null
  mappingSubtotal?: number | null
  plantHealthSubtotal?: number | null
}
export type OrderPricingLine = { label: string; poles: number | null; price: number; subtotal: number | null }

const line = (label: string, poles: number | null | undefined, price: number | null | undefined, subtotal?: number | null): OrderPricingLine | null =>
  price == null ? null : { label, poles: poles ?? null, price, subtotal: subtotal ?? (poles == null ? null : poles * price) }

export function orderPricingLines(order: OrderPricingSource): OrderPricingLine[] {
  const lines = order.serviceCode === 'COMBO'
    ? [line('Bản đồ', order.mappingPoleCount, order.mappingPricePerPole, order.mappingSubtotal), line('Sàng lọc bệnh', order.plantHealthPoleCount, order.plantHealthPricePerPole, order.plantHealthSubtotal)]
    : [line('Bản đồ', order.mappingPoleCount, order.pricePerPole)]
  return lines.filter((item): item is OrderPricingLine => item !== null)
}

const number = new Intl.NumberFormat('vi-VN')
const vnd = (amount: number, currency: string) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount)

// "120 trụ × 3.000 ₫" khi đã chốt số trụ; "3.000 ₫/trụ" khi hóa đơn chưa chốt.
export function orderPricingText(item: OrderPricingLine, currency = 'VND') {
  return item.poles == null ? `${vnd(item.price, currency)}/trụ` : `${number.format(item.poles)} trụ × ${vnd(item.price, currency)}`
}
