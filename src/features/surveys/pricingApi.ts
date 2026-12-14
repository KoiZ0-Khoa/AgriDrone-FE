import { apiRequest } from '../../api/client'

// Bảng giá động V3 (BE ThanhND @ d79b245e): báo giá Geoapify, 4 nhóm cấu hình có version + audit,
// quote đã chốt trên yêu cầu khảo sát và chỉnh tay khoảng cách. Xem docs/pricing-geoapify-fe-plan-2026-12-11.md §2.

export type PackageKind = 'MAP' | 'COMBO'
export type DistanceSource = 'GEOAPIFY' | 'FALLBACK_HAVERSINE' | 'MANUAL_OVERRIDE'
export type PricingConfigSource = 'DATABASE' | 'DEFAULT_CONFIG'
export type PricingChangedSection = 'ALL' | 'SERVICE_PRICING' | 'TRAVEL' | 'OPERATIONAL_WINDOWS' | 'OPERATING_COSTS'

// ── Báo giá ────────────────────────────────────────────────────────────────
export type PricingEstimateRequest = {
  packageKind: PackageKind
  destinationLatitude: number
  destinationLongitude: number
  estimatedPoleCount?: number | null
}
export type PublicPricingEstimate = {
  packageKind: PackageKind
  distanceKm: number
  distanceSource: DistanceSource
  estimatedDriveDurationMinutes: number | null
  isServiceable: boolean
  outOfRangeMessage: string | null
  pricePerPolePerService: number
  minimumTripFee: number
  travelFee: number | null
  depositServicePart: number | null
  depositAmount: number | null
  estimatedPoleCount: number | null
  estimatedServiceFee: number | null
  estimatedTotalInvoice: number | null
  estimatedRemainingBalance: number | null
  currency: 'VND'
  taxAndPaymentNote: string
}
export type AdminPricingEstimateRequest = PricingEstimateRequest & {
  overrideDistanceKm?: number | null
  overrideLongDistanceSurcharge?: number | null
}
export type AdminPricingEstimate = PublicPricingEstimate & {
  estimatedManagerLabor: number | null
  estimatedManagerReimbursement: number | null
}

// ── Cấu hình ───────────────────────────────────────────────────────────────
export type ServicePricingFields = { pricePerPole: number; minTripFeeMap: number; minTripFeeCombo: number; depositRateOnFloor: number }
export type TravelFields = {
  hubLatitude: number; hubLongitude: number; freeRadiusKm: number; travelRatePerKm: number
  longDistanceThresholdKm: number; longDistanceSurcharge: number; maxServiceRadiusKm: number
}
export type OperationalWindowsFields = {
  cancellationCutoffHours: number; healthClaimWindowDays: number; mapClaimWindowDays: number; reflightScheduleWindowDays: number
}
export type OperatingCostsFields = {
  managerCommissionRate: number; localCarFuelAllowance: number; monthlyFixedCost: number; reflightReservePerFlight: number
}

type VersionMeta = { configId: string | null; versionNumber: number; source: PricingConfigSource }
// Metadata của nhóm là lần sửa gần nhất CỦA NHÓM ĐÓ (null khi nhóm chưa từng được lưu).
type SectionAudit = { effectiveFrom: string | null; reasonCode: string | null; evidenceReference: string | null }

export type PricingConfig = VersionMeta & ServicePricingFields & TravelFields & OperationalWindowsFields & OperatingCostsFields & {
  changedSection: PricingChangedSection
  createdByName: string | null
  rawImageRetentionDays: number
  currency: 'VND'
  effectiveFrom: string | null
  effectiveTo: string | null
  createdBy: string | null
  createdAt: string | null
  reasonCode: string | null
  evidenceReference: string | null
}

export const pricingSections = ['service-pricing', 'travel', 'operational-windows', 'operating-costs'] as const
export type PricingSection = typeof pricingSections[number]

export type PricingSectionFields = {
  'service-pricing': ServicePricingFields
  travel: TravelFields
  'operational-windows': OperationalWindowsFields
  'operating-costs': OperatingCostsFields
}
export type PricingSectionResponse<S extends PricingSection> = VersionMeta & SectionAudit & PricingSectionFields[S]
  & (S extends 'operational-windows' ? { rawImageRetentionDays: number } : { currency: 'VND' })

export type PricingSaveAudit = {
  reasonCode: string
  // Gửi versionNumber đang hiển thị (0 khi source = DEFAULT_CONFIG). Lệch → 409.
  expectedLatestVersion?: number
  evidenceReference?: string | null
}
export type PricingSectionBody<S extends PricingSection> = PricingSectionFields[S] & PricingSaveAudit

// ── Trường giá động trên đơn (owner, admin) và tra cứu: đều tùy chọn, null với đơn tạo trước bảng giá V3 ──
export type OrderPricingFields = {
  pricingConfigId?: string | null
  pricingConfigVersion?: number | null
  distanceKm?: number | null
  distanceSource?: DistanceSource | null
  minimumTripFee?: number | null
  travelFee?: number | null
  depositServicePart?: number | null
}

// Hóa đơn (owner, manager, admin): phí sàn và phí di chuyển đã chốt trên đơn. BE mặc định 0 khi đơn không có.
export type InvoicePricingFields = {
  minimumTripFee?: number | null
  travelFee?: number | null
  distanceKm?: number | null
  distanceSource?: DistanceSource | null
}

