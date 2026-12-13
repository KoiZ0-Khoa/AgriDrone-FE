import type { AppRole } from '../auth/types'
import { validGuid } from './baseMapWorkflow'

type OrderChangeType = 'SURVEY_ORDER' | 'SURVEY_PAYMENT' | 'SURVEY_RESULT' | 'QUALITY_REFUND'
export type SurveyChange = { type: 'SURVEY_REQUEST'; requestId: string }
  | { type: OrderChangeType; orderId: string; farmId: string }

export function parseSurveyChange(data: string): SurveyChange | null {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || !('type' in value)) return null
  if (value.type === 'SURVEY_REQUEST') {
    return 'requestId' in value && typeof value.requestId === 'string' && validGuid(value.requestId)
      ? { type: value.type, requestId: value.requestId }
      : null
  }
  switch (value.type) {
    case 'SURVEY_ORDER':
    case 'SURVEY_PAYMENT':
    case 'SURVEY_RESULT':
    case 'QUALITY_REFUND':
      return 'orderId' in value && typeof value.orderId === 'string' && validGuid(value.orderId)
        && 'farmId' in value && typeof value.farmId === 'string' && validGuid(value.farmId)
        ? { type: value.type, orderId: value.orderId, farmId: value.farmId }
        : null
    default:
      return null
  }
}

export function surveyQueryPrefixes(role: AppRole, email: string, tenantId: string | null, change?: SurveyChange): string[][] {
  const requestId = change?.type === 'SURVEY_REQUEST' ? change.requestId : undefined
  const orderChange = change?.type !== 'SURVEY_REQUEST' ? change : undefined
  const orderId = orderChange?.orderId
  const farmId = orderChange?.farmId
  const keys: string[][] = []
  const appliesTo = (...types: SurveyChange['type'][]) => !change || types.includes(change.type)
  const forId = (key: string[], id: string | undefined) => id ? [...key, id] : key

  if (role === 'SYSTEM_ADMIN') {
    if (appliesTo('SURVEY_REQUEST')) keys.push(['survey-requests'], forId(['survey-request'], requestId))
    if (appliesTo('SURVEY_ORDER', 'SURVEY_PAYMENT', 'SURVEY_RESULT')) keys.push(['system-survey-orders'], forId(['system-survey-order'], orderId))
    if (appliesTo('SURVEY_ORDER')) keys.push(forId(['admin-field-evidences'], orderId))
    if (appliesTo('QUALITY_REFUND')) keys.push(['quality-refunds', 'admin', email, 'queue'], forId(['quality-refunds', 'admin', email], orderId))
  }

  if (role === 'SYSTEM_MANAGER') {
    if (appliesTo('SURVEY_ORDER', 'SURVEY_PAYMENT', 'SURVEY_RESULT')) keys.push(
      ['manager-orders'], forId(['manager-order-context'], orderId), forId(['manager-order-scope'], orderId),
    )
    if (appliesTo('SURVEY_ORDER')) keys.push(forId(['capture-attempts'], orderId), forId(['manager-field-evidences'], orderId))
    if (appliesTo('QUALITY_REFUND')) keys.push(forId(['quality-refunds', 'manager', email], orderId))
  }

  if (role === 'OWNER' && tenantId) {
    if (appliesTo('SURVEY_ORDER', 'SURVEY_PAYMENT', 'SURVEY_RESULT')) keys.push(
      ['owner-survey-orders', tenantId], forId(['owner-survey-order', tenantId], orderId),
    )
    if (appliesTo('SURVEY_PAYMENT')) keys.push(
      forId(['owner-survey-invoice', tenantId], orderId), forId(['owner-payment-history', tenantId], orderId),
    )
    if (appliesTo('SURVEY_RESULT')) {
      const mapScope = `${role}:${tenantId}:${email}`
      keys.push(
        forId(['owner-published-result', tenantId], orderId), forId(['owner-published-history', tenantId], farmId),
        forId(['owner-compare-surveys', tenantId], farmId), forId(['farm-map-versions', mapScope], farmId),
        forId(['farm-map-version', mapScope], farmId),
      )
    }
    if (appliesTo('SURVEY_RESULT', 'QUALITY_REFUND')) keys.push(forId(['quality-refunds', 'owner', tenantId], orderId))
  }
  return keys
}

export function matchesSurveyQuery(queryKey: readonly unknown[], prefixes: readonly string[][]): boolean {
  return prefixes.some(prefix => prefix.every((part, index) => {
    const value = queryKey[index]
    return typeof value === 'string' && part.toLowerCase() === value.toLowerCase()
  }))
}
