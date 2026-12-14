import type { InvoicePricingFields, OrderPricingFields } from './pricingApi'
import type { ComboInvoicePricing } from './v3Types'

export type RequestKind = 'FIRST' | 'FOLLOW_UP'
export type FlightType = 'MAP' | 'DISEASE_CAPTURE' | 'REFLIGHT'
export type BaseFlightType = 'MAP' | 'DISEASE_CAPTURE'
export type CaptureAttemptStatusCode = 'PLANNED' | 'PREFLIGHT_READY' | 'IN_FLIGHT' | 'AWAITING_UPLOAD' | 'UPLOADED'
  | 'PROCESSING' | 'ACCEPTED' | 'REFLIGHT_REQUIRED' | 'FLIGHT_FAILED' | 'CANCELLED'

// purpose giữ nguyên 'CAPTURE' | 'DISEASE_CAPTURE' cho các quy tắc thao tác; flightType (BE caf5003) chỉ để đặt tiêu đề.
export type OwnerAppointment = {
  appointmentId: string; purpose: string; flightType?: FlightType | null; startAt: string; endAt: string; status: string; appointmentVersion: number
}

// Các trường từ requestKind trở xuống do BE caf5003 thêm; để tùy chọn vì phản hồi cũ chưa có.
export type OwnerSurveyOrder = {
  surveyOrderId: string; orderNumber: string; farmId: string; farmName: string
  serviceCode: string; serviceName: string; status: string; orderVersion: number
  createdAt: string; updatedAt: string; currentAppointment: OwnerAppointment | null
  requestKind?: RequestKind | null
  flightCount?: number                 // không tính PLANNED, PREFLIGHT_READY, CANCELLED
  completedFlightCount?: number        // số lượt ACCEPTED
  pricePerPole?: number | null
  mappingPricePerPole?: number | null
  plantHealthPricePerPole?: number | null
  depositAmount?: number | null
  currency?: string
  invoiceTotalAmount?: number | null
  paidAmount?: number
  dueAmount?: number | null            // null khi chưa chốt hóa đơn
} & OrderPricingFields

export type OwnerSurveyFlight = {
  captureAttemptId: string; attemptIndex: number; flightType: FlightType; baseFlightType: BaseFlightType
  isReflight: boolean; isFreeReflight: boolean; reflightTriggerStatus: 'REFLIGHT_REQUIRED' | 'FLIGHT_FAILED' | null
  status: CaptureAttemptStatusCode; startedAt: string | null; endedAt: string | null
}

export type OwnerSurveyInvoice = {
  orderId: string; invoiceRevisionNumber: number; verifiedBillablePoleCount: number
  pricePerPole: number; currency: string; totalAmount: number; dueAmount: number
  orderStatus: string; checkoutToken: string | null
  comboPricing?: ComboInvoicePricing | null
  depositCreditedAmount?: number       // cọc đã khấu trừ, nằm trong paidAmount
  paidAmount?: number                  // tiền hợp lệ đã thu ròng; dueAmount = max(0, totalAmount - paidAmount)
  overpaymentAmount?: number
} & InvoicePricingFields
export type OwnerBalanceCheckout = {
  orderId: string; paymentId: string; invoiceRevisionId: string; invoiceRevisionNumber: number | null
  amount: number; currency: string; paymentStatus: string; redirectUrl: string | null; expiresAt: string | null
}
export type OwnerCancellationBody = {
  operationId: string; payloadFingerprint: string; expectedOrderVersion: number; reasonCode: string; reasonDescription: string
}
