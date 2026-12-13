export type FieldCheckinOutOfRangeMode = 'STRICT_REJECT' | 'FLAG_FOR_REVIEW'
export type CaptureFieldEvidenceStage = 'PRE_FLIGHT_CHECKIN' | 'POST_FLIGHT' | 'INCIDENT'
export type CaptureFieldEvidenceVerificationStatus = 'VERIFIED' | 'FLAGGED_OUT_OF_RANGE' | 'REJECTED'
export type DistanceReferenceSource = 'APPROVED_BOUNDARY' | 'FARM_POLYGON' | 'FARM_CENTER_AREA'

export type FieldCheckinPolicyItem = {
  id: string
  versionNumber: number
  predecessorVersionId: string | null
  requireForStartFlight: boolean
  challengeTtlSeconds: number
  challengeReuseMinRemainingSeconds: number
  enforceCapturedAfterChallenge: boolean
  maxCaptureAgeSeconds: number
  maxFutureSkewSeconds: number
  maxGpsAccuracyMeters: number
  farmBufferMeters: number
  outOfRangeMode: FieldCheckinOutOfRangeMode
  maxEvidencesPerStagePerAttempt: number
  maxFileSizeBytes: number
  effectiveFrom: string
  effectiveTo: string | null
  createdBy: string
  createdAt: string
  reasonCode: string
  evidenceReference: string | null
}

export type PublishFieldCheckinPolicyBody = {
  requireForStartFlight: boolean
  challengeTtlSeconds: number
  challengeReuseMinRemainingSeconds: number
  enforceCapturedAfterChallenge: boolean
  maxCaptureAgeSeconds: number
  maxFutureSkewSeconds: number
  maxGpsAccuracyMeters: number
  farmBufferMeters: number
  outOfRangeMode: FieldCheckinOutOfRangeMode
  maxEvidencesPerStagePerAttempt: number
  maxFileSizeBytes: number
  expectedLatestVersion: number | null
  reasonCode: string
  evidenceReference: string | null
}

export type CaptureFieldEvidenceView = {
  evidenceId: string
  policyVersionId: string
  surveyOrderId: string
  captureAttemptId: string
  stage: CaptureFieldEvidenceStage
  verificationStatus: CaptureFieldEvidenceVerificationStatus
  verificationNote: string | null
  latitude: number
  longitude: number
  horizontalAccuracyMeters: number
  distanceToFarmMeters: number
  allowedRadiusMeters: number
  distanceReferenceSource: DistanceReferenceSource
  isMockLocationDetected: boolean
  deviceCapturedAt: string
  serverReceivedAt: string
  clientPlatform: 'ANDROID' | 'IOS'
  deviceModel: string | null
  sha256: string
  contentType: 'image/jpeg' | 'image/png'
  fileSizeBytes: number
  note: string | null
  isReplay: boolean
}
