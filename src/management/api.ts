import { ApiError, apiRequest as request } from '../api/client'

export type Page<T> = { items: T[]; pageNumber: number; pageSize: number; totalCount: number; hasNextPage: boolean }
export type Status = number | 'ACTIVE' | 'INACTIVE' | 'LOCKED' | 'Active' | 'Inactive' | 'Locked'
export type MemberRole = number | 'OWNER' | 'TENANT_ADMIN' | 'MEMBER' | 'Owner' | 'TenantAdmin' | 'Member'
export type User = { id: string; email: string; fullName: string; phone: string | null; status: Status; role?: MemberRole }
export type Tenant = { id: string; code: string; name: string; status: Status }
export type Membership = { id: string; tenantId: string; role: MemberRole; status: Status }
export type Profile = { fullName: string; phone: string | null }
export type PlantConditionType = 'DISEASE' | 'ABIOTIC_DAMAGE' | 'MECHANICAL_DAMAGE' | 'OTHER'
export type PlantHealthMetadata = { datasetVersion?: string | null; annotationRuleVersion?: string | null; teamLabelLimitation?: string | null }
export type PlantHealthLabelKind = 'SUSPECTED_DISEASE' | 'CONFUSING_NON_DISEASE'
export type PlantCondition = PlantHealthMetadata & { id: string; code: string; name: string; scientificName: string | null; conditionType: PlantConditionType; description: string | null; revisionNumber: number; version?: number; plantHealthLabelKind?: PlantHealthLabelKind | null }
export type PlantConditionDetail = PlantCondition & { isActive: boolean; createdAt: string; retiredAt: string | null; version: number }
export type HarvestQualityGrade = { id: string; code: string; name: string; displayOrder: number; revisionNumber: number; version?: number }
export type HarvestQualityGradeDetail = HarvestQualityGrade & { supersedesId: string | null; isActive: boolean; createdAt: string; version: number }
export type HealthLevel = { id: string; code: string; name: string; rank: number | null; isHealthy: boolean; description: string | null }
export type FarmRole = 'MANAGER' | 'WORKER'
export type FarmScope = 'ALL_ZONES' | 'SELECTED_ZONES'
export type FarmMember = { farmMembershipId: string; farmId: string; userId: string; email: string; fullName: string; tenantRole: string; role: FarmRole; accessScope: FarmScope; zoneIds: string[]; status: 'ACTIVE' | 'INACTIVE'; version: number; joinedAt: string }
export type MyFarmAssignment = { farmMembershipId: string; farm: { id: string; code: string; name: string; address: string | null; areaHectares: number | null }; role: FarmRole; accessScope: FarmScope; zones: { id: string; code: string; name: string; areaHectares: number | null }[]; status: 'ACTIVE' | 'INACTIVE'; version: number; joinedAt: string }
const id = encodeURIComponent
/** Legacy contract; the current BE does not expose this route. Do not use in tenant screens. */
export const getMembers = (token: string, page: number) => request<Page<User>>(`/tenants/current/users?pageNumber=${page}&pageSize=20`, { token })
export const getTenants = (token: string, page: number) => request<Page<Tenant>>(`/api/system/tenants/all?pageNumber=${page}&pageSize=20`, { token })
export const getUsers = (token: string, page: number) => request<Page<User>>(`/api/users?pageNumber=${page}&pageSize=20`, { token })
export const getMemberships = (token: string, userId: string, page: number) => request<Page<Membership>>(`/api/system/users/${id(userId)}/tenants?pageNumber=${page}&pageSize=20`, { token })
export const updateProfile = (token: string, body: { name: string; phone: string }) => request<Profile>('/current/profile', { method: 'PUT', token, body })
export const changePassword = (token: string, body: { oldPassword: string; newPassword: string }) => request('/current/change-password', { method: 'PUT', token, body })
export const updateFarm = (token: string, farmId: string, body: FarmUpdate) => request(`/api/farms/${id(farmId)}`, { method: 'PUT', token, body: { name: body.name, address: body.address, centerPoint: body.centerPoint, areaHectares: body.areaHectares, expectedVersion: body.expectedVersion } })
export const changeMemberRole = (token: string, userId: string, role: 'MEMBER' | 'TENANT_ADMIN') => request<void>(`/api/tenants/current/members/${id(userId)}/role`, { method: 'PUT', token, body: { role } })
export const changeMemberStatus = (token: string, userId: string, status: 'ACTIVE' | 'INACTIVE') => request<void>(`/api/tenants/current/members/${id(userId)}/status`, { method: 'PUT', token, body: { status } })
export const transferOwnership = (token: string, newOwnerUserId: string) => request<void>('/api/tenants/current/transfer-ownership', { method: 'POST', token, body: { newOwnerUserId } })
export const inviteAdmin = (token: string, email: string) => request('/current/invitations/tenant-admin', { method: 'POST', token, body: { email } })
export const inviteMember = (token: string, email: string) => request('/api/tenants/current/invitations/member', { method: 'POST', token, body: { email } })
export function getFarmMembers(token: string, farmId: string, page: number, role = '', status = '', signal?: AbortSignal) {
  const params = new URLSearchParams({ pageNumber: String(page), pageSize: '20' })
  if (role) params.set('role', role)
  if (status) params.set('status', status)
  return request<Page<FarmMember>>(`/api/farms/${id(farmId)}/members?${params}`, { token, signal })
}
/** Legacy contract; the current BE does not expose tenant farm assignments. */
export function getMyFarmAssignments(token: string, page: number, role = '', signal?: AbortSignal) {
  const params = new URLSearchParams({ pageNumber: String(page), pageSize: '20' })
  if (role) params.set('role', role)
  return request<Page<MyFarmAssignment>>(`/api/users/me/farm-assignments?${params}`, { token, signal })
}
export const revokeFarmAssignment = (token: string, farmId: string, userId: string, body: { expectedVersion: number; reason: string | null }) => request<void>(`/api/farms/${id(farmId)}/members/${id(userId)}/assignment`, { method: 'DELETE', token, body })
export type InvitationPreview = {
  maskedEmail: string
  tenantName: string
  role: MemberRole
  expiresAt: string
  requiresAccountCreation: boolean
  presetFullName?: string | null
  presetPhone?: string | null
  requiresFullName?: boolean
  requiresPhone?: boolean
}
export type InvitationKind = 'tenant' | 'system-manager'
export type SystemManagerInvitationPreview = {
  maskedEmail: string
  role: 'SYSTEM_MANAGER'
  expiresAt: string
  requiresAccountCreation: boolean
  requiresPhone?: boolean
}
export type AcceptInvitationRequest = { token: string; password: string | null; fullName: string | null; phone: string | null }
export const previewInvitation = (token: string, signal?: AbortSignal) => request<InvitationPreview>('/api/auth/invitations/preview', { method: 'POST', body: { token }, signal })
export const acceptInvitation = (body: AcceptInvitationRequest) => request('/invitations/accept', { method: 'POST', body })
export const previewSystemManagerInvitation = (token: string, signal?: AbortSignal) => request<SystemManagerInvitationPreview>('/api/auth/system-manager-invitations/preview', { method: 'POST', body: { token }, signal })
export const acceptSystemManagerInvitation = (body: AcceptInvitationRequest) => request<{ userId: string; profileId: string; accountCreated: boolean }>('/api/auth/system-manager-invitations/accept', { method: 'POST', body })
export const createTenant = (token: string, body: { tenantCode: string | null; tenantName: string }) => request<{ tenantId: string; code: string; name: string; status: Status; createdAt?: string }>('/api/system/tenants', { method: 'POST', token, body })
export const setTenantActive = (token: string, tenantId: string, active: boolean) => request<void>(`/api/system/tenants/${id(tenantId)}/${active ? 'activate' : 'deactivate'}`, { method: 'PUT', token })
export const provisionOwner = (token: string, tenantId: string, email: string) => request(`/api/system/tenants/${id(tenantId)}/owner-provisionings`, { method: 'POST', token, body: { email } })
export const setMembershipActive = (token: string, membershipId: string, active: boolean) => request<void>(`/api/system/tenant-memberships/${id(membershipId)}/${active ? 'activate' : 'deactivate'}`, { method: 'PUT', token })
export const getPlantConditions = (token: string) => request<PlantCondition[]>('/api/catalog/plant-conditions', { token })
export const createPlantCondition = (token: string, body: PlantHealthMetadata & { code: string; name: string; scientificName: string | null; conditionType: PlantConditionType; description: string | null; plantHealthLabelKind?: PlantHealthLabelKind | null }) => request<PlantConditionDetail>('/api/system/plant-conditions', { method: 'POST', token, body })
export const versionPlantCondition = (token: string, conditionId: string, body: PlantHealthMetadata & { name: string; scientificName: string | null; description: string | null; expectedVersion: number }) => request<PlantConditionDetail>(`/api/system/plant-conditions/${id(conditionId)}/versions`, { method: 'POST', token, body })
export async function retirePlantCondition(token: string, conditionId: string, expectedVersion: number) {
  try {
    await request<void>(`/api/system/plant-conditions/${id(conditionId)}/retire`, { method: 'PUT', token, body: { expectedVersion } })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'PlantCondition.RequiredPlantHealthLabel') {
      throw new ApiError(error.status, 'Nhãn này đang được cấu hình là bắt buộc cho Plant Health.', error.code, error.traceId)
    }
    throw error
  }
}
export const getHarvestQualityGrades = (token: string) => request<HarvestQualityGrade[]>('/api/catalog/harvest-quality-grades', { token })
export const createHarvestQualityGrade = (token: string, body: { code: string; name: string; displayOrder: number }) => request<HarvestQualityGradeDetail>('/api/system/harvest-quality-grades', { method: 'POST', token, body })
export const versionHarvestQualityGrade = (token: string, gradeId: string, body: { name: string; displayOrder: number; expectedVersion: number }) => request<HarvestQualityGradeDetail>(`/api/system/harvest-quality-grades/${id(gradeId)}/versions`, { method: 'POST', token, body })
export const retireHarvestQualityGrade = (token: string, gradeId: string, expectedVersion: number) => request<void>(`/api/system/harvest-quality-grades/${id(gradeId)}/retire`, { method: 'PUT', token, body: { expectedVersion } })
export const getHealthLevels = (token: string) => request<HealthLevel[]>('/api/catalog/health-levels', { token })
export type FarmUpdate = { name: string; address: string | null; areaHectares: number | null; boundary: { type: 'Polygon'; coordinates: number[][][] } | null; centerPoint: { type: 'Point'; coordinates: [number, number] } | null; expectedVersion: number }
