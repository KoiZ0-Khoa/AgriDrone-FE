import { ApiError } from '../../api/client'
import { intakeCoordinate } from './intakeNumbers'
import { pricingSectionFieldNames } from './pricingApi'
import type {
  AdminPricingEstimateRequest, DistanceSource, PricingOverrideBody, PublicPricingEstimate, OperatingCostsFields, OperationalWindowsFields, PricingChangedSection, PricingConfig,
  PricingSaveAudit, PricingSection, PricingSectionFields, ServicePricingFields, TravelFields,
} from './pricingApi'
import { workflowError } from './workflow'

// Hàm thuần cho bảng giá động V3. Giới hạn bám đúng DataAnnotations + FluentValidation của BE (d79b245e).

// ── Tỷ lệ ↔ phần trăm ──────────────────────────────────────────────────────
// BE lưu tỷ lệ numeric(5,4) (0.3000); UI cho nhập phần trăm (30).
export const rateToPercent = (rate: number) => Math.round(rate * 10_000) / 100
export function percentToRate(percent: number) {
  if (!Number.isFinite(percent)) throw new Error('Tỷ lệ phải là số hợp lệ.')
  const rate = Math.round(percent * 100) / 10_000
  if (Math.abs(rate * 100 - percent) > 1e-9) throw new Error('Tỷ lệ chỉ được có tối đa 2 chữ số thập phân.')
  return rate
}

// ── Kiểm tra dữ liệu trước khi gửi ─────────────────────────────────────────
const isWhole = (value: number) => Number.isSafeInteger(value)
const inRange = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max
const hasAtMost2Decimals = (value: number) => Math.abs(Math.round(value * 100) - value * 100) < 1e-6

function wholeVnd(value: number, label: string, min: number, max: number) {
  if (!isWhole(value) || value < min || value > max) {
    throw new Error(`${label} phải là số tiền VNĐ nguyên từ ${vnd(min)} đến ${vnd(max)}.`)
  }
}
function km(value: number, label: string, max: number) {
  if (!inRange(value, 0, max) || !hasAtMost2Decimals(value)) throw new Error(`${label} phải từ 0 đến ${max.toLocaleString('vi-VN')} km, tối đa 2 chữ số thập phân.`)
}
function wholeNumber(value: number, label: string, min: number, max: number, unit: string) {
  if (!isWhole(value) || value < min || value > max) throw new Error(`${label} phải là số nguyên từ ${min} đến ${max} ${unit}.`)
}

export function validateServicePricing(fields: ServicePricingFields) {
  wholeVnd(fields.pricePerPole, 'Đơn giá mỗi trụ', 1, 100_000_000)
  wholeVnd(fields.minTripFeeMap, 'Phí sàn gói MAP', 1, 1_000_000_000)
  wholeVnd(fields.minTripFeeCombo, 'Phí sàn gói COMBO', 1, 1_000_000_000)
  if (!inRange(fields.depositRateOnFloor, 0.01, 1)) throw new Error('Tỷ lệ cọc trên phí sàn phải từ 1% đến 100%.')
}

export function validateTravel(fields: TravelFields) {
  if (!inRange(fields.hubLatitude, -90, 90) || !inRange(fields.hubLongitude, -180, 180)) throw new Error('Tọa độ trạm xuất phát chưa hợp lệ.')
  km(fields.freeRadiusKm, 'Bán kính miễn phí', 1000)
  km(fields.longDistanceThresholdKm, 'Ngưỡng công tác xa', 5000)
  km(fields.maxServiceRadiusKm, 'Bán kính phục vụ tối đa', 5000)
  wholeVnd(fields.travelRatePerKm, 'Đơn giá di chuyển mỗi km', 0, 10_000_000)
  wholeVnd(fields.longDistanceSurcharge, 'Phụ phí công tác xa', 0, 50_000_000)
  if (fields.freeRadiusKm > fields.longDistanceThresholdKm) throw new Error('Bán kính miễn phí không được lớn hơn ngưỡng công tác xa.')
  if (fields.longDistanceThresholdKm > fields.maxServiceRadiusKm) throw new Error('Ngưỡng công tác xa không được lớn hơn bán kính phục vụ tối đa.')
}

