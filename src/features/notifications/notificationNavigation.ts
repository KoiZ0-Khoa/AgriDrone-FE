import type { AppRole } from '../auth/types'
import type { NotificationTarget } from './notificationApi'

export const refundCaseAnchor = (caseId: string) => `refund-case-${caseId.toLowerCase()}`

export function notificationDestination(role: AppRole, target: NotificationTarget | null) {
  if (!target) return null
  if (target.type === 'SURVEY_REQUEST') {
    return role === 'SYSTEM_ADMIN' && target.requestId ? `/system/survey-requests/${encodeURIComponent(target.requestId)}` : null
  }
  if (!target.orderId) return null

  const orderId = encodeURIComponent(target.orderId)
  const ownerOrder = `/survey-payments/${orderId}`
  const managerOrder = `/manager/orders/${orderId}`
  if (target.type === 'SURVEY_ORDER') {
    if (role === 'OWNER') return ownerOrder
    if (role === 'SYSTEM_MANAGER') return managerOrder
    return null
  }

  const result = `${ownerOrder}/result`
  if (target.type === 'SURVEY_RESULT') return role === 'OWNER' ? result : null
  if (target.type !== 'QUALITY_REFUND' || !target.caseId) return null

  const hash = `#${encodeURIComponent(refundCaseAnchor(target.caseId))}`
  if (role === 'OWNER') return result + hash
  if (role === 'SYSTEM_MANAGER') return managerOrder + hash
  if (role === 'SYSTEM_ADMIN') return `/system/survey-orders/quality-refunds/${orderId}${hash}`
  return null
}

export function extractOrderNumber(text: string | null | undefined): string | null {
  if (!text) return null
  const match = text.match(/\b(SO-[A-Za-z0-9-]+)\b/)
  return match ? match[1] : null
}

export function adminNotificationHint(
  role: AppRole,
  item: { title: string; message: string; target: NotificationTarget | null },
): { orderNumber: string | null; fallbackPath: string | null; anchor: string | null } {
  if (role !== 'SYSTEM_ADMIN' || item.target) return { orderNumber: null, fallbackPath: null, anchor: null }
  const orderNumber = extractOrderNumber(item.message) ?? extractOrderNumber(item.title)
  const combined = `${item.title} ${item.message}`.toLowerCase()
  const isDeadline = combined.includes('gia hạn') || combined.includes('quá hạn')
  const isFieldCheckin = combined.includes('check-in') || combined.includes('ngoài phạm vi')
  const isManagerSchedule = combined.includes('checkout') || combined.includes('sẵn sàng nhận đơn')
  if (orderNumber) {
    return {
      orderNumber,
      fallbackPath: '/system/survey-orders',
      anchor: isDeadline ? '#deadline-overruns' : isFieldCheckin ? '#field-evidences' : null,
    }
  }
  if (isManagerSchedule) return { orderNumber: null, fallbackPath: '/system/managers/schedule', anchor: null }
  return { orderNumber: null, fallbackPath: null, anchor: null }
}
