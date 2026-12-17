import type {
  CaptureFieldEvidenceStage,
  CaptureFieldEvidenceVerificationStatus,
  DistanceReferenceSource,
  FieldCheckinOutOfRangeMode,
  PublishFieldCheckinPolicyBody,
} from './fieldCheckinTypes'

export const outOfRangeModeLabels: Record<FieldCheckinOutOfRangeMode, string> = {
  STRICT_REJECT: 'Chặn cứng ngoài phạm vi',
  FLAG_FOR_REVIEW: 'Lưu kèm cảnh báo quản trị viên hậu kiểm',
}

export const outOfRangeModeColors: Record<FieldCheckinOutOfRangeMode, string> = {
  STRICT_REJECT: 'red',
  FLAG_FOR_REVIEW: 'gold',
}

export const fieldEvidenceStageLabels: Record<CaptureFieldEvidenceStage, string> = {
  PRE_FLIGHT_CHECKIN: 'Xác minh trước bay',
  POST_FLIGHT: 'Sau hạ cánh',
  INCIDENT: 'Bằng chứng sự cố',
}

export const fieldCheckinStatusLabels: Record<CaptureFieldEvidenceVerificationStatus, string> = {
  VERIFIED: 'Đã xác minh tại vườn',
  FLAGGED_OUT_OF_RANGE: 'Cảnh báo ngoài phạm vi',
  REJECTED: 'Bị từ chối',
}

export const fieldCheckinStatusColors: Record<CaptureFieldEvidenceVerificationStatus, string> = {
  VERIFIED: 'green',
  FLAGGED_OUT_OF_RANGE: 'gold',
  REJECTED: 'red',
}

export const distanceReferenceSourceLabels: Record<DistanceReferenceSource, string> = {
  APPROVED_BOUNDARY: 'Ranh giới đã duyệt',
  FARM_POLYGON: 'Đa giác nông trại',
  FARM_CENTER_AREA: 'Tâm & diện tích ước tính',
}

export const FIELD_CHECKIN_POLICY_DEFAULTS: Omit<PublishFieldCheckinPolicyBody, 'expectedLatestVersion'> = {
  requireForStartFlight: true,
  challengeTtlSeconds: 300,
  challengeReuseMinRemainingSeconds: 60,
  enforceCapturedAfterChallenge: true,
  maxCaptureAgeSeconds: 300,
  maxFutureSkewSeconds: 60,
  maxGpsAccuracyMeters: 150,
  farmBufferMeters: 300,
  outOfRangeMode: 'STRICT_REJECT',
  maxEvidencesPerStagePerAttempt: 3,
  maxFileSizeBytes: 5 * 1024 * 1024,
  reasonCode: 'INITIAL_FIELD_CHECKIN_POLICY',
  evidenceReference: null,
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

export function formatMeters(meters: number): string {
  if (!Number.isFinite(meters)) return '—'
  return `${meters.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m`
}

export function googleMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`
}

export function shortSha256(hash: string): string {
  if (!hash || hash.length <= 16) return hash
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`
}

export function validateFieldCheckinPolicyBody(body: PublishFieldCheckinPolicyBody): string | null {
  if (!Number.isInteger(body.challengeTtlSeconds) || body.challengeTtlSeconds < 60 || body.challengeTtlSeconds > 1800) {
    return 'Thời hạn phiên chụp phải từ 60 đến 1800 giây.'
  }
  if (!Number.isInteger(body.challengeReuseMinRemainingSeconds) || body.challengeReuseMinRemainingSeconds < 0 || body.challengeReuseMinRemainingSeconds > body.challengeTtlSeconds) {
    return 'Ngưỡng tái dùng phiên chụp phải từ 0 đến thời hạn phiên chụp.'
  }
  if (!Number.isInteger(body.maxCaptureAgeSeconds) || body.maxCaptureAgeSeconds < 30 || body.maxCaptureAgeSeconds > 1800) {
    return 'Tuổi ảnh tối đa phải từ 30 đến 1800 giây.'
  }
  if (!Number.isInteger(body.maxFutureSkewSeconds) || body.maxFutureSkewSeconds < 0 || body.maxFutureSkewSeconds > 300) {
    return 'Dung sai lệch đồng hồ phải từ 0 đến 300 giây.'
  }
  if (!Number.isFinite(body.maxGpsAccuracyMeters) || body.maxGpsAccuracyMeters < 5 || body.maxGpsAccuracyMeters > 1000) {
    return 'Sai số GPS tối đa phải từ 5 đến 1000 m.'
  }
  if (!Number.isFinite(body.farmBufferMeters) || body.farmBufferMeters < 10 || body.farmBufferMeters > 5000) {
    return 'Bán kính đệm nông trại phải từ 10 đến 5000 m.'
  }
  if (body.outOfRangeMode !== 'STRICT_REJECT' && body.outOfRangeMode !== 'FLAG_FOR_REVIEW') {
    return 'Chọn chế độ xử lý khi đứng ngoài phạm vi.'
  }
  if (!Number.isInteger(body.maxEvidencesPerStagePerAttempt) || body.maxEvidencesPerStagePerAttempt < 1 || body.maxEvidencesPerStagePerAttempt > 20) {
    return 'Số ảnh tối đa mỗi lần bay phải từ 1 đến 20.'
  }
  if (!Number.isInteger(body.maxFileSizeBytes) || body.maxFileSizeBytes < 524_288 || body.maxFileSizeBytes > 10_485_760) {
    return 'Dung lượng ảnh tối đa phải từ 0,5 MB (524.288 B) đến 10 MB (10.485.760 B).'
  }
  const reason = body.reasonCode.trim()
  if (!reason || reason.length > 100) {
    return 'Nhập mã lý do ban hành từ 1 đến 100 ký tự.'
  }
  if (body.evidenceReference && body.evidenceReference.trim().length > 500) {
    return 'Tham chiếu tối đa 500 ký tự.'
  }
  return null
}
