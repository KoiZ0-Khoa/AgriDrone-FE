import type { MapPlant } from '../baseMaps/types'
import { distanceMeters } from './healthReviewWorkflow'
import { polygonWithin, zoneCoversPoint } from './zoneGeometry'
import type {
  ComboBlockerResolution, ComboBlockerResolutionValue, ComboFindingDecisionValue, ComboPendingBatch, ComboPendingFinding, ComboPendingZone, ComboReviewOutcome,
  ComboSnapTarget, ComboZoneDecisionValue, FreezeResultBody, FreezeResultReviewDecision, GeoJsonPolygonV3, RecordComboReviewBody, ResultReview,
} from './v3Types'

// G7 — duyệt kết quả V3. Quy tắc lấy từ BE
// (SurveyResultReviewTransaction.ValidateComboReviewDecisionsAsync, FreezeSurveyInternalResultCommandValidator).

export const findingDecisionLabels: Record<ComboFindingDecisionValue, string> = { Accept: 'Chấp nhận', Exclude: 'Loại' }
export const zoneDecisionLabels: Record<ComboZoneDecisionValue, string> = { Approve: 'Duyệt vùng', Adjust: 'Chỉnh vùng', Reject: 'Từ chối vùng' }
export const blockerResolutionLabels: Record<ComboBlockerResolutionValue, string> = {
  Resolved: 'Đã xử lý',
  AcceptedWithJustification: 'Chấp nhận có giải trình',
  Excluded: 'Loại khỏi kết quả',
  Corrected: 'Đã sửa',
  Unresolved: 'Chưa xử lý',
}
export const outcomeLabels: Record<ComboReviewOutcome, string> = { Approved: 'Duyệt kết quả', Rejected: 'Từ chối kết quả' }
export const comboFindingLabel = (code: string) => ({
  DISEASE_SOFT_ROT: 'Thối mềm', DISEASE_SUN_BURN: 'Cháy nắng', SUNBURN: 'Cháy nắng',
  DISEASE_BROWN_SPOT: 'Đốm nâu', BROWN_SPOT: 'Đốm nâu', ANTHRACNOSE: 'Thán thư', DISEASE_ANTHRACNOSE: 'Thán thư',
  SOFT_ROT: 'Thối mềm', WHITE_SPOT: 'Đốm trắng', DISEASE_WHITE_SPOT: 'Đốm trắng',
  HEALTHY_FRUIT_GREEN: 'Trái xanh khỏe', HEALTHY_FRUIT_RED: 'Trái đỏ khỏe', UNHEALTHY_FRUIT: 'Trái có dấu hiệu bất thường',
}[code.toUpperCase()] ?? code)
export const comboBlockerLabel = (code: string) => ({
  NEEDS_REVIEW: 'Gần ranh giới, cần kiểm tra', OUT_OF_BOUNDARY: 'Ngoài ranh giới', OUTSIDE_BOUNDARY: 'Ngoài ranh giới',
  REQUIRES_REVIEW: 'Phát hiện cần xem lại', CANDIDATEONLYUNRESOLVED: 'Chưa xác định được trụ', UNRESOLVEDIDENTITY: 'Chưa liên kết với trụ',
}[code.toUpperCase()] ?? code)
export const freezeDecisionLabels: Record<FreezeResultReviewDecision, string> = { Approved: 'Duyệt', ApprovedWithObservations: 'Duyệt, có ghi nhận nghi bệnh' }
const resolvedStatuses: readonly ComboBlockerResolutionValue[] = ['Resolved', 'AcceptedWithJustification', 'Excluded', 'Corrected']

export const isFrozen = (review: ResultReview) => !!review.currentApprovedResultRevisionId
export const isCombo = (review: ResultReview) => review.screensDisease || review.serviceCode.toUpperCase() === 'COMBO'

// "SourceType:SourceId:ReasonCode" → khóa BE dùng để đối chiếu. SourceId có thể chứa dấu ":" nên lấy phần đầu và phần cuối.
export type BlockerItem = { key: string; sourceType: string; sourceId: string; reasonCode: string }
export function parseBlockingReason(value: string): BlockerItem | null {
  const parts = value.split(':')
  if (parts.length < 3) return null
  const sourceType = parts[0], reasonCode = parts.at(-1)!, sourceId = parts.slice(1, -1).join(':')
  if (!sourceType || !sourceId || !reasonCode) return null
  return { key: value, sourceType, sourceId, reasonCode }
}
export const blockerItems = (batch: ComboPendingBatch) => batch.blockingReasons.map(parseBlockingReason).filter((item): item is BlockerItem => item !== null)
const isOutsideBoundaryCode = (code: string) => ['OUTSIDE_BOUNDARY', 'OUT_OF_BOUNDARY'].includes(code.toUpperCase())
// BE không cho Chấp nhận phát hiện ngoài ranh (ComboReview.OutOfBoundaryCannotAccept) nên phát hiện này luôn bị loại.
export function isComboFindingOutside(batch: ComboPendingBatch, findingId: string) {
  return batch.boundaryExceptions.some(item => item.sourceReferenceId === findingId && isOutsideBoundaryCode(item.boundaryClassification))
    || blockerItems(batch).some(item => item.sourceId === findingId && isOutsideBoundaryCode(item.reasonCode))
}
// Lý do không viết sẵn trong code: để trống thì lấy lý do của phát hiện, rồi tới "Lý do duyệt" chung người duyệt đã nhập.
export const comboFallbackReason = (draft: Pick<ComboReviewDraft, 'reviewReason'>, ...reasons: (string | null | undefined)[]) =>
  reasons.map(reason => reason?.trim() ?? '').find(Boolean) ?? draft.reviewReason.trim()
// Mục chặn có giá trị tự tính (theo phát hiện bị loại hoặc đã gắn trụ), không lấy từ lựa chọn riêng trong draft.blockers.
export function isDerivedComboBlocker(draft: ComboReviewDraft, blocker: BlockerItem) {
  const finding = draft.findings[blocker.sourceId]
  return finding?.decision === 'Exclude' || (blocker.sourceType === 'FINDING_IDENTITY' && finding?.decision === 'Accept' && !!finding.reviewedPlantProfileId)
}