export function validateOperationalWindows(fields: OperationalWindowsFields) {
  wholeNumber(fields.cancellationCutoffHours, 'Hạn hủy trước giờ bay', 0, 168, 'giờ')
  wholeNumber(fields.healthClaimWindowDays, 'Hạn khiếu nại khảo sát sức khỏe', 1, 365, 'ngày')
  wholeNumber(fields.mapClaimWindowDays, 'Hạn khiếu nại bản đồ', 1, 365, 'ngày')
  wholeNumber(fields.reflightScheduleWindowDays, 'Hạn xếp lịch bay lại', 1, 90, 'ngày')
}

export function validateOperatingCosts(fields: OperatingCostsFields) {
  if (!inRange(fields.managerCommissionRate, 0, 1)) throw new Error('Tỷ lệ hoa hồng Manager phải từ 0% đến 100%.')
  wholeVnd(fields.localCarFuelAllowance, 'Hoàn xăng nội khu', 0, 50_000_000)
  wholeVnd(fields.monthlyFixedCost, 'Chi phí cố định hằng tháng', 0, 1_000_000_000)
  wholeVnd(fields.reflightReservePerFlight, 'Dự phòng bay lại mỗi lượt', 0, 50_000_000)
}

export function validateSaveAudit(audit: PricingSaveAudit) {
  const reason = audit.reasonCode.trim()
  if (!reason || reason.length > 100) throw new Error('Nhập lý do thay đổi (tối đa 100 ký tự).')
  if ((audit.evidenceReference?.trim().length ?? 0) > 500) throw new Error('Mã chứng từ tối đa 500 ký tự.')
}

// Ảnh RAW giữ đến hết hạn khiếu nại dài nhất (BE tự tính, UI chỉ hiển thị trước).
export const rawRetentionDays = (fields: Pick<OperationalWindowsFields, 'healthClaimWindowDays' | 'mapClaimWindowDays'>) =>
  Math.max(fields.healthClaimWindowDays, fields.mapClaimWindowDays)

// ── Báo giá ───────────────────────────────────────────────────────────────
export function isValidCoordinate(latitude: unknown, longitude: unknown): latitude is number {
  return typeof latitude === 'number' && typeof longitude === 'number'
    && inRange(latitude, -90, 90) && inRange(longitude, -180, 180)
}

// Chỉ gọi pricing-estimate khi đủ gói + tọa độ hợp lệ (endpoint public giới hạn 30 lần/60 s).
export function estimateRequestKey(input: { packageKind?: string | null; latitude?: number | null; longitude?: number | null; estimatedPoleCount?: number | null }) {
  if (input.packageKind !== 'MAP' && input.packageKind !== 'COMBO') return null
  if (!isValidCoordinate(input.latitude, input.longitude)) return null
  const poles = input.estimatedPoleCount != null && Number.isInteger(input.estimatedPoleCount) && input.estimatedPoleCount >= 1 && input.estimatedPoleCount <= 1_000_000
    ? input.estimatedPoleCount : null
  // Làm tròn 4 chữ số (~11 m) giống khóa cache Geoapify phía BE để tránh gọi lại khi tọa độ chỉ nhích rất nhỏ.
  return `${input.packageKind}|${input.latitude.toFixed(4)}|${input.longitude!.toFixed(4)}|${poles ?? ''}`
}

// Tâm nông trại (GeoJSON [kinh độ, vĩ độ]) cho dự toán khi chọn nông trại hiện có. BE dùng cùng tọa độ của farm khi gửi.
export function farmCenter(centerPoint: { coordinates: [number, number] } | null | undefined) {
  const [longitude, latitude] = centerPoint?.coordinates ?? []
  return isValidCoordinate(latitude, longitude) ? { latitude, longitude: longitude as number } : null
}

