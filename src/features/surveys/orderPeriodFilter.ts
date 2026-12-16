// Lọc đơn theo ngày tạo: GET /api/v3/system-admin/survey-orders?year&(month|quarter), múi giờ UTC+7.
export type OrderCreatedPeriod = { year?: string; month?: string; quarter?: string }

const inRange = (value: string | null, min: number, max: number) =>
  value && /^\d{1,4}$/.test(value) && Number(value) >= min && Number(value) <= max ? String(Number(value)) : undefined

// Chỉ giữ tham số hợp lệ để URL sai không làm cả trang báo lỗi 400; không có năm thì không lọc.
export function orderCreatedPeriod(params: URLSearchParams): OrderCreatedPeriod {
  const year = inRange(params.get('year'), 2000, 9998)
  if (!year) return {}
  const month = inRange(params.get('month'), 1, 12)
  const quarter = inRange(params.get('quarter'), 1, 4)
  return { year, ...(month ? { month } : quarter ? { quarter } : {}) }
}

export const orderPeriodValue = ({ month, quarter }: OrderCreatedPeriod) => month ? `M${month}` : quarter ? `Q${quarter}` : ''

export function setOrderPeriod(params: URLSearchParams, year: string, period: string) {
  const next = new URLSearchParams(params)
  for (const key of ['year', 'month', 'quarter']) next.delete(key)
  if (!year) return next
  next.set('year', year)
  if (period) next.set(period.startsWith('M') ? 'month' : 'quarter', period.slice(1))
  return next
}

export const orderPeriodOptions = [
  { value: '', label: 'Cả năm' },
  ...[1, 2, 3, 4].map(quarter => ({ value: `Q${quarter}`, label: `Quý ${quarter}` })),
  ...Array.from({ length: 12 }, (_, index) => ({ value: `M${index + 1}`, label: `Tháng ${index + 1}` })),
]

export function orderYearOptions(selected?: string, now = Date.now()) {
  const current = new Date(now + 7 * 3600_000).getUTCFullYear()
  const years = new Set([...Array.from({ length: 5 }, (_, index) => String(current - index)), ...(selected ? [selected] : [])])
  return [{ value: '', label: 'Mọi thời gian tạo' }, ...[...years].sort((a, b) => Number(b) - Number(a)).map(year => ({ value: year, label: `Tạo năm ${year}` }))]
}