export function comboReviewPlantLinks(batch: ComboPendingBatch, plants: MapPlant[], findings?: ComboReviewDraft['findings'], targets: ComboSnapTarget[] = []) {
  const boundaryIds = new Set(batch.boundaryExceptions.map(item => item.sourceReferenceId.toLowerCase()))
  const flaggedIds = new Set(blockerItems(batch)
    .filter(item => ['BOUNDARY_EXCEPTION', 'FINDING_SPATIAL'].includes(item.sourceType.toUpperCase()))
    .map(item => item.sourceId.toLowerCase()))
  const candidates = new Map<string, MapPlant | null>()
  for (const plant of plants) {
    const status = plant.lifecycleStatus.toUpperCase()
    const candidateRow = status === 'CANDIDATE' || status === 'HISTORICAL'
    if (status !== 'ACTIVE' && !candidateRow) continue

    // Older candidate rows used plantId for the candidate ID. Active rows always use a separate field.
    const candidateId = (plant.mappingCandidateId ?? (candidateRow ? plant.plantId : null))?.toLowerCase()
    if (candidateId) candidates.set(candidateId, candidates.has(candidateId) ? null : plant)
  }
  const plantByFinding = new Map<string, MapPlant>()
  const targetByProfile = new Map(targets.map(target => [target.plantProfileId, target]))
  const findingsByPlant = new Map<string, ComboPendingFinding[]>()
  const gpsFindings: ComboPendingFinding[] = []
  for (const finding of batch.findings) {
    const id = finding.findingId.toLowerCase()
    const targetProfileId = findings?.[finding.findingId]?.reviewedPlantProfileId
    const target = targetProfileId ? targetByProfile.get(targetProfileId) : undefined
    if (boundaryIds.has(id) && !target) continue // The same detection already has its own boundary marker.
    const plant = target
      ? candidates.get(target.sourceCandidateId.toLowerCase()) ?? candidates.get(target.mappingCandidateId.toLowerCase())
      : !flaggedIds.has(id) && finding.mappingCandidateId ? candidates.get(finding.mappingCandidateId.toLowerCase()) : undefined
    if (!plant || !Number.isFinite(plant.lat) || !Number.isFinite(plant.lon) || Math.abs(plant.lat) > 90 || Math.abs(plant.lon) > 180) {
      if (!boundaryIds.has(id)) gpsFindings.push(finding)
      continue
    }
    plantByFinding.set(finding.findingId, plant)
    const linked = findingsByPlant.get(plant.plantId) ?? []
    linked.push(finding)
    findingsByPlant.set(plant.plantId, linked)
  }
  return { plantByFinding, findingsByPlant, gpsFindings }
}

export type ComboPlantDiseaseGroup = {
  code: string
  label: string
  findings: ComboPendingFinding[]
  total: number
  accepted: number
  excluded: number
  editableIds: string[]
  maxConfidence: number
}

// Gom các phát hiện trên cùng một trụ theo từng loại bệnh để người duyệt thấy rõ trụ có những bệnh nào
// và chấp nhận/loại riêng từng loại bệnh mà không làm nhầm sang việc loại cả trụ.
export function comboPlantDiseaseGroups(
  plantFindings: ComboPendingFinding[],
  draftFindings: ComboReviewDraft['findings'],
  outsideIds: ReadonlySet<string> = new Set(),
): ComboPlantDiseaseGroup[] {
  const byCode = new Map<string, ComboPlantDiseaseGroup>()
  for (const item of plantFindings) {
    const code = normalizeComboClassCode(item.suspectedClassCode)
    const decision = draftFindings[item.findingId]?.decision ?? 'Accept'
    const locked = outsideIds.has(item.findingId.toLowerCase())
    const existing = byCode.get(code)
    if (existing) {
      existing.findings.push(item)
      existing.total += 1
      if (decision === 'Accept') existing.accepted += 1
      else existing.excluded += 1
      if (!locked) existing.editableIds.push(item.findingId)
      if (item.confidence > existing.maxConfidence) existing.maxConfidence = item.confidence
    } else {
      byCode.set(code, {
        code,
        label: comboFindingLabel(item.suspectedClassCode),
        findings: [item],
        total: 1,
        accepted: decision === 'Accept' ? 1 : 0,
        excluded: decision === 'Accept' ? 0 : 1,
        editableIds: locked ? [] : [item.findingId],
        maxConfidence: item.confidence,
      })
    }
  }
  return [...byCode.values()].sort((a, b) => Number(b.accepted > 0) - Number(a.accepted > 0) || b.maxConfidence - a.maxConfidence)
}

// Bằng chứng gửi kèm: ảnh của chính mục đang quyết định; mục chặn tìm theo SourceId (phát hiện / ngoại lệ ranh giới / vùng),
// không tìm được thì dùng toàn bộ ảnh của lô. BE chỉ nhận ảnh thuộc lô này.
export const allBatchEvidence = (batch: ComboPendingBatch) => [...new Set([
  ...batch.findings.flatMap(item => item.evidenceMediaIds), ...batch.boundaryExceptions.flatMap(item => item.evidenceMediaIds), ...batch.diseaseZones.flatMap(item => item.evidenceMediaIds),
])]
export function blockerEvidence(batch: ComboPendingBatch, blocker: BlockerItem) {
  const linked = batch.findings.find(item => item.findingId === blocker.sourceId)?.evidenceMediaIds
    ?? batch.boundaryExceptions.find(item => item.sourceReferenceId === blocker.sourceId)?.evidenceMediaIds
    ?? batch.diseaseZones.find(item => item.sourceProposalId === blocker.sourceId)?.evidenceMediaIds
  return linked?.length ? linked : allBatchEvidence(batch)
}

export type FindingDraft = { decision: ComboFindingDecisionValue; reason: string; reviewedPlantProfileId?: string | null; autoSnapped?: boolean }
export type ZoneDraft = {
  decision: ComboZoneDecisionValue; guidanceId: string | null; reason: string
  geometry?: GeoJsonPolygonV3 | null; findingIds?: string[] | null
}
export type BlockerDraft = { resolution: ComboBlockerResolutionValue; reason: string }
export type ComboReviewDraft = {
  findings: Record<string, FindingDraft>; zones: Record<string, ZoneDraft>; blockers: Record<string, BlockerDraft>
  outcome: ComboReviewOutcome; reviewReason: string; confirmNoDiseaseObserved: boolean; negativeEvidence: string
}

