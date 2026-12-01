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