// Ô nhập dạng chuỗi (có thể dấu phẩy) → số; không hợp lệ thì null để chưa gọi dự toán.
export function coordinateOrNull(value: unknown, axis: 'latitude' | 'longitude') {
  if (value == null || value === '') return null
  try { return intakeCoordinate(value as string | number, axis) } catch { return null }
}

// Chỉ khóa nút gửi khi kết quả dự toán ứng với ĐÚNG thông số đang nhập và BE báo ngoài phạm vi.
export const estimateBlocksSubmit = (estimate: { isServiceable: boolean } | undefined, estimateKey: string | null, currentKey: string | null) =>
  Boolean(estimate && currentKey && estimateKey === currentKey && !estimate.isServiceable)

export const distanceSourceLabels: Record<DistanceSource, string> = {
  GEOAPIFY: 'Đường ô tô (Geoapify)',
  FALLBACK_HAVERSINE: 'Ước tính (đường chim bay × 1,3)',
  MANUAL_OVERRIDE: 'Đã chỉnh tay',
}
export const distanceSourceLabel = (source: string | null | undefined) =>
  source && source in distanceSourceLabels ? distanceSourceLabels[source as DistanceSource] : 'Chưa xác định'

export const travelRateNote = (rate: number) => `${vnd(rate)}/km (tính theo km một chiều, đã gồm chiều đi và về)`

// ── Lịch sử phiên bản ─────────────────────────────────────────────────────
export const changedSectionLabels: Record<PricingChangedSection, string> = {
  ALL: 'Toàn bộ cấu hình',
  SERVICE_PRICING: 'Giá dịch vụ & cọc',
  TRAVEL: 'Trạm & phí di chuyển',
  OPERATIONAL_WINDOWS: 'Thời hạn vận hành',
  OPERATING_COSTS: 'Chi phí nội bộ',
}

type FieldKind = 'vnd' | 'rate' | 'km' | 'hours' | 'days' | 'coordinate'
export const pricingFieldMeta: Record<keyof (ServicePricingFields & TravelFields & OperationalWindowsFields & OperatingCostsFields) | 'rawImageRetentionDays', { label: string; kind: FieldKind }> = {
  pricePerPole: { label: 'Đơn giá mỗi trụ/lượt', kind: 'vnd' },
  minTripFeeMap: { label: 'Phí sàn bản đồ', kind: 'vnd' },
  minTripFeeCombo: { label: 'Phí sàn gói kết hợp', kind: 'vnd' },
  depositRateOnFloor: { label: 'Tỷ lệ cọc trên phí sàn', kind: 'rate' },
  hubLatitude: { label: 'Vĩ độ trạm', kind: 'coordinate' },
  hubLongitude: { label: 'Kinh độ trạm', kind: 'coordinate' },
  freeRadiusKm: { label: 'Bán kính miễn phí', kind: 'km' },
  travelRatePerKm: { label: 'Đơn giá di chuyển/km', kind: 'vnd' },
  longDistanceThresholdKm: { label: 'Ngưỡng công tác xa', kind: 'km' },
  longDistanceSurcharge: { label: 'Phụ phí công tác xa', kind: 'vnd' },
  maxServiceRadiusKm: { label: 'Bán kính phục vụ tối đa', kind: 'km' },
  cancellationCutoffHours: { label: 'Hạn hủy trước giờ bay', kind: 'hours' },
  healthClaimWindowDays: { label: 'Hạn khiếu nại sức khỏe', kind: 'days' },
  mapClaimWindowDays: { label: 'Hạn khiếu nại bản đồ', kind: 'days' },
  rawImageRetentionDays: { label: 'Thời gian giữ ảnh RAW', kind: 'days' },
  reflightScheduleWindowDays: { label: 'Hạn xếp lịch bay lại', kind: 'days' },
  managerCommissionRate: { label: 'Hoa hồng quản lý vận hành', kind: 'rate' },
  localCarFuelAllowance: { label: 'Hoàn xăng nội khu', kind: 'vnd' },
  monthlyFixedCost: { label: 'Chi phí cố định/tháng', kind: 'vnd' },
  reflightReservePerFlight: { label: 'Dự phòng bay lại/lượt', kind: 'vnd' },
}
export type PricingField = keyof typeof pricingFieldMeta