type FarmBoundary = Parameters<typeof polygonWithin>[1] | null
const isOutsideBoundary = (code: string) => ['OUTSIDE_BOUNDARY', 'OUT_OF_BOUNDARY'].includes(code.toUpperCase())
const isSpatialBlocker = (item: BlockerItem) => ['BOUNDARY_EXCEPTION', 'FINDING_SPATIAL'].includes(item.sourceType.toUpperCase())
const findingHasGpsInBoundary = (finding: ComboPendingFinding, farmBoundary?: FarmBoundary) =>
  Number.isFinite(finding.longitude) && Number.isFinite(finding.latitude) &&
  (!farmBoundary || zoneCoversPoint(farmBoundary, finding.longitude, finding.latitude))
export const outsideComboFindingLabel = 'Ngoài ranh giới — Bắt buộc loại khi duyệt'
const outsideComboFindingReason = 'Loại phát hiện vì GPS nằm ngoài ranh giới khảo sát.'

export function outsideComboFindingIds(batch: ComboPendingBatch, items = blockerItems(batch)) {
  return new Set([
    ...batch.boundaryExceptions.filter(item => isOutsideBoundary(item.boundaryClassification)).map(item => item.sourceReferenceId.toLowerCase()),
    ...items.filter(item => isSpatialBlocker(item) && isOutsideBoundary(item.reasonCode)).map(item => item.sourceId.toLowerCase()),
  ])
}

export function canSnapComboFinding(batch: ComboPendingBatch, finding: ComboPendingFinding, farmBoundary?: FarmBoundary) {
  const id = finding.findingId.toLowerCase()
  const items = blockerItems(batch)
  if (!finding.evidenceMediaIds.length || outsideComboFindingIds(batch, items).has(id) || !findingHasGpsInBoundary(finding, farmBoundary)) return false
  return batch.boundaryExceptions.some(item => item.sourceReferenceId.toLowerCase() === id && item.boundaryClassification.toUpperCase() === 'NEEDS_REVIEW') ||
    items.some(item => item.sourceId.toLowerCase() === id &&
      (item.sourceType.toUpperCase() === 'FINDING_IDENTITY' || (isSpatialBlocker(item) && item.reasonCode.toUpperCase() === 'NEEDS_REVIEW')))
}

// Rebuild the locked decisions from the server's blocker keys when drafting and before sending.
export function enforceOutsideComboExclusions(batch: ComboPendingBatch, draft: ComboReviewDraft): ComboReviewDraft {
  const items = blockerItems(batch)
  const outsideIds = outsideComboFindingIds(batch, items)
  const required = batch.findings.filter(finding => outsideIds.has(finding.findingId.toLowerCase()))
  if (!required.length) return draft

  const findings = { ...draft.findings }, blockers = { ...draft.blockers }
  const reasons = new Map<string, string>()
  for (const finding of required) {
    const previous = findings[finding.findingId]
    const reason = previous?.decision === 'Exclude' ? previous.reason : outsideComboFindingReason
    findings[finding.findingId] = { decision: 'Exclude', reason }
    reasons.set(finding.findingId.toLowerCase(), reason)
  }
  for (const item of items) {
    const reason = reasons.get(item.sourceId.toLowerCase())
    if (reason !== undefined) blockers[item.key] = { resolution: 'Excluded', reason }
  }
  return { ...draft, findings, blockers }
}

// Match the standard COMBO GPS tolerance. Old analyzed batches may have no pole identity yet.
const comboAutoSnapToleranceM = 2.5
// Giới hạn gắn trụ (SNAP) thủ công do Admin cấu hình, BE trả trong result-review; thiếu thì dùng mặc định 5 m của BE.
export const comboDefaultMaxSnapDistanceM = 5
export const comboMaxSnapDistanceM = (review: Pick<ResultReview, 'maxSnapDistanceMeters'>) =>
  typeof review.maxSnapDistanceMeters === 'number' && Number.isFinite(review.maxSnapDistanceMeters) && review.maxSnapDistanceMeters > 0
    ? review.maxSnapDistanceMeters : comboDefaultMaxSnapDistanceM
export const comboSnapDistanceM = (finding: Pick<ComboPendingFinding, 'latitude' | 'longitude'>, target: Pick<ComboSnapTarget, 'latitude' | 'longitude'>) =>
  distanceMeters(finding.latitude, finding.longitude, target.latitude, target.longitude)

function autoSnapFinding(batch: ComboPendingBatch, finding: ComboPendingFinding, targets: ComboSnapTarget[], maxSnapM: number): Partial<FindingDraft> {
  if (!targets.length || !canSnapComboFinding(batch, finding)) return {}
  const profileId = finding.plantProfileId?.toLowerCase()
  const candidateId = finding.mappingCandidateId?.toLowerCase()
  let nearest: ComboSnapTarget | undefined
  let distance = Infinity, secondDistance = Infinity
  for (const target of targets) {
    if (profileId && target.plantProfileId.toLowerCase() !== profileId) continue
    if (candidateId && target.mappingCandidateId.toLowerCase() !== candidateId && target.sourceCandidateId.toLowerCase() !== candidateId) continue
    const meters = distanceMeters(finding.latitude, finding.longitude, target.latitude, target.longitude)
    if (meters < distance) {
      secondDistance = distance
      distance = meters
      nearest = target
    } else if (meters < secondDistance) secondDistance = meters
  }
  if (!nearest || distance > Math.min(comboAutoSnapToleranceM, maxSnapM) || distance.toFixed(2) === secondDistance.toFixed(2)) return {}
  const target = nearest
  if (batch.diseaseZones.some(zone => zone.memberships.some(member => member.findingId === finding.findingId) &&
    !zoneCoversPoint(zone.geometry, target.longitude, target.latitude))) return {}
  return {
    reviewedPlantProfileId: target.plantProfileId,
    reason: `Tự đối chiếu GPS với trụ đã xác minh, cách ${distance.toFixed(2)} m.`,
    autoSnapped: true,
  }
}

export function comboFindingPosition(finding: ComboPendingFinding, draft: ComboReviewDraft, targets: ComboSnapTarget[] = []) {
  const target = targets.find(item => item.plantProfileId === draft.findings[finding.findingId]?.reviewedPlantProfileId)
  return target ?? finding
}

