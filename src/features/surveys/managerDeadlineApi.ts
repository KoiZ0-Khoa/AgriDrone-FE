import { ApiError, apiRequest } from '../../api/client'
import type { Page } from './types'
import type {
  AssignOrderManagerBody,
  DeadlineEvidenceUploadResult,
  DecideManagerDeadlineOverrunBody,
  ManagerAvailabilityBoardFilters,
  ManagerAvailabilityBoardItem,
  ManagerDeadlineOverrunView,
  ManagerFlightDeadlinePolicyItem,
  ManagerOrderAssignmentActionView,
  ManagerScheduleDetail,
  MyManagerScheduleView,
  PublishManagerFlightDeadlinePolicyBody,
  SubmitManagerDeadlineOverrunBody,
  V3OrderManagerChangeView,
} from './managerDeadlineTypes'

const id = encodeURIComponent
const managerOrders = '/api/v3/system-manager/survey-orders'
const adminOrders = '/api/v3/system-admin/survey-orders'
const adminPolicies = '/api/v3/system-admin/manager-flight-deadline-policies'
const adminManagers = '/api/v3/system-admin/managers'

// Wave 4 — Manager accept / decline / checkout
export const acceptAssignedOrder = (
  token: string,
  orderId: string,
  body: { expectedOrderVersion: number; operationId: string; note?: string | null },
) => apiRequest<ManagerOrderAssignmentActionView>(`${managerOrders}/${id(orderId)}/accept`, { method: 'POST', token, body })

export const declineAssignedOrder = (
  token: string,
  orderId: string,
  body: { expectedOrderVersion: number; operationId: string; reason: string },
) => apiRequest<ManagerOrderAssignmentActionView>(`${managerOrders}/${id(orderId)}/decline`, { method: 'POST', token, body })

export const checkoutAssignedOrder = (
  token: string,
  orderId: string,
  body: { expectedOrderVersion: number; operationId: string; note?: string | null },
) => apiRequest<ManagerOrderAssignmentActionView>(`${managerOrders}/${id(orderId)}/checkout`, { method: 'POST', token, body })

// Wave 5 — Admin Flight Deadline Policy
export function getManagerDeadlinePolicies(token: string, offset = 0, limit = 50, signal?: AbortSignal) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) })
  return apiRequest<ManagerFlightDeadlinePolicyItem[]>(`${adminPolicies}?${params}`, { token, signal, cache: 'no-store' })
}

export async function getActiveManagerDeadlinePolicy(token: string, signal?: AbortSignal): Promise<ManagerFlightDeadlinePolicyItem | null> {
  try {
    return await apiRequest<ManagerFlightDeadlinePolicyItem>(`${adminPolicies}/active`, { token, signal, cache: 'no-store' })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export const publishManagerDeadlinePolicy = (token: string, body: PublishManagerFlightDeadlinePolicyBody) =>
  apiRequest<ManagerFlightDeadlinePolicyItem>(adminPolicies, { method: 'POST', token, body })

// Wave 5 — Admin Reassign Order Manager (with optional flightDeadlineDays)
export const assignSystemOrderManager = (token: string, orderId: string, body: AssignOrderManagerBody) =>
  apiRequest<V3OrderManagerChangeView>(`${adminOrders}/${id(orderId)}/manager`, { method: 'PUT', token, body })

// Wave 5 — Manager Overrun Evidence & Submissions
export function uploadManagerOverrunEvidence(token: string, orderId: string, file: File) {
  const form = new FormData()
  form.append('file', file)
  return apiRequest<DeadlineEvidenceUploadResult>(`${managerOrders}/${id(orderId)}/deadline-overrun-evidence`, { method: 'POST', token, body: form })
}

export const submitManagerDeadlineOverrun = (token: string, orderId: string, body: SubmitManagerDeadlineOverrunBody) =>
  apiRequest<ManagerDeadlineOverrunView>(`${managerOrders}/${id(orderId)}/deadline-overruns`, { method: 'POST', token, body })

export const getManagerOrderDeadlineOverruns = (token: string, orderId: string, signal?: AbortSignal) =>
  apiRequest<ManagerDeadlineOverrunView[]>(`${managerOrders}/${id(orderId)}/deadline-overruns`, { token, signal, cache: 'no-store' })

// Wave 5 — Admin Overrun Review & Evidence Presigned URL
export const getAdminOrderDeadlineOverruns = (token: string, orderId: string, signal?: AbortSignal) =>
  apiRequest<ManagerDeadlineOverrunView[]>(`${adminOrders}/${id(orderId)}/deadline-overruns`, { token, signal, cache: 'no-store' })

export const decideOrderDeadlineOverrun = (
  token: string,
  orderId: string,
  overrunId: string,
  body: DecideManagerDeadlineOverrunBody,
) => apiRequest<ManagerDeadlineOverrunView>(`${adminOrders}/${id(orderId)}/deadline-overruns/${id(overrunId)}/decide`, { method: 'POST', token, body })

export const getAdminOverrunEvidenceUrl = (token: string, orderId: string, overrunId: string) =>
  apiRequest<{ url: string }>(`${adminOrders}/${id(orderId)}/deadline-overruns/${id(overrunId)}/evidence-url`, { token, cache: 'no-store' })

// Wave 5 — Schedule Queries (Admin Board, Admin Detail, Manager My Schedule)
export function getManagerAvailabilityBoard(
  token: string,
  pageNumber = 1,
  filters: ManagerAvailabilityBoardFilters = {},
  pageSize = 20,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ pageNumber: String(pageNumber), pageSize: String(pageSize) })
  if (filters.availability) params.set('availability', filters.availability)
  if (typeof filters.onlyAssignable === 'boolean') params.set('onlyAssignable', String(filters.onlyAssignable))
  if (typeof filters.hasOverdueDeadline === 'boolean') params.set('hasOverdueDeadline', String(filters.hasOverdueDeadline))
  if (filters.search?.trim()) params.set('search', filters.search.trim())
  return apiRequest<Page<ManagerAvailabilityBoardItem>>(`${adminManagers}/availability?${params}`, { token, signal, cache: 'no-store' })
}

export const getAdminManagerSchedule = (token: string, profileId: string, signal?: AbortSignal) =>
  apiRequest<ManagerScheduleDetail>(`${adminManagers}/${id(profileId)}/schedule`, { token, signal, cache: 'no-store' })

export const getMyManagerSchedule = (token: string, signal?: AbortSignal) =>
  apiRequest<MyManagerScheduleView>(`${managerOrders}/my-schedule`, { token, signal, cache: 'no-store' })
