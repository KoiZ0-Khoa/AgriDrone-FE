import type { SurveyRequestQuote } from './pricingApi'
export type Page<T> = { items: T[]; pageNumber: number; pageSize: number; totalCount: number; hasNextPage: boolean }
export type Manager = {
  id: string; userId: string; email: string; fullName: string
  phone?: string | null
  status: 'ACTIVE' | 'SUSPENDED'; availability: 'AVAILABLE' | 'BUSY' | 'UNAVAILABLE'
  version: number
}
export type ServicePrice = { priceVersionId: string; amountPerPole: number; currency: string; effectiveFrom: string; effectiveTo: string | null; mappingPricePerPole: number | null; plantHealthPricePerPole: number | null }
export type SurveyService = {
  surveyServiceId: string; code: string; name: string; description: string; serviceType: string
  status: 'ACTIVE' | 'EXPERIMENTAL' | 'RETIRED'; version: number; currentPrice: ServicePrice | null
}
// Tóm tắt bảng giá V3 trong catalogue public (BE d79b245e: PublicPricingConfigSummaryResponse).
export type CataloguePricingConfig = {
  configId: string | null; versionNumber: number; source: string
  hubLatitude: number; hubLongitude: number
  pricePerPolePerService: number; minTripFeeMap: number; minTripFeeCombo: number; depositRateOnFloor: number
  freeRadiusKm: number; travelRatePerKm: number; longDistanceThresholdKm: number; longDistanceSurcharge: number; maxServiceRadiusKm: number
  cancellationCutoffHours: number; healthClaimWindowDays: number; mapClaimWindowDays: number; rawImageRetentionDays: number; reflightScheduleWindowDays: number
  currency: string; taxAndPaymentNote: string
}
type CatalogueServiceV3 = {
  surveyServiceId: string; code: 'MAP' | 'COMBO'; name: string; description: string; pricePerPole: number; currency: string
  preliminaryLimitations: string[]; mappingPricePerPole?: number | null; plantHealthPricePerPole?: number | null
  // Phí sàn của gói và phần cọc tính trên phí sàn (chưa gồm phí di chuyển T(d)).
  minimumTripFee?: number | null; depositFloorPart?: number | null
}
// Danh mục V3 đã chuẩn hóa cho trang đăng ký khảo sát (chỉ MAP / COMBO).
// Không còn sharedDeposit (deprecated): tiền cọc gồm T(d) nên lấy từ pricing-estimate.
export type SurveyIntakeCatalogue = {
  services: (CatalogueServiceV3 & { isExperimental?: boolean })[]
  pricingConfig?: CataloguePricingConfig | null
}
export type SurveyCatalogueV3 = {
  isBookable: boolean
  services: (Omit<CatalogueServiceV3, 'code'> & { code: string })[]
  pricingConfig?: CataloguePricingConfig | null
}
export type PriceHistory = { priceVersionId: string; pricePerPole: number | null; legacyPricePerHa: number | null; currency: string; effectiveFrom: string; effectiveTo: string | null; isLegacyPerHectarePrice: boolean; mappingPricePerPole: number | null; plantHealthPricePerPole: number | null }
export type RequestKind = 'NEW_CUSTOMER' | 'EXISTING_TENANT_NEW_FARM' | 'EXISTING_FARM_SURVEY'
export type RequestStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
export type DuplicateTenantMatch = { tenantId: string; code: string; name: string; status: string }
export type DuplicateSurveyRequestMatch = { requestId: string; requestNumber: string; tenantName: string; applicantEmail: string; status: string; createdAt: string }
export type DuplicateCompanyWarning = {
  hasPotentialDuplicate: boolean
  matchingTenants: DuplicateTenantMatch[]
  matchingRequests: DuplicateSurveyRequestMatch[]
}
export type SurveyRequest = {
  id: string; requestNumber: string; kind: RequestKind; status: RequestStatus
  surveyServiceId: string; surveyServiceCode: string; tenantId: string | null; farmId: string | null
  tenantCode: string | null; tenantName: string | null; farmName: string; approximateAreaHa: number; estimatedPoleCount: number | null
  createdAt: string; updatedAt: string; version: number
  hasPotentialDuplicateCompany?: boolean
}
export type RequestDetail = SurveyRequest & {
  surveyServiceName: string; applicantName: string; applicantEmail: string; applicantPhone: string; farmAddress: string
  candidateLocation: { longitude: number; latitude: number; isApprovedFarmBoundary: boolean }
  preferredStartAt: string | null; preferredEndAt: string | null; notes: string | null
  checklistVersion: string; checklistItems: { code: string; description: string }[]
  reviews: { id: string; decision: string; reason: string; reviewedAt: string; checklistSnapshot: unknown }[]
  duplicateCompanyWarning?: DuplicateCompanyWarning | null
  // Quote BE chốt lúc khách gửi (đã gồm chỉnh tay khoảng cách nếu có).
  indicativeQuote?: SurveyRequestQuote | null
}
export type ReviewCode = 'contact-valid' | 'dragon-fruit-farm-confirmed' | 'service-area-supported' | 'candidate-location-sufficient'
export type ReviewChecklist = Record<ReviewCode, boolean> & { notes: string | null }
export type ReviewDecision = { expectedVersion: number; reason: string; checklist: ReviewChecklist }
// ApproveSurveyRequestApiResponse (route V3 và route cũ trả cùng dạng).
export type Approval = {
  surveyRequestId: string; requestNumber: string; surveyOrderId: string; orderNumber: string; orderStatus: string
  tenantId: string; farmId: string; requiresBaselineMapping: boolean; ownerInvitationId: string | null
  flightDeadlineAt?: string | null; flightDeadlineDays?: number | null
}
export type SurveyIntakeReceipt = {
  requestNumber: string
  tenantCode?: string | null
  trackingToken?: string
  // Quote đã chốt lúc gửi (bảng giá, khoảng cách, phí di chuyển, cọc).
  indicativeQuote?: SurveyRequestQuote | null
}
export type ExistingFarmIntake = { surveyServiceId: string; estimatedPoleCount: number | null; preferredStartAt: string | null; preferredEndAt: string | null; notes: string | null }
export type NewFarmIntake = ExistingFarmIntake & { farmName: string; farmAddress: string; approximateAreaHa: number; longitude: number; latitude: number }
export type PublicIntake = NewFarmIntake & { tenantName: string; applicantName: string; applicantEmail: string; applicantPhone: string }
export type AssignedFarm = { tenantId: string; farmId: string; code: string; name: string; address: string | null; areaHectares: number | null; assignedAt: string }
export type FarmManagerAssignment = { assignmentId: string; tenantId: string; farmId: string; systemManagerProfileId: string; managerUserId: string; assignedAt: string; version: number }