// Quy tắc thành viên vùng giống BE (SurveyResultReviewTransaction.ValidateComboZoneMembers): phát hiện đã Chấp nhận,
// cùng loại bệnh với vùng, mỗi trụ chỉ một phát hiện, và viền phủ vị trí GPS gốc (BE không dùng vị trí trụ SNAP).
export type ComboZoneMemberIssue = 'NotAccepted' | 'ClassMismatch' | 'DuplicatePole' | 'Outside'
// Giống BE ComboAnalysisV1Values.NormalizeSuspectedClassCode: vùng có thể mang DISEASE_BROWN_SPOT còn phát hiện mang BROWN_SPOT.
export function normalizeComboClassCode(label: string | null | undefined) {
  const normalized = (label ?? '').trim().replaceAll(' ', '_').toUpperCase()
  if (['SUNBURN', 'SUN_BURN', 'DISEASE_SUN_BURN'].includes(normalized)) return 'SUNBURN'
  if (['BROWN_SPOT', 'DISEASE_BROWN_SPOT'].includes(normalized)) return 'BROWN_SPOT'
  if (['ANTHRACNOSE', 'DISEASE_ANTHRACNOSE'].includes(normalized)) return 'ANTHRACNOSE'
  return normalized.startsWith('DISEASE_') ? normalized.slice('DISEASE_'.length) : normalized
}
const sameCode = (a: string, b: string) => normalizeComboClassCode(a) === normalizeComboClassCode(b)
const poleKeys = (finding: ComboPendingFinding) => [
  finding.plantProfileId ? `profile:${finding.plantProfileId.toLowerCase()}` : null,
  finding.mappingCandidateId ? `candidate:${finding.mappingCandidateId.toLowerCase()}` : null,
].filter((key): key is string => !!key)
export function comboZoneMemberIssue(zone: Pick<ComboPendingZone, 'suspectedClassCode'>, finding: ComboPendingFinding, otherMembers: ComboPendingFinding[],
  draft: ComboReviewDraft, geometry: Parameters<typeof zoneCoversPoint>[0] | null | undefined): ComboZoneMemberIssue | null {
  if (draft.findings[finding.findingId]?.decision !== 'Accept') return 'NotAccepted'
  if (!sameCode(finding.suspectedClassCode, zone.suspectedClassCode)) return 'ClassMismatch'
  const taken = new Set(otherMembers.filter(item => item.findingId !== finding.findingId).flatMap(poleKeys))
  if (poleKeys(finding).some(key => taken.has(key))) return 'DuplicatePole'
  if (!geometry || !zoneCoversPoint(geometry, finding.longitude, finding.latitude)) return 'Outside'
  return null
}
export const comboZoneMemberIssueLabels: Record<ComboZoneMemberIssue, string> = {
  NotAccepted: 'phát hiện chưa được chấp nhận', ClassMismatch: 'khác loại bệnh với vùng', DuplicatePole: 'trùng trụ với thành viên khác', Outside: 'nằm ngoài viền',
}

// Mục chặn của một phát hiện đi theo quyết định phát hiện: phát hiện bị loại thì mọi mục chặn của nó là "Loại khỏi kết quả"
// (BE chặn Excluded khi phát hiện vẫn Chấp nhận); đã gắn trụ (SNAP) thì mục chặn trụ là "Đã sửa".
// Giải trình để trống thì lấy lý do của phát hiện, rồi tới lý do duyệt chung (comboFallbackReason).
export function comboBlockerDecision(draft: ComboReviewDraft, blocker: BlockerItem): BlockerDraft | undefined {
  const finding = draft.findings[blocker.sourceId]
  if (finding?.decision === 'Exclude') return { resolution: 'Excluded', reason: comboFallbackReason(draft, finding.reason) }
  if (blocker.sourceType === 'FINDING_IDENTITY' && finding?.decision === 'Accept' && finding.reviewedPlantProfileId) return { resolution: 'Corrected', reason: finding.reason }
  const stored = draft.blockers[blocker.key]
  if (!stored || stored.resolution === 'Unresolved') return stored
  return { resolution: stored.resolution, reason: comboFallbackReason(draft, stored.reason, finding?.reason) }
}

// Một ô xử lý cho mỗi phát hiện thay cho từng mục chặn trùng nhau (BOUNDARY_EXCEPTION + FINDING_UNCERTAINTY cùng findingId).
// "Loại khỏi kết quả" chuyển phát hiện sang Loại; các lựa chọn khác giữ Chấp nhận. Payload vẫn gửi đủ từng mục chặn 1-1.
export const comboFindingHandlingOptions: ComboBlockerResolutionValue[] = ['AcceptedWithJustification', 'Resolved', 'Unresolved', 'Excluded']
export type ComboFindingHandling = {
  resolution: ComboBlockerResolutionValue; reason: string; locked: boolean; snapped: boolean; editable: BlockerItem[]
}
export function comboFindingHandling(batch: ComboPendingBatch, draft: ComboReviewDraft, findingId: string, items: BlockerItem[]): ComboFindingHandling {
  const finding = draft.findings[findingId]
  const locked = isComboFindingOutside(batch, findingId)
  if (!finding || finding.decision === 'Exclude') return { resolution: 'Excluded', reason: finding?.reason ?? '', locked, snapped: false, editable: [] }
  const editable = items.filter(item => !isDerivedComboBlocker(draft, item))
  const snapped = items.some(item => item.sourceType === 'FINDING_IDENTITY' && comboBlockerDecision(draft, item)?.resolution === 'Corrected')
  const first = editable[0] ? draft.blockers[editable[0].key] : undefined
  const resolution = editable.some(item => draft.blockers[item.key]?.resolution === 'Unresolved') ? 'Unresolved' : first?.resolution ?? 'Resolved'
  return { resolution, reason: first?.reason ?? '', locked, snapped, editable }
}
export function setComboFindingHandling(batch: ComboPendingBatch, draft: ComboReviewDraft, findingId: string, items: BlockerItem[],
  change: { resolution?: ComboBlockerResolutionValue; reason?: string }): ComboReviewDraft {
  const finding = draft.findings[findingId]
  if (!finding) return draft
  const current = comboFindingHandling(batch, draft, findingId, items)
  const resolution = current.locked ? 'Excluded' : change.resolution ?? current.resolution
  if (resolution === 'Excluded') {
    const reason = change.reason ?? (finding.decision === 'Exclude' ? finding.reason : '')
    return { ...draft, findings: { ...draft.findings, [findingId]: { ...finding, decision: 'Exclude', reviewedPlantProfileId: null, autoSnapped: false, reason } } }
  }
  // Từ Loại quay lại Chấp nhận: mở lại các mục chặn của phát hiện để điền theo lựa chọn mới.
  const accepted = finding.decision === 'Exclude' ? { ...draft, findings: { ...draft.findings, [findingId]: { ...finding, decision: 'Accept' as const, reason: '' } } } : draft
  const editable = items.filter(item => !isDerivedComboBlocker(accepted, item))
  const reason = change.reason ?? (current.resolution === 'Excluded' ? '' : current.reason)
  const blockers = { ...accepted.blockers }
  for (const item of editable) blockers[item.key] = { resolution, reason }
  return { ...accepted, blockers }
}