export function formatPricingValue(field: PricingField, value: number) {
  switch (pricingFieldMeta[field].kind) {
    case 'vnd': return vnd(value)
    case 'rate': return `${rateToPercent(value).toLocaleString('vi-VN')}%`
    case 'km': return `${value.toLocaleString('vi-VN')} km`
    case 'hours': return `${value} giờ`
    case 'days': return `${value} ngày`
    case 'coordinate': return value.toFixed(6)
  }
}

export type PricingChange = { field: PricingField; label: string; before: string; after: string }
// Các trường thay đổi từ phiên bản trước sang phiên bản sau (prev = null với phiên bản đầu tiên).
export function diffPricingVersions(prev: PricingConfig | null, next: PricingConfig): PricingChange[] {
  if (!prev) return []
  return (Object.keys(pricingFieldMeta) as PricingField[])
    .filter(field => prev[field] !== next[field])
    .map(field => ({ field, label: pricingFieldMeta[field].label, before: formatPricingValue(field, prev[field]), after: formatPricingValue(field, next[field]) }))
}

// History BE trả mới nhất trước; ghép mỗi bản với bản liền trước nó.
export function pricingHistoryWithChanges(history: PricingConfig[]) {
  const sorted = [...history].sort((a, b) => b.versionNumber - a.versionNumber)
  return sorted.map((version, index) => {
    const prev = sorted[index + 1]
    const hasPrev = prev && prev.versionNumber === version.versionNumber - 1
    return { version, changes: hasPrev ? diffPricingVersions(prev, version) : null }
  })
}

// ── Form chỉnh sửa từng nhóm ───────────────────────────────────────────────
// Form giữ đơn vị người dùng nhập: tỷ lệ theo %, tọa độ trạm là chuỗi trong ô latitude/longitude
// (để dùng lại FarmLocationPicker). Chuyển về đơn vị BE chỉ khi lưu.
const rateFields = new Set<PricingField>(['depositRateOnFloor', 'managerCommissionRate'])
const hubFormNames = { hubLatitude: 'latitude', hubLongitude: 'longitude' } as const

export const pricingFormName = (field: string) => hubFormNames[field as keyof typeof hubFormNames] ?? field

export function sectionToForm<S extends PricingSection>(section: S, data: PricingSectionFields[S]) {
  const values: Record<string, number | string> = {}
  for (const field of pricingSectionFieldNames[section] as readonly PricingField[]) {
    const value = (data as Record<string, number>)[field]
    if (field in hubFormNames) values[pricingFormName(field)] = String(value)
    else values[field] = rateFields.has(field) ? rateToPercent(value) : value
  }
  return values
}

const sectionValidators: { [S in PricingSection]: (fields: PricingSectionFields[S]) => void } = {
  'service-pricing': validateServicePricing,
  travel: validateTravel,
  'operational-windows': validateOperationalWindows,
  'operating-costs': validateOperatingCosts,
}

// Đổi giá trị form về trường BE rồi chạy đúng bộ kiểm tra của nhóm. Ném Error tiếng Việt khi sai.
export function formToSection<S extends PricingSection>(section: S, values: Record<string, unknown>): PricingSectionFields[S] {
  const fields: Record<string, number> = {}
  for (const field of pricingSectionFieldNames[section] as readonly PricingField[]) {
    const raw = values[pricingFormName(field)]
    if (field === 'hubLatitude' || field === 'hubLongitude') {
      fields[field] = intakeCoordinate(raw as string | number, field === 'hubLatitude' ? 'latitude' : 'longitude')
      continue
    }
    if (raw == null || raw === '' || !Number.isFinite(Number(raw))) throw new Error(`Nhập ${pricingFieldMeta[field].label.toLowerCase()}.`)
    fields[field] = rateFields.has(field) ? percentToRate(Number(raw)) : Number(raw)
  }
  const typed = fields as PricingSectionFields[S]
  sectionValidators[section](typed)
  return typed
}