// ── Quote đã chốt trên yêu cầu khảo sát ─────────────────────────────────────
export type SurveyRequestQuote = {
  pricePerPole: number
  currency: string
  depositAmount: number
  estimatedPoleCount: number | null
  indicativeTotalAmount: number | null
  evaluatedAt: string
  pricingConfigId?: string | null
  pricingConfigVersion?: number | null
  distanceKm?: number | null
  distanceSource?: DistanceSource | null
  minimumTripFee?: number | null
  travelFee?: number | null
  depositServicePart?: number | null
  estimatedServiceFee?: number | null
  overrideReason?: string | null
  overriddenBy?: string | null
  overriddenAt?: string | null
  // Chỉ có trong response pricing-override: version mới của yêu cầu cho thao tác kế tiếp.
  requestVersion?: number | null
}
export type PricingOverrideBody = {
  overrideDistanceKm: number
  overrideLongDistanceSurcharge?: number | null
  expectedVersion: number
  reason: string
  evidenceReference?: string | null
}

const catalog = '/api/v3/catalog'
const admin = '/api/v3/system-admin/commercial-policies'
const configRoot = `${admin}/pricing-config`

export const estimatePricing = (body: PricingEstimateRequest, signal?: AbortSignal) =>
  apiRequest<PublicPricingEstimate>(`${catalog}/pricing-estimate`, { method: 'POST', body: estimateBody(body), signal })

export const adminEstimatePricing = (token: string, body: AdminPricingEstimateRequest, signal?: AbortSignal) =>
  apiRequest<AdminPricingEstimate>(`${admin}/pricing-estimate`, {
    method: 'POST', token, signal,
    body: {
      ...estimateBody(body),
      ...(body.overrideDistanceKm == null ? {} : { overrideDistanceKm: body.overrideDistanceKm }),
      ...(body.overrideLongDistanceSurcharge == null ? {} : { overrideLongDistanceSurcharge: body.overrideLongDistanceSurcharge }),
    },
  })

export const getPricingConfig = (token: string, signal?: AbortSignal) =>
  apiRequest<PricingConfig>(configRoot, { token, signal, cache: 'no-store' })

export function getPricingHistory(token: string, limit = 20, signal?: AbortSignal) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Số phiên bản cần xem phải từ 1 đến 100.')
  return apiRequest<PricingConfig[]>(`${configRoot}/history?limit=${limit}`, { token, signal, cache: 'no-store' })
}

export const getPricingSection = <S extends PricingSection>(token: string, section: S, signal?: AbortSignal) =>
  apiRequest<PricingSectionResponse<S>>(`${configRoot}/${section}`, { token, signal, cache: 'no-store' })

export const pricingSectionFieldNames = {
  'service-pricing': ['pricePerPole', 'minTripFeeMap', 'minTripFeeCombo', 'depositRateOnFloor'],
  travel: ['hubLatitude', 'hubLongitude', 'freeRadiusKm', 'travelRatePerKm', 'longDistanceThresholdKm', 'longDistanceSurcharge', 'maxServiceRadiusKm'],
  'operational-windows': ['cancellationCutoffHours', 'healthClaimWindowDays', 'mapClaimWindowDays', 'reflightScheduleWindowDays'],
  'operating-costs': ['managerCommissionRate', 'localCarFuelAllowance', 'monthlyFixedCost', 'reflightReservePerFlight'],
} as const satisfies { [S in PricingSection]: readonly (keyof PricingSectionFields[S])[] }

// Chỉ gửi đúng các trường của nhóm (UI có thể truyền nguyên response đã sửa).
export function savePricingSection<S extends PricingSection>(token: string, section: S, body: PricingSectionBody<S>) {
  const fields = Object.fromEntries(pricingSectionFieldNames[section].map(name => [name, (body as Record<string, unknown>)[name]]))
  return apiRequest<PricingSectionResponse<S>>(`${configRoot}/${section}`, {
    method: 'PUT', token,
    body: {
      ...fields,
      reasonCode: body.reasonCode.trim(),
      ...(body.expectedLatestVersion == null ? {} : { expectedLatestVersion: body.expectedLatestVersion }),
      evidenceReference: body.evidenceReference?.trim() || null,
    },
  })
}

export function overrideRequestPricing(token: string, requestId: string, body: PricingOverrideBody) {
  return apiRequest<SurveyRequestQuote>(`/api/v3/system-admin/survey-requests/${encodeURIComponent(requestId)}/pricing-override`, {
    method: 'PUT', token,
    body: {
      ...body,
      overrideLongDistanceSurcharge: body.overrideLongDistanceSurcharge ?? null,
      reason: body.reason.trim(),
      evidenceReference: body.evidenceReference?.trim() || null,
    },
  })
}

// Query key chung: versionNumber dùng chung cho cả 4 nhóm, nên lưu nhóm nào cũng phải invalidate cả prefix.
export const pricingConfigKey = ['v3-pricing-config'] as const

function estimateBody(body: PricingEstimateRequest) {
  return {
    packageKind: body.packageKind,
    destinationLatitude: body.destinationLatitude,
    destinationLongitude: body.destinationLongitude,
    ...(body.estimatedPoleCount == null ? {} : { estimatedPoleCount: body.estimatedPoleCount }),
  }
}