export type ComboBlockerGroup = { key: string; finding?: ComboPendingFinding; items: BlockerItem[] }

export function comboBlockerGroups(batch: ComboPendingBatch, blockers: BlockerItem[]): ComboBlockerGroup[] {
  const findings = new Map(batch.findings.map(finding => [finding.findingId, finding]))
  const groups = new Map<string, ComboBlockerGroup>()
  for (const item of blockers) {
    const finding = findings.get(item.sourceId)
    const key = finding ? `finding:${finding.findingId}` : item.key
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { key, finding, items: [item] })
  }
  return [...groups.values()]
}

export function canExcludeComboGroup(draft: ComboReviewDraft, group: ComboBlockerGroup): group is ComboBlockerGroup & { finding: ComboPendingFinding } {
  return !!group.finding?.evidenceMediaIds.length && draft.findings[group.finding.findingId]?.decision === 'Accept'
}

export function canAcceptNearBoundaryGroup(draft: ComboReviewDraft, group: ComboBlockerGroup) {
  return canExcludeComboGroup(draft, group) && !!group.finding.mappingCandidateId && draft.findings[group.finding.findingId]?.decision === 'Accept'
    && group.items.some(item => ['BOUNDARY_EXCEPTION', 'FINDING_SPATIAL'].includes(item.sourceType) && item.reasonCode === 'NEEDS_REVIEW')
    && group.items.every(item => ['NEEDS_REVIEW', 'REQUIRES_REVIEW'].includes(item.reasonCode))
}

export function acceptNearBoundaryGroups(draft: ComboReviewDraft, groups: ComboBlockerGroup[], reason: string): ComboReviewDraft {
  const note = reason.trim()
  const eligible = groups.filter(group => canAcceptNearBoundaryGroup(draft, group))
  if (!note || note.length > 500 || eligible.length === 0) return draft
  const blockers = { ...draft.blockers }
  for (const group of eligible) for (const item of group.items) blockers[item.key] = { resolution: 'AcceptedWithJustification', reason: note }
  return { ...draft, blockers }
}

export function excludeComboGroups(draft: ComboReviewDraft, groups: ComboBlockerGroup[], reason: string): ComboReviewDraft {
  const note = reason.trim()
  const eligible = groups.filter(group => canExcludeComboGroup(draft, group))
  if (!note || note.length > 500 || eligible.length === 0) return draft
  const findings = { ...draft.findings }, blockers = { ...draft.blockers }
  for (const { finding, items } of eligible) {
    findings[finding.findingId] = { decision: 'Exclude', reason: note }
    for (const item of items) blockers[item.key] = { resolution: 'Excluded', reason: note }
  }
  return { ...draft, findings, blockers }
}

// Bản nháp mặc định: loại phát hiện ngoài ranh và lấy lại quyết định còn hợp lệ của lần duyệt trước; duyệt mọi vùng
// (chọn sẵn hướng dẫn nếu chỉ có một), mục chặn để "Chưa xử lý".
export function initialComboReviewDraft(review: ResultReview): ComboReviewDraft {
  const batch = review.comboPendingBatch!
  const previous = review.currentComboReview
  const findings: Record<string, FindingDraft> = {}, zones: Record<string, ZoneDraft> = {}, blockers: Record<string, BlockerDraft> = {}
  const items = blockerItems(batch)
  const nearBoundaryIds = new Set([
    ...batch.boundaryExceptions.filter(item => item.boundaryClassification === 'NEEDS_REVIEW').map(item => item.sourceReferenceId),
    ...items.filter(item => item.sourceType === 'FINDING_SPATIAL' && item.reasonCode === 'NEEDS_REVIEW').map(item => item.sourceId),
  ])
  const targets = !isFrozen(review) && review.orderStatus.toUpperCase() === 'PROCESSING' && review.captureAttemptStatus.toUpperCase() === 'PROCESSING'
    ? review.comboSnapTargets ?? [] : []
  for (const finding of batch.findings) {
    const old = previous?.findingDecisions.find(item => item.findingId === finding.findingId)
    findings[finding.findingId] = { decision: old?.decision === 'Exclude' ? 'Exclude' : 'Accept', reason: old?.reason ?? '' }
    if (isComboFindingOutside(batch, finding.findingId)) continue
    if (old?.reviewedPlantProfileId) findings[finding.findingId].reviewedPlantProfileId = old.reviewedPlantProfileId
    if (!old && (!finding.plantProfileId || !finding.mappingCandidateId || nearBoundaryIds.has(finding.findingId))) {
      Object.assign(findings[finding.findingId], autoSnapFinding(batch, finding, targets, comboMaxSnapDistanceM(review)))
    }
  }
  for (const zone of batch.diseaseZones) {
    const old = previous?.zoneDecisions.find(item => item.sourceProposalId === zone.sourceProposalId)
    zones[zone.sourceProposalId] = {
      decision: old?.decision === 'Reject' || old?.decision === 'Adjust' ? old.decision : 'Approve',
      geometry: old?.reviewedGeometry ?? null,
      findingIds: old?.reviewedFindingIds ?? null,
      guidanceId: old?.selectedGuidanceId ?? (zone.guidanceCandidates.length === 1 ? zone.guidanceCandidates[0].guidanceId : null),
      reason: old?.reason ?? '',
    }
  }
  for (const blocker of items) {
    const old = previous?.blockerResolutions.find(item => item.sourceType === blocker.sourceType && item.sourceId === blocker.sourceId && item.reasonCode === blocker.reasonCode)
    const snappedIdentity = blocker.sourceType === 'FINDING_IDENTITY' && findings[blocker.sourceId]?.reviewedPlantProfileId
    const ofFinding = batch.findings.some(finding => finding.findingId === blocker.sourceId)
    // Mục chặn của phát hiện được điền sẵn "Chấp nhận có giải trình"; mục chặn không gắn với phát hiện nào vẫn để người duyệt chọn.
    blockers[blocker.key] = snappedIdentity ? { resolution: 'Unresolved', reason: '' }
      : old && old.resolution !== 'Excluded' ? { resolution: old.resolution, reason: old.reason ?? '' }
      : ofFinding ? { resolution: 'AcceptedWithJustification', reason: '' }
      : { resolution: old?.resolution ?? 'Unresolved', reason: old?.reason ?? '' }
  }
  return enforceOutsideComboExclusions(batch, {
    findings, zones, blockers, outcome: 'Approved', reviewReason: '',
    confirmNoDiseaseObserved: previous?.confirmNoDiseaseObserved ?? false, negativeEvidence: previous?.negativeResultConfirmationEvidence ?? '',
  })
}

