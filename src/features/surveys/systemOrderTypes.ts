import type { OrderPricingFields } from './pricingApi'
import type { OwnerAppointment, OwnerSurveyFlight } from './ownerOrderTypes'
// Nghiệp vụ V3: Admin hủy khi khách vi phạm (giữ cọc, không hoàn) hoặc khi sự cố phía AgriDrone không thể hoàn thành
// dịch vụ (hoàn 100%). Thời tiết / sự cố tạm thời xử lý bằng dời lịch hẹn. Khách tự hủy trước hạn đi qua route của Owner.
export type AdminCancellationKind = 'CUSTOMER_VIOLATION' | 'SERVICE_FAILURE'
export type AdminCancellationBody = {
  requesterId: string
  decisionKind: AdminCancellationKind
  requestedRetentionAmount: 0
  reasonCode: string
  reasonDescription: string
  expectedOrderVersion: number
  operationId: string
  payloadFingerprint: string
}

// GET /api/v3/system-admin/survey-orders (BE caf5003): chỉ trả đơn V3, không có đơn LEGACY.
export type SystemOrder = {
  surveyOrderId: string; orderNumber: string
  tenantId: string; tenantName: string
  farmId: string; farmName: string; farmCode: string | null
  serviceCode: string; serviceName: string
  requestKind: 'FIRST' | 'FOLLOW_UP' | null
  status: string; orderVersion: number
  flightCount: number; completedFlightCount: number
  pricePerPole: number | null
  mappingPricePerPole: number | null // null với MAP
  plantHealthPricePerPole: number | null // null với MAP
  mappingPoleCount: number | null
  plantHealthPoleCount: number | null // null với MAP
  mappingSubtotal: number | null
  plantHealthSubtotal: number | null
  depositAmount: number | null
  currency: string
  invoiceTotalAmount: number | null // null khi chưa chốt hóa đơn
  paidAmount: number
  dueAmount: number | null // null khi chưa chốt hóa đơn
  createdAt: string; updatedAt: string
  currentManagerAssignmentId?: string | null
  assignmentStatus?: string | null
  flightDeadlineDays?: number | null
  currentFlightDeadlineAt?: string | null
  isDeadlineOverdue?: boolean
} & OrderPricingFields
// year/month/quarter lọc theo ngày tạo đơn (UTC+7); month và quarter không đi cùng nhau.
export type SystemOrderFilters = { status?: string; tenantId?: string; farmId?: string; orderId?: string; orderNumber?: string; serviceCode?: string; year?: string; month?: string; quarter?: string }

// GET /api/v3/system-admin/survey-orders/{orderId} (BE caf5003): cùng trường với dòng danh sách, thêm lịch hiện tại,
// các lượt bay và Manager phụ trách.
export type SystemOrderDetail = SystemOrder & {
  currentAppointment: OwnerAppointment | null
  flights: OwnerSurveyFlight[]
  assignedManagerProfileId: string | null
  assignedManagerName: string | null
  assignedAt?: string | null
  acceptedAt?: string | null
  checkedOutAt?: string | null
  initialFlightDeadlineAt?: string | null
  deadlineLocalDate?: string | null
  deadlineTimeZoneId?: string | null
}