// Các trường của nhóm khác giữa giá trị đang áp dụng và giá trị sắp lưu (để xác nhận trước khi lưu).
export function sectionChanges<S extends PricingSection>(section: S, current: PricingSectionFields[S], next: PricingSectionFields[S]): PricingChange[] {
  return (pricingSectionFieldNames[section] as readonly PricingField[])
    .filter(field => (current as Record<string, number>)[field] !== (next as Record<string, number>)[field])
    .map(field => ({
      field, label: pricingFieldMeta[field].label,
      before: formatPricingValue(field, (current as Record<string, number>)[field]),
      after: formatPricingValue(field, (next as Record<string, number>)[field]),
    }))
}

// Version gửi kèm khi lưu: khi chưa có bản ghi nào (DEFAULT_CONFIG) BE chờ 0.
export const expectedVersionOf = (meta: { versionNumber: number; source: string }) =>
  meta.source === 'DEFAULT_CONFIG' ? 0 : meta.versionNumber

// Lỗi theo trường (ModelState) → lỗi của ô trên form. Khóa BE có thể là PascalCase hoặc có tiền tố "body.".
export function pricingFieldErrors(section: PricingSection, error: unknown) {
  if (!(error instanceof ApiError) || !error.validationErrors) return []
  const names = pricingSectionFieldNames[section] as readonly string[]
  return Object.entries(error.validationErrors).flatMap(([key, errors]) => {
    const leaf = key.split('.').pop()!.toLowerCase()
    const field = names.find(name => name.toLowerCase() === leaf)
    return field ? [{ name: pricingFormName(field), errors }] : []
  })
}

// ── Mô phỏng báo giá (admin) ──────────────────────────────────────────────
export type SimulationFormValues = {
  packageKind?: string
  latitude?: string | number
  longitude?: string | number
  estimatedPoleCount?: number | null
  overrideDistanceKm?: number | null
  overrideLongDistanceSurcharge?: number | null
}

const blank = (value: unknown) => value == null || value === ''

// Giới hạn bám AdminEstimateSurveyPricingV3ApiRequest của BE. Ném Error tiếng Việt khi sai.
export function simulationRequest(values: SimulationFormValues): AdminPricingEstimateRequest {
  if (values.packageKind !== 'MAP' && values.packageKind !== 'COMBO') throw new Error('Chọn gói dịch vụ.')
  const destinationLatitude = intakeCoordinate(values.latitude ?? '', 'latitude')
  const destinationLongitude = intakeCoordinate(values.longitude ?? '', 'longitude')
  const request: AdminPricingEstimateRequest = { packageKind: values.packageKind, destinationLatitude, destinationLongitude }
  if (!blank(values.estimatedPoleCount)) {
    const poles = Number(values.estimatedPoleCount)
    wholeNumber(poles, 'Số trụ ước tính', 1, 1_000_000, 'trụ')
    request.estimatedPoleCount = poles
  }
  if (!blank(values.overrideDistanceKm)) {
    const distance = Number(values.overrideDistanceKm)
    km(distance, 'Khoảng cách chỉnh tay', 5000)
    request.overrideDistanceKm = distance
  }
  if (!blank(values.overrideLongDistanceSurcharge)) {
    const surcharge = Number(values.overrideLongDistanceSurcharge)
    wholeVnd(surcharge, 'Phụ phí công tác xa chỉnh tay', 0, 50_000_000)
    request.overrideLongDistanceSurcharge = surcharge
  }
  return request
}

export type EstimateExplanation = {
  unitRate: number
  floorApplied: boolean
  serviceFeeNote: string
  // null khi không có cấu hình trạm hoặc số FE tự tính không khớp số BE trả (khi đó chỉ hiện số của BE).
  travelFeeNote: string | null
  depositNote: string | null
}