const tooLong = (value: string) => value.trim().length > 500

// Viền BE sẽ kiểm tra cho một vùng: Duyệt dùng viền đề xuất, Chỉnh dùng viền đã vẽ (nếu có), Từ chối không kiểm tra viền.
// Bản đồ, phần kiểm tra trước khi gửi và payload dùng chung hàm này để luôn khớp nhau.
export function comboZoneShape(zone: Pick<ComboPendingZone, 'geometry'>, item: Pick<ZoneDraft, 'decision' | 'geometry'> | undefined): GeoJsonPolygonV3 {
  return (item?.decision === 'Adjust' ? item.geometry : null) ?? zone.geometry
}

export function comboZoneDecisionOptions(zone: ComboPendingZone, draft: ComboReviewDraft, farmBoundary?: FarmBoundary) {
  const canApprove = zone.memberships.every(member => draft.findings[member.findingId]?.decision === 'Accept')
    && (!farmBoundary || polygonWithin(zone.geometry, farmBoundary))
  return Object.entries(zoneDecisionLabels).filter(([value]) => value !== 'Approve' || canApprove)
    .map(([value, label]) => ({ value, label }))
}
// Tên vùng theo thứ tự trong batch, giống danh sách chọn vùng trên bản đồ, để phân biệt các vùng cùng mã bệnh.
export const comboZoneName = (batch: Pick<ComboPendingBatch, 'diseaseZones'>, zone: Pick<ComboPendingZone, 'sourceProposalId' | 'suspectedClassCode'>) =>
  `${batch.diseaseZones.findIndex(item => item.sourceProposalId === zone.sourceProposalId) + 1}. ${comboFindingLabel(zone.suspectedClassCode)}`

export type ComboReviewProblem = { key: string; message: string; severity: 'blocking'; sourceProposalId?: string }

