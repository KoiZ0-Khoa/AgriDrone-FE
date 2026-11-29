import type { AppRole } from '../auth/types'
import type { NotificationTarget } from './notificationApi'

export const refundCaseAnchor = (caseId: string) => `refund-case-${caseId.toLowerCase()}`

export function notificationDestination(role: AppRole, target: NotificationTarget | null) {
  if (!target?.orderId) return null
  const orderId = encodeURIComponent(target.orderId)
  const result = `/survey-payments/${orderId}/result`
  if (target.type === 'SURVEY_RESULT') return role === 'OWNER' ? result : null
  if (target.type !== 'QUALITY_REFUND' || !target.caseId) return null

  const hash = `#${encodeURIComponent(refundCaseAnchor(target.caseId))}`
  if (role === 'OWNER') return result + hash
  if (role === 'SYSTEM_MANAGER') return `/manager/orders/${orderId}${hash}`
  if (role === 'SYSTEM_ADMIN') return `/system/survey-orders/quality-refunds/${orderId}${hash}`
  return null
}