// Diễn giải số BE trả về (không tự tính lại số tiền): cùng quy tắc SurveyPricingEstimator.Calculate.
export function explainEstimate(
  estimate: PublicPricingEstimate,
  travel: Pick<TravelFields, 'freeRadiusKm' | 'travelRatePerKm' | 'longDistanceThresholdKm' | 'longDistanceSurcharge'> | null,
  depositRateOnFloor: number | null,
  overrideLongDistanceSurcharge?: number | null,
): EstimateExplanation {
  const unitRate = estimate.packageKind === 'COMBO' ? estimate.pricePerPolePerService * 2 : estimate.pricePerPolePerService
  const poles = estimate.estimatedPoleCount
  const floorApplied = !poles || poles * unitRate < estimate.minimumTripFee
  const serviceFeeNote = poles
    ? `max(phí sàn ${vnd(estimate.minimumTripFee)}; ${poles.toLocaleString('vi-VN')} trụ × ${vnd(unitRate)})${floorApplied ? ' · áp dụng phí sàn' : ''}`
    : 'Chưa nhập số trụ: tạm tính bằng phí sàn'

  let travelFeeNote: string | null = null
  if (travel && estimate.travelFee != null) {
    const distance = estimate.distanceKm
    if (distance <= travel.freeRadiusKm) {
      if (estimate.travelFee === 0) travelFeeNote = `Trong bán kính miễn phí ${travel.freeRadiusKm.toLocaleString('vi-VN')} km`
    } else {
      const billable = Math.round((distance - travel.freeRadiusKm) * travel.travelRatePerKm)
      const surcharge = distance > travel.longDistanceThresholdKm ? Math.max(0, overrideLongDistanceSurcharge ?? travel.longDistanceSurcharge) : 0
      if (billable + surcharge === estimate.travelFee) {
        travelFeeNote = `(${distance.toLocaleString('vi-VN')} − ${travel.freeRadiusKm.toLocaleString('vi-VN')}) km × ${vnd(travel.travelRatePerKm)}`
          + (surcharge ? ` + phụ phí công tác xa ${vnd(surcharge)}` : '')
      }
    }
  }

  const depositNote = estimate.depositServicePart != null && depositRateOnFloor != null
    ? `${rateToPercent(depositRateOnFloor).toLocaleString('vi-VN')}% × phí sàn ${vnd(estimate.minimumTripFee)}`
    : null
  return { unitRate, floorApplied, serviceFeeNote, travelFeeNote, depositNote }
}

// ── Chỉnh tay khoảng cách trên yêu cầu khảo sát (admin) ─────────────────────
// BE chỉ cho chỉnh khi yêu cầu chưa được quyết định.
export const canOverrideRequestPricing = (status: string) => status === 'SUBMITTED' || status === 'UNDER_REVIEW'

export type PricingOverrideFormValues = {
  overrideDistanceKm?: number | null
  overrideLongDistanceSurcharge?: number | null
  reason?: string
  evidenceReference?: string
}

// Giới hạn bám OverrideSurveyRequestPricingApiRequest + validator của BE. expectedVersion = request.version lúc mở form.
export function pricingOverrideBody(values: PricingOverrideFormValues, expectedVersion: number): PricingOverrideBody {
  if (blank(values.overrideDistanceKm)) throw new Error('Nhập khoảng cách thực tế.')
  const distance = Number(values.overrideDistanceKm)
  km(distance, 'Khoảng cách thực tế', 5000)
  let surcharge: number | null = null
  if (!blank(values.overrideLongDistanceSurcharge)) {
    surcharge = Number(values.overrideLongDistanceSurcharge)
    wholeVnd(surcharge, 'Phụ phí công tác xa', 0, 50_000_000)
  }
  const reason = values.reason?.trim() ?? ''
  if (!reason || reason.length > 500) throw new Error('Nhập lý do điều chỉnh (tối đa 500 ký tự).')
  const evidence = values.evidenceReference?.trim() || null
  if (evidence && evidence.length > 500) throw new Error('Mã chứng từ tối đa 500 ký tự.')
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) throw new Error('Tải lại yêu cầu để lấy phiên bản hiện tại.')
  return { overrideDistanceKm: distance, overrideLongDistanceSurcharge: surcharge, expectedVersion, reason, evidenceReference: evidence }
}

