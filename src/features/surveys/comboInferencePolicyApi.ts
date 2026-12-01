import { ApiError, apiRequest } from '../../api/client'

// GET / POST /api/v3/system-admin/combo-inference-policy (V3SystemAdminComboInferencePolicyController).
// Đổi bất kỳ thông số nào thì phải dùng PolicyVersion mới (ComboInferencePolicy.VersionMustAdvance).
export type ComboInferencePolicy = {
  modelId: string; modelName: string; modelVersion: string; policyVersion: string; updatedAt: string
  confidence: number; clusterRadiusMeters: number; bufferMeters: number; minClusterTrees: number
  matchingToleranceMeters: number; boundaryReviewThresholdMeters: number; maxSnapDistanceMeters: number
}
export type ComboInferencePolicyValues = Omit<ComboInferencePolicy, 'modelId' | 'modelName' | 'modelVersion' | 'updatedAt'>

const path = '/api/v3/system-admin/combo-inference-policy'

// Mỗi thông số kèm giới hạn đúng như BE (UpdateComboInferencePolicyCommandValidator): mét > 0 và ≤ 1000, độ tin cậy 0–1, số trụ 1–1000.
export const comboPolicyFields: { key: Exclude<keyof ComboInferencePolicyValues, 'policyVersion'>; label: string; hint: string; min: number; max: number; step: number; integer?: boolean; exclusiveMin?: boolean }[] = [
  { key: 'confidence', label: 'Ngưỡng tin cậy nhận diện', hint: 'Từ 0 đến 1. Phát hiện có độ tin cậy thấp hơn bị bỏ qua.', min: 0, max: 1, step: 0.05 },
  { key: 'matchingToleranceMeters', label: 'Bán kính ghép vết bệnh vào trụ (m)', hint: 'Sai số tối đa khi AI ghép vị trí vết bệnh vào trụ.', min: 0, max: 1000, step: 0.1, exclusiveMin: true },
  { key: 'clusterRadiusMeters', label: 'Bán kính gom cụm vùng bệnh (m)', hint: 'Các trụ bệnh cùng loại cách nhau trong bán kính này được gom thành một vùng.', min: 0, max: 1000, step: 0.5, exclusiveMin: true },
  { key: 'bufferMeters', label: 'Khoảng nới quanh vùng bệnh (m)', hint: 'Nới viền vùng ra quanh mỗi trụ bệnh.', min: 0, max: 1000, step: 0.1, exclusiveMin: true },
  { key: 'minClusterTrees', label: 'Số trụ bệnh tối thiểu để lập vùng', hint: 'Ít hơn số này thì giữ là phát hiện lẻ, không vẽ vùng.', min: 1, max: 1000, step: 1, integer: true },
  { key: 'boundaryReviewThresholdMeters', label: 'Ngưỡng gần ranh giới cần rà soát (m)', hint: 'Điểm cách mép ranh vườn trong khoảng này được đưa vào danh sách cần kiểm tra.', min: 0, max: 1000, step: 0.05, exclusiveMin: true },
  { key: 'maxSnapDistanceMeters', label: 'Khoảng cách tối đa Manager gắn trụ thủ công (m)', hint: 'Manager chỉ được gắn (SNAP) phát hiện vào trụ trong bán kính này.', min: 0, max: 1000, step: 0.5, exclusiveMin: true },
]

export const comboPolicyValues = (policy: ComboInferencePolicy): ComboInferencePolicyValues => ({
  policyVersion: policy.policyVersion, confidence: policy.confidence, clusterRadiusMeters: policy.clusterRadiusMeters, bufferMeters: policy.bufferMeters,
  minClusterTrees: policy.minClusterTrees, matchingToleranceMeters: policy.matchingToleranceMeters,
  boundaryReviewThresholdMeters: policy.boundaryReviewThresholdMeters, maxSnapDistanceMeters: policy.maxSnapDistanceMeters,
})

// Gợi ý phiên bản kế tiếp: tăng số ở cuối ("combo-v2" → "combo-v3"); không có số thì thêm "-2".
export function nextComboPolicyVersion(version: string) {
  const trimmed = version.trim()
  const match = /^(.*?)(\d+)$/.exec(trimmed)
  return match ? `${match[1]}${Number(match[2]) + 1}` : `${trimmed || 'combo'}-2`
}

export const comboPolicyChanged = (current: ComboInferencePolicyValues, next: ComboInferencePolicyValues) =>
  comboPolicyFields.some(field => current[field.key] !== next[field.key])

export function comboPolicyBody(current: ComboInferencePolicyValues, next: ComboInferencePolicyValues): ComboInferencePolicyValues {
  const policyVersion = next.policyVersion.trim()
  if (!policyVersion || policyVersion.length > 128) throw new Error('Nhập phiên bản cấu hình từ 1 đến 128 ký tự.')
  for (const field of comboPolicyFields) {
    const value = next[field.key]
    if (typeof value !== 'number' || !Number.isFinite(value) || (field.integer && !Number.isInteger(value))
      || (field.exclusiveMin ? value <= field.min : value < field.min) || value > field.max) {
      throw new Error(`${field.label}: ${field.integer ? 'số nguyên ' : ''}${field.exclusiveMin ? `lớn hơn ${field.min}` : `từ ${field.min}`} và không quá ${field.max}.`)
    }
  }
  if (comboPolicyChanged(current, next) && policyVersion === current.policyVersion.trim()) {
    throw new Error('Đã đổi thông số nên phải dùng phiên bản cấu hình mới.')
  }
  return { ...next, policyVersion }
}

export const getComboInferencePolicy = (token: string, signal?: AbortSignal) => apiRequest<ComboInferencePolicy>(path, { token, signal })
export const saveComboInferencePolicy = (token: string, current: ComboInferencePolicyValues, next: ComboInferencePolicyValues) =>
  apiRequest<ComboInferencePolicy>(path, { method: 'POST', token, body: comboPolicyBody(current, next) })

export function comboPolicyError(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.code) return null
  return ({
    'ComboInferencePolicy.ActiveModelNotFound': 'Chưa có model nhận diện bệnh đang hoạt động.',
    'ComboInferencePolicy.MultipleActiveModels': 'Đang có nhiều model nhận diện bệnh cùng hoạt động. Chỉ để một model hoạt động rồi thử lại.',
    'ComboInferencePolicy.MissingOrInvalid': 'Model đang hoạt động chưa có cấu hình COMBO hợp lệ.',
    'ComboInferencePolicy.InvalidModelMetrics': 'Dữ liệu cấu hình của model không hợp lệ.',
    'ComboInferencePolicy.VersionMustAdvance': 'Phiên bản này đã dùng với thông số khác. Nhập phiên bản mới.',
    'ComboInferencePolicy.DiseaseJobInProgress': 'Đang có lượt nhận diện bệnh chạy. Chờ lượt đó xong rồi lưu cấu hình.',
    'ComboInferencePolicy.ConcurrencyConflict': 'Cấu hình vừa được người khác thay đổi. Tải lại rồi thử lại.',
  } as Record<string, string>)[error.code] ?? null
}
