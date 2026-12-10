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
// Danh mục V3 đã chuẩn hóa cho trang đăng ký khảo sát (chỉ MAP / COMBO).
export type SurveyIntakeCatalogue = {
  services: {
    surveyServiceId: string; name: string; description: string
    pricePerPole: number; currency: string; isExperimental?: boolean; preliminaryLimitations?: string[]
    // BE caf5003: tách đơn giá COMBO; null với MAP.
    mappingPricePerPole?: number | null; plantHealthPricePerPole?: number | null
  }[]
  sharedDeposit?: { amount: number; currency: string }
}
export type SurveyCatalogueV3 = {
  isBookable: boolean
  sharedDeposit: NonNullable<SurveyIntakeCatalogue['sharedDeposit']>
  services: { surveyServiceId: string; code: string; name: string; description: string; pricePerPole: number; currency: string; preliminaryLimitations: string[]; mappingPricePerPole?: number | null; plantHealthPricePerPole?: number | null }[]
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
  indicativeQuote?: { currency: string; depositAmount: number; indicativeTotalAmount: number | null }
}
export type ExistingFarmIntake = { surveyServiceId: string; estimatedPoleCount: number | null; preferredStartAt: string | null; preferredEndAt: string | null; notes: string | null }
export type NewFarmIntake = ExistingFarmIntake & { farmName: string; farmAddress: string; approximateAreaHa: number; longitude: number; latitude: number }
export type PublicIntake = NewFarmIntake & { tenantName: string; applicantName: string; applicantEmail: string; applicantPhone: string }
export type AssignedFarm = { tenantId: string; farmId: string; code: string; name: string; address: string | null; areaHectares: number | null; assignedAt: string }
export type FarmManagerAssignment = { assignmentId: string; tenantId: string; farmId: string; systemManagerProfileId: string; managerUserId: string; assignedAt: string; version: number }