// Các mục cần xem trước khi gửi, theo đúng thứ tự BE kiểm tra. Mỗi mục có key ổn định theo ID nguồn và loại lỗi.
// farmBoundary: ranh vườn của đúng FarmBoundaryVersionId của lô; không có thì bỏ qua kiểm tra tràn ranh (BE vẫn kiểm tra).
export function comboReviewProblems(review: ResultReview, draft: ComboReviewDraft, farmBoundary?: FarmBoundary): ComboReviewProblem[] {
  const batch = review.comboPendingBatch
  if (!batch) return [{ key: 'review:no-batch', message: 'Chưa có kết quả phân tích COMBO để duyệt.', severity: 'blocking' }]
  const problems: ComboReviewProblem[] = []
  const block = (key: string, message: string, sourceProposalId?: string) =>
    problems.push({ key, message, severity: 'blocking', ...(sourceProposalId ? { sourceProposalId } : {}) })
  const outsideIds = outsideComboFindingIds(batch)
  for (const finding of batch.findings) {
    const item = draft.findings[finding.findingId]
    const key = (kind: string) => `finding:${finding.findingId}:${kind}`
    if (!item) block(key('missing'), `Chưa quyết định phát hiện ${finding.suspectedClassCode}.`)
    else if (item.decision === 'Accept' && isComboFindingOutside(batch, finding.findingId)) block(key('outside-accept'), `Phát hiện ${comboFindingLabel(finding.suspectedClassCode)} nằm ngoài ranh vườn nên phải loại khỏi kết quả.`)
    else if (outsideIds.has(finding.findingId.toLowerCase()) && !finding.evidenceMediaIds.length) block(key('outside-evidence'), 'Phát hiện ngoài ranh thiếu ảnh minh chứng của chính phát hiện. Tải lại kết quả để kiểm tra.')
    // Lý do duyệt chung còn trống thì chỉ báo một lần ở review:reason, không báo lặp cho từng phát hiện.
    else if (item.decision === 'Exclude' && draft.reviewReason.trim() && !comboFallbackReason(draft, item.reason)) block(key('exclude-reason'), `Nhập lý do loại phát hiện ${finding.suspectedClassCode} hoặc lý do duyệt chung.`)
    else if (tooLong(item.reason)) block(key('reason-too-long'), 'Lý do của mỗi phát hiện tối đa 500 ký tự.')
    else if (item.reviewedPlantProfileId) {
      const savedSnap = review.currentComboReview?.findingDecisions.some(old => old.findingId === finding.findingId &&
        old.decision === 'Accept' && old.reviewedPlantProfileId === item.reviewedPlantProfileId)
      const canKeepSavedSnap = savedSnap && finding.evidenceMediaIds.length > 0 &&
        !outsideIds.has(finding.findingId.toLowerCase()) && findingHasGpsInBoundary(finding, farmBoundary)
      if (item.decision !== 'Accept' || (!canKeepSavedSnap && !canSnapComboFinding(batch, finding, farmBoundary)) ||
        !review.comboSnapTargets?.some(target => target.plantProfileId === item.reviewedPlantProfileId)) {
        block(key('snap-target'), 'Trụ được gắn phải thuộc bản đồ đã xác minh của đơn và phát hiện cần có ảnh, GPS trong ranh giới.')
      } else if (comboSnapDistanceM(finding, review.comboSnapTargets.find(target => target.plantProfileId === item.reviewedPlantProfileId)!) > comboMaxSnapDistanceM(review)) {
        const distance = comboSnapDistanceM(finding, review.comboSnapTargets.find(target => target.plantProfileId === item.reviewedPlantProfileId)!)
        block(key('snap-distance'), `Trụ được gắn cách điểm phát hiện ${distance.toFixed(2)} m, vượt giới hạn ${comboMaxSnapDistanceM(review)} m.`)
      } else if (!item.reason.trim()) block(key('snap-reason'), `Nhập lý do gắn lại trụ cho phát hiện ${finding.suspectedClassCode}.`)
    }
  }
  for (const zone of batch.diseaseZones) {
    const id = zone.sourceProposalId
    const name = comboZoneName(batch, zone)
    const key = (kind: string) => `zone:${id}:${kind}`
    const item = draft.zones[id]
    if (!item) { block(key('missing'), `Chưa quyết định vùng ${name}.`, id); continue }
    if (item.decision === 'Reject' && !item.reason.trim()) block(key('reject-reason'), `Nhập lý do từ chối vùng ${name}.`, id)
    if (item.decision === 'Adjust') {
      if (!item.reason.trim()) block(key('adjust-reason'), `Nhập lý do chỉnh vùng ${name}.`, id)
      if (!item.geometry && !item.findingIds && !item.guidanceId) block(key('adjust-changes'), `Chọn viền, thành viên hoặc hướng dẫn khi chỉnh vùng ${name}.`, id)
    }
    if (item.decision !== 'Reject') {
      if (zone.guidanceCandidates.length > 0 && !zone.guidanceCandidates.some(candidate => candidate.guidanceId === item.guidanceId)) block(key('guidance'), `Chọn hướng dẫn xử lý cho vùng ${name}.`, id)
      const geometry = comboZoneShape(zone, item)
      if (farmBoundary && !polygonWithin(geometry, farmBoundary)) block(
        key('outside-boundary'), `Viền vùng ${name} vượt ranh vườn. Chỉnh viền vào trong ranh hoặc từ chối vùng.`, id)
      const members = (item.decision === 'Adjust' ? item.findingIds : null) ?? zone.memberships.map(member => member.findingId)
      if (members.length === 0 || new Set(members).size !== members.length) block(key('members'), `Chọn ít nhất một phát hiện riêng biệt cho vùng ${name}.`, id)
      else {
        const memberFindings = members.map(findingId => batch.findings.find(entry => entry.findingId === findingId))
        const issues = memberFindings.map((finding, index) => finding
          ? comboZoneMemberIssue(zone, finding, memberFindings.slice(0, index).filter((entry): entry is ComboPendingFinding => !!entry), draft, geometry) : 'NotAccepted')
        if (issues.includes('NotAccepted')) block(key('member-not-accepted'), `Vùng ${name} có phát hiện đã bị loại. Chỉnh thành viên vùng hoặc xem lại quyết định của phát hiện.`, id)
        else if (issues.includes('ClassMismatch')) block(key('member-class'), `Vùng ${name} có phát hiện khác loại bệnh. Bỏ phát hiện đó khỏi vùng.`, id)
        else if (issues.includes('DuplicatePole')) block(key('member-duplicate-pole'), `Vùng ${name} có hai phát hiện trên cùng một trụ. Chỉ giữ một phát hiện cho mỗi trụ.`, id)
        // Vùng giữ nguyên viền và thành viên do BE đề xuất thì đã phủ GPS gốc của mọi thành viên.
        else if (item.decision === 'Adjust' && issues.includes('Outside')) block(key('member-outside'), `Vùng ${name} có thành viên nằm ngoài viền. Chỉnh viền hoặc bỏ thành viên đó.`, id)
      }
    }
    if (tooLong(item.reason)) block(key('reason-too-long'), `Lý do của vùng ${name} tối đa 500 ký tự.`, id)
  }
  const blockers = blockerItems(batch)
  for (const blocker of blockers) {
    const item = comboBlockerDecision(draft, blocker)
    const key = (kind: string) => `blocker:${blocker.key}:${kind}`
    if (!item) { block(key('missing'), `Chưa xử lý mục chặn ${blocker.reasonCode}.`); continue }
    if (resolvedStatuses.includes(item.resolution) && !item.reason.trim() && draft.reviewReason.trim()) block(key('reason'), `Nhập giải trình cho mục chặn ${blocker.reasonCode}.`)
    if (item.resolution === 'Excluded' && draft.findings[blocker.sourceId] && draft.findings[blocker.sourceId].decision !== 'Exclude') block(key('excluded-finding'), `Mục chặn ${blocker.reasonCode} được loại nên phát hiện liên quan cũng phải bị loại.`)
    if (tooLong(item.reason)) block(key('reason-too-long'), 'Giải trình mỗi mục chặn tối đa 500 ký tự.')
  }
  if (draft.outcome === 'Approved') {
    if (blockers.some(blocker => (comboBlockerDecision(draft, blocker)?.resolution ?? 'Unresolved') === 'Unresolved')) block('review:unresolved-blockers', 'Còn mục chặn chưa xử lý nên chưa duyệt được kết quả.')
    const accepted = batch.findings.filter(finding => draft.findings[finding.findingId]?.decision === 'Accept').length
    if (accepted === 0 && !draft.confirmNoDiseaseObserved) block('review:confirm-negative', 'Không còn phát hiện nào được chấp nhận: xác nhận "Không ghi nhận nghi bệnh" trước khi duyệt.')
    if (accepted === 0 && batch.findings.length > 0 && !draft.negativeEvidence.trim()) block('review:negative-evidence', 'Nhập bằng chứng cho kết luận không ghi nhận nghi bệnh.')
  }
  if (tooLong(draft.negativeEvidence)) block('review:negative-evidence-too-long', 'Bằng chứng kết luận âm tính tối đa 500 ký tự.')
  if (!draft.reviewReason.trim() || tooLong(draft.reviewReason)) block('review:reason', 'Nhập lý do duyệt từ 1 đến 500 ký tự.')
  return problems
}

