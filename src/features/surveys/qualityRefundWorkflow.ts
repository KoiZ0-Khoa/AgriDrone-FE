import type { RefundCalculation, RefundServicePart } from './qualityRefundApi'

export const refundTierLabels: Record<string, string> = {
  NONE: 'Không có sai sót được xác nhận',
  LEVEL_1_PARTIAL: 'Mức 1 · hoàn theo tỷ lệ',
  LEVEL_2_REFLIGHT_OR_PARTIAL: 'Mức 2 · bay lại hoặc hoàn theo tỷ lệ',
  LEVEL_3_FULL_PART: 'Mức 3 · hoàn toàn bộ phần',
}
export const refundTierColors: Record<string, string> = { NONE: 'default', LEVEL_1_PARTIAL: 'blue', LEVEL_2_REFLIGHT_OR_PARTIAL: 'orange', LEVEL_3_FULL_PART: 'red' }
export const refundPartLabels: Record<string, string> = { MAP: 'Bản đồ (MAP)', PLANT_HEALTH: 'Sức khỏe cây' }

export const refundTierLabel = (tier: string) => refundTierLabels[tier] ?? tier

// Các phần có trong gói: MAP luôn có; phần sức khỏe chỉ với COMBO.
export const refundParts = (calc: RefundCalculation): RefundServicePart[] =>
  calc.healthPart ? [calc.mapPart, calc.healthPart] : [calc.mapPart]

// Giá trị mặc định ô "Số tiền duyệt": gợi ý của BE (đã chặn bởi trần), để trống nếu không có gợi ý.
export const defaultApprovedAmount = (calc: RefundCalculation | null | undefined) =>
  calc && calc.suggestedTotalRefund > 0 ? String(calc.suggestedTotalRefund) : ''

// Cùng điều kiện BE (QualityRefund.InvalidApprovedAmount): số VND nguyên, 1 ≤ x ≤ trần hoàn.
// Trả undefined khi để trống (BE tự lấy gợi ý hoặc trần).
export function parseApprovedAmount(raw: string, cap: number | null | undefined): number | undefined {
  const cleaned = raw.replace(/[\s.,₫đ]/gi, '')
  if (!cleaned) return undefined
  if (!/^\d+$/.test(cleaned)) throw new Error('Số tiền duyệt phải là số VND nguyên.')
  const amount = Number(cleaned)
  if (amount <= 0) throw new Error('Số tiền duyệt phải lớn hơn 0.')
  if (cap != null && amount > cap) throw new Error(`Số tiền duyệt không được vượt trần hoàn ${cap.toLocaleString('vi-VN')} đ.`)
  return amount
}