// ── Đơn khảo sát ──────────────────────────────────────────────────────────
// Đơn có snapshot giá động (bảng giá V3) hay không: đơn cũ không có các trường này thì không hiện khối phân tích.
export const hasOrderPricing = (order: { distanceKm?: number | null; travelFee?: number | null; depositServicePart?: number | null }) =>
  order.distanceKm != null || order.travelFee != null || order.depositServicePart != null

// ── Hóa đơn ───────────────────────────────────────────────────────────────
export type InvoicePricingInput = {
  verifiedBillablePoleCount: number
  pricePerPole: number
  totalAmount: number
  comboPricing?: { mappingSubtotal: number; plantHealthSubtotal: number } | null
  minimumTripFee?: number | null
  travelFee?: number | null
}

// Cùng quy tắc SurveyInvoiceRevision.CalculateTotal (BE d79b245e):
// 0 trụ → phí dịch vụ 0; ngược lại max(phí sàn, tiền theo trụ); tổng = phí dịch vụ + phí di chuyển.
// consistent = false khi số FE tính lại không khớp totalAmount của BE (khi đó UI chỉ hiện số của BE, không diễn giải).
export function invoiceBreakdown(invoice: InvoicePricingInput) {
  const poles = invoice.verifiedBillablePoleCount
  const poleTotal = invoice.comboPricing
    ? invoice.comboPricing.mappingSubtotal + invoice.comboPricing.plantHealthSubtotal
    : poles * invoice.pricePerPole
  const floorFee = invoice.minimumTripFee ?? 0
  const travelFee = invoice.travelFee ?? 0
  const zeroPoles = poles === 0
  const serviceFee = zeroPoles ? 0 : Math.max(floorFee, poleTotal)
  return {
    poleTotal, floorFee, travelFee, serviceFee, zeroPoles,
    floorApplied: !zeroPoles && floorFee > poleTotal,
    // Hóa đơn chỉ theo số trụ (không có phí sàn/di chuyển) thì không cần thêm dòng nào.
    hasDynamicLines: floorFee > 0 || travelFee > 0,
    consistent: serviceFee + travelFee === invoice.totalAmount,
  }
}

// ── Hủy đơn ───────────────────────────────────────────────────────────────
export type CancellationKind = 'CUSTOMER_BEFORE_CAPTURE' | 'SERVICE_FAILURE' | 'OPERATIONAL_POSTPONEMENT' | 'CUSTOMER_VIOLATION' | 'CUSTOMER_AFTER_ACCEPTABLE_CAPTURE'
export type CancellationPreview = { retained: number; refund: number; collected: number; legacy: boolean; blocked: boolean }

// Xem trước cùng quy tắc CancellationSettlementCalculator (BE d79b245e). collected ≈ tiền hợp lệ đã thu (paidAmount),
// BE dùng AvailableRefundCap sau khi khóa sổ nên số thật có thể khác nếu đang có hoàn/đối soát.
// blocked: đã thu vượt tiền cọc → BE từ chối hủy (CANCELLATION_RECEIPTS_EXCEED_DEPOSIT).
export function cancellationPreview(kind: CancellationKind, order: { depositAmount?: number | null; depositServicePart?: number | null; paidAmount?: number | null },
  postponementRefundable = false): CancellationPreview {
  const deposit = Math.max(0, order.depositAmount ?? 0)
  const collected = Math.max(0, order.paidAmount ?? 0)
  const legacy = order.depositServicePart == null
  const blocked = collected > deposit
  const keepAll = { retained: Math.min(deposit, collected), refund: 0, collected, legacy, blocked }
  if (legacy || collected <= 0) return keepAll
  switch (kind) {
    case 'CUSTOMER_BEFORE_CAPTURE': {
      const retained = Math.min(Math.min(deposit, Math.max(0, order.depositServicePart ?? 0)), collected)
      return { retained, refund: collected - retained, collected, legacy, blocked }
    }
    case 'SERVICE_FAILURE': return { retained: 0, refund: collected, collected, legacy, blocked }
    case 'OPERATIONAL_POSTPONEMENT': return postponementRefundable ? { retained: 0, refund: collected, collected, legacy, blocked } : keepAll
    default: return keepAll
  }
}

