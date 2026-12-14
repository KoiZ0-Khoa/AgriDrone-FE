import { ApiError, apiRequest } from '../../api/client'
import type {
  CaptureFieldEvidenceView,
  FieldCheckinPolicyItem,
  PublishFieldCheckinPolicyBody,
} from './fieldCheckinTypes'

const id = encodeURIComponent
const adminPolicies = '/api/v3/system-admin/field-checkin-policies'
const adminOrders = '/api/v3/system-admin/survey-orders'
const managerOrders = '/api/v3/system-manager/survey-orders'

// Admin — Field Check-in Policy (versioned, fail-closed)
export async function getActiveFieldCheckinPolicy(token: string, signal?: AbortSignal): Promise<FieldCheckinPolicyItem | null> {
  try {
    return await apiRequest<FieldCheckinPolicyItem>(`${adminPolicies}/active`, { token, signal, cache: 'no-store' })
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || (error.status === 409 && error.code === 'FIELD_CHECKIN_POLICY_NOT_CONFIGURED'))) {
      return null
    }
    throw error
  }
}

export function getFieldCheckinPolicies(token: string, offset = 0, limit = 50, signal?: AbortSignal) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) })
  return apiRequest<FieldCheckinPolicyItem[]>(`${adminPolicies}?${params}`, { token, signal, cache: 'no-store' })
}

export const publishFieldCheckinPolicy = (token: string, body: PublishFieldCheckinPolicyBody) =>
  apiRequest<FieldCheckinPolicyItem>(adminPolicies, { method: 'POST', token, body })

// Admin — Order Field Check-in Evidences & Presigned MinIO URL
export const getAdminOrderFieldEvidences = (token: string, orderId: string, signal?: AbortSignal) =>
  apiRequest<CaptureFieldEvidenceView[]>(`${adminOrders}/${id(orderId)}/field-evidences`, { token, signal, cache: 'no-store' })

export const getAdminFieldEvidenceUrl = (token: string, orderId: string, evidenceId: string) =>
  apiRequest<{ url: string }>(`${adminOrders}/${id(orderId)}/field-evidences/${id(evidenceId)}/url`, { token, cache: 'no-store' })

// Manager — Attempt Field Check-in Evidences & Presigned MinIO URL
export const getManagerAttemptFieldEvidences = (token: string, orderId: string, attemptId: string, signal?: AbortSignal) =>
  apiRequest<CaptureFieldEvidenceView[]>(`${managerOrders}/${id(orderId)}/capture-attempts/${id(attemptId)}/field-evidences`, { token, signal, cache: 'no-store' })

export const getManagerFieldEvidenceUrl = (token: string, orderId: string, attemptId: string, evidenceId: string) =>
  apiRequest<{ url: string }>(`${managerOrders}/${id(orderId)}/capture-attempts/${id(attemptId)}/field-evidences/${id(evidenceId)}/url`, { token, cache: 'no-store' })
