import type { ComboInvoicePricing } from './v3Types'

export type OwnerAppointment = {
  appointmentId: string; purpose: string; startAt: string; endAt: string; status: string; appointmentVersion: number
}

export type OwnerSurveyOrder = {
  surveyOrderId: string; orderNumber: string; farmId: string; farmName: string
  serviceCode: string; serviceName: string; status: string; orderVersion: number
  createdAt: string; updatedAt: string; currentAppointment: OwnerAppointment | null
}

export type OwnerSurveyInvoice = {
  orderId: string; invoiceRevisionNumber: number; verifiedBillablePoleCount: number
  pricePerPole: number; currency: string; totalAmount: number; dueAmount: number
  orderStatus: string; checkoutToken: string | null
  comboPricing?: ComboInvoicePricing | null
}
export type OwnerBalanceCheckout = {
  orderId: string; paymentId: string; invoiceRevisionId: string; invoiceRevisionNumber: number | null
  amount: number; currency: string; paymentStatus: string; redirectUrl: string | null; expiresAt: string | null
}
export type OwnerCancellationBody = {
  operationId: string; payloadFingerprint: string; expectedOrderVersion: number; reasonCode: string; reasonDescription: string
}