export function comboReviewBody(review: ResultReview, requestedDraft: ComboReviewDraft, farmBoundary?: FarmBoundary): Omit<RecordComboReviewBody, 'operationId'> {
  const batch = review.comboPendingBatch
  if (!batch) throw new Error('Chưa có kết quả phân tích COMBO để duyệt.')
  const draft = enforceOutsideComboExclusions(batch, requestedDraft)
  const problems = comboReviewProblems(review, draft, farmBoundary)
  if (problems.length) throw new Error(problems[0].message)
  const outsideIds = outsideComboFindingIds(batch)
  const outsideFindings = new Map(batch.findings.filter(finding => outsideIds.has(finding.findingId.toLowerCase()))
    .map(finding => [finding.findingId.toLowerCase(), finding]))
  const text = (value: string) => value.trim() || null
  const blockerResolutions: ComboBlockerResolution[] = blockerItems(batch).map(blocker => {
    const item = comboBlockerDecision(draft, blocker)!
    const resolved = resolvedStatuses.includes(item.resolution)
    const evidence = outsideFindings.get(blocker.sourceId.toLowerCase())?.evidenceMediaIds ?? blockerEvidence(batch, blocker)
    return { sourceType: blocker.sourceType, sourceId: blocker.sourceId, reasonCode: blocker.reasonCode, resolution: item.resolution, reason: text(item.reason), evidenceMediaIds: resolved ? evidence : [] }
  })
  const noFindingsAccepted = batch.findings.every(finding => draft.findings[finding.findingId].decision !== 'Accept')
  return {
    expectedOrderVersion: review.orderVersion,
    expectedBatchId: batch.batchId,
    expectedSourceRevision: batch.sourceRevision,
    expectedBatchFingerprint: batch.canonicalFingerprint,
    expectedPreviousReviewId: review.currentComboReview?.reviewRevisionId ?? null,
    outcome: draft.outcome,
    reviewReason: draft.reviewReason.trim(),
    findingDecisions: batch.findings.map(finding => {
      const item = draft.findings[finding.findingId]
      return { findingId: finding.findingId, decision: item.decision, reason: text(item.decision === 'Exclude' ? comboFallbackReason(draft, item.reason) : item.reason),
        evidenceMediaIds: item.reviewedPlantProfileId ? finding.evidenceMediaIds
          : item.decision === 'Exclude' ? (outsideFindings.has(finding.findingId.toLowerCase()) || finding.evidenceMediaIds.length ? finding.evidenceMediaIds : allBatchEvidence(batch)) : [],
        ...(item.reviewedPlantProfileId ? { reviewedPlantProfileId: item.reviewedPlantProfileId } : {}),
      }
    }),
    zoneDecisions: batch.diseaseZones.map(zone => {
      const item = draft.zones[zone.sourceProposalId]
      const guidance = item.decision !== 'Reject' ? zone.guidanceCandidates.find(candidate => candidate.guidanceId === item.guidanceId) ?? null : null
      return {
        sourceProposalId: zone.sourceProposalId, decision: item.decision,
        reviewedGeometry: item.decision === 'Adjust' ? item.geometry ?? null : null,
        reviewedFindingIds: item.decision === 'Adjust' ? item.findingIds ?? null : null,
        selectedGuidanceId: guidance?.guidanceId ?? null, selectedGuidanceVersionNumber: guidance?.versionNumber ?? null,
        reason: text(item.reason), evidenceMediaIds: item.decision !== 'Approve' ? (zone.evidenceMediaIds.length ? zone.evidenceMediaIds : allBatchEvidence(batch)) : [],
      }
    }),
    blockerResolutions,
    confirmNoDiseaseObserved: draft.outcome === 'Approved' && noFindingsAccepted ? draft.confirmNoDiseaseObserved : false,
    negativeResultConfirmationEvidence: draft.outcome === 'Approved' && noFindingsAccepted ? text(draft.negativeEvidence) : null,
  }
}

// Chốt kết quả nội bộ: đơn và lần bay đang xử lý, chưa chốt; COMBO cần lần duyệt mới nhất là "Approved", không còn mục chặn.
export function freezeBlocker(review: ResultReview): string | null {
  if (isFrozen(review)) return 'Kết quả đã được chốt nội bộ.'
  if (review.orderStatus.toUpperCase() !== 'PROCESSING') return 'Đơn không còn ở bước xử lý và duyệt kết quả.'
  if (review.captureAttemptStatus.toUpperCase() !== 'PROCESSING') return 'Lần bay chưa ở bước xử lý.'
  if (!isCombo(review)) return null
  if (!review.comboPendingBatch) return 'Chưa có kết quả phân tích COMBO.'
  const current = review.currentComboReview
  if (!current) return 'Cần duyệt phát hiện, vùng bệnh và mục chặn trước khi chốt.'
  if (current.outcome !== 'Approved') return 'Lần duyệt gần nhất đang từ chối kết quả; duyệt lại trước khi chốt.'
  if (current.unresolvedBlockersCount > 0) return 'Còn mục chặn chưa xử lý.'
  if (!review.expectedFreezeTokens.expectedComboReviewRevisionId || !review.expectedFreezeTokens.expectedComboReviewFingerprint) return 'Chưa có lần duyệt COMBO hợp lệ để chốt. Tải lại để kiểm tra.'
  return null
}
export const defaultFreezeDecision = (review: ResultReview): FreezeResultReviewDecision =>
  isCombo(review) && (review.currentComboReview?.acceptedFindingsCount ?? 0) > 0 ? 'ApprovedWithObservations' : 'Approved'

export function freezeResultBody(review: ResultReview, values: { reviewDecision: FreezeResultReviewDecision; freezeReason: string }): Omit<FreezeResultBody, 'operationId'> {
  const blocker = freezeBlocker(review)
  if (blocker) throw new Error(blocker)
  const freezeReason = values.freezeReason.trim()
  if (!freezeReason || freezeReason.length > 500) throw new Error('Nhập lý do chốt từ 1 đến 500 ký tự.')
  if (!['Approved', 'ApprovedWithObservations'].includes(values.reviewDecision)) throw new Error('Chọn kết luận duyệt hợp lệ.')
  const tokens = review.expectedFreezeTokens
  const combo = isCombo(review)
  return {
    expectedOrderVersion: tokens.expectedOrderVersion,
    expectedAttemptId: tokens.expectedAttemptId,
    expectedCountSnapshotId: tokens.expectedCountSnapshotId,
    expectedCountFingerprint: tokens.expectedCountFingerprint,
    reviewDecision: values.reviewDecision,
    freezeReason,
    // MAP không được gửi token COMBO (FreezeResult.ComboTokensInvalidForMap).
    expectedComboBatchId: combo ? tokens.expectedComboBatchId : null,
    expectedComboSourceRevision: combo ? tokens.expectedComboSourceRevision : null,
    expectedComboBatchFingerprint: combo ? tokens.expectedComboBatchFingerprint : null,
    expectedComboReviewRevisionId: combo ? tokens.expectedComboReviewRevisionId : null,
    expectedComboReviewFingerprint: combo ? tokens.expectedComboReviewFingerprint : null,
  }
}

// 409 của bước duyệt/chốt nghĩa là dữ liệu đã đổi: tải lại GET result-review và cho người dùng xem lại trước khi gửi tiếp.
export const isStaleReviewError = (error: unknown) => !!error && typeof error === 'object' && 'status' in error && (error as { status: number }).status === 409