// Câu mô tả cho modal hủy (owner và admin).
export function cancellationPreviewText(preview: CancellationPreview, currency = 'VND') {
  const fmt = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
  if (preview.blocked) return 'Đơn đã thu nhiều hơn tiền cọc nên chưa hủy được. Hoàn tất thanh toán hoặc đối soát khoản thu vượt trước.'
  if (preview.collected <= 0) return 'Đơn chưa thu tiền cọc nên không có khoản giữ lại hay hoàn trả.'
  if (preview.refund <= 0) return `Tiền cọc đã thu ${fmt(preview.retained)} sẽ được giữ lại và không hoàn tiền.`
  if (preview.retained <= 0) return `Hoàn toàn bộ ${fmt(preview.refund)} đã thu.`
  return `Dự kiến giữ lại ${fmt(preview.retained)} (30% phí sàn) và hoàn ${fmt(preview.refund)} (phí di chuyển).`
}

// Số thực tế BE trả sau khi hủy (CancelCaptureOrderResult).
export function cancellationResultText(result: { refundAmount?: number | null; retainedAmount?: number | null } | null | undefined, currency = 'VND') {
  if (!result || result.refundAmount == null || result.retainedAmount == null) return 'Đã hủy đơn khảo sát'
  const fmt = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
  return `Đã hủy đơn khảo sát. Giữ lại ${fmt(result.retainedAmount)}, hoàn ${fmt(result.refundAmount)}.`
}

// ── Lỗi ───────────────────────────────────────────────────────────────────
const pricingMessages: Record<string, string> = {
  'BusinessPolicy.PredecessorMismatch': 'Cấu hình giá vừa được người khác thay đổi. Dữ liệu mới đã được tải lại, hãy kiểm tra rồi lưu lại.',
  'BusinessPolicy.ConcurrentUpdate': 'Cấu hình giá vừa được người khác thay đổi. Dữ liệu mới đã được tải lại, hãy kiểm tra rồi lưu lại.',
  'BusinessPolicy.CurrentUserRequired': 'Phiên đăng nhập quản trị viên không hợp lệ. Đăng nhập lại rồi thử tiếp.',
  'SurveyPricingConfig.ConstraintViolation': 'Một hoặc nhiều giá trị vượt giới hạn cho phép. Kiểm tra lại các ô đã nhập.',
  'SurveyRequest.PricingOverrideNotAllowed': 'Chỉ chỉnh được khoảng cách khi yêu cầu đang chờ hoặc đang xét duyệt.',
  'SurveyRequest.VersionConflict': 'Yêu cầu khảo sát vừa được cập nhật. Tải lại rồi thử lại.',
}
// Mã lỗi mà BE đã trả kèm message tiếng Việt đầy đủ (giữ nguyên message).
const passThroughCodes = new Set(['SurveyRequest.OutOfServiceRange', 'SurveyPricingConfig.Invalid'])

export function isPricingConflict(error: unknown) {
  return error instanceof ApiError && error.status === 409
}
export function isOutOfServiceRange(error: unknown) {
  return error instanceof ApiError && error.code === 'SurveyRequest.OutOfServiceRange'
}

export function pricingError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Bạn thao tác quá nhanh. Vui lòng chờ khoảng một phút rồi thử lại.'
    if (error.code && pricingMessages[error.code]) return pricingMessages[error.code]
    if (error.code && passThroughCodes.has(error.code)) return error.message
  }
  return workflowError(error)
}

function vnd(value: number) {
  return `${value.toLocaleString('vi-VN')} đ`
}
