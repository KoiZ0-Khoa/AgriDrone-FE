import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

// G7 — duyệt kết quả V3: quy tắc duyệt COMBO, chốt kết quả nội bộ và route API.
const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const urlFor = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = urlFor(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const v3WorkflowUrl = urlFor(compile('../src/features/surveys/v3Workflow.ts'))
const geometryUrl = urlFor(compile('../src/features/surveys/zoneGeometry.ts'))
const healthWorkflowUrl = urlFor(compile('../src/features/surveys/healthReviewWorkflow.ts').replace("'../../api/client'", JSON.stringify(clientUrl)))
const flow = await import(urlFor(compile('../src/features/surveys/resultReviewWorkflow.ts')
  .replace("'./zoneGeometry'", JSON.stringify(geometryUrl)).replace("'./healthReviewWorkflow'", JSON.stringify(healthWorkflowUrl))))
const v3Api = await import(urlFor(compile('../src/features/surveys/v3Api.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const surveyWorkflow = await import(urlFor(compile('../src/features/surveys/workflow.ts').replace("'../../api/client'", JSON.stringify(clientUrl)).replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

const fp = char => char.repeat(64)
const tokens = { orderId: 'o', expectedOrderVersion: 40, expectedAttemptId: 'att', expectedCountSnapshotId: 'snap', expectedCountFingerprint: fp('a'), expectedComboBatchId: null, expectedComboSourceRevision: null, expectedComboBatchFingerprint: null, expectedComboReviewRevisionId: null, expectedComboReviewFingerprint: null }
export const mapReview = { orderId: 'o', tenantId: 't', farmId: 'f', orderVersion: 40, orderStatus: 'PROCESSING', serviceCode: 'MAP', screensDisease: false, mappingKind: 'FirstBaseline', captureAttemptId: 'att', captureAttemptVersion: 9, captureAttemptStatus: 'PROCESSING', missionId: 'm', farmBaseMapVersionId: 'map', baselineMapVersionId: 'base', farmBoundaryVersionId: 'b', mappingCandidateBatchId: 'mb', verifiedPoleCountSnapshotId: 'snap', verifiedBillablePoleCount: 1234, countSnapshotFingerprint: fp('a'), countSnapshotRevision: 1, currentApprovedResultRevisionId: null, currentApprovedResultFingerprint: null, comboPendingBatch: null, currentComboReview: null, expectedFreezeTokens: tokens }
const finding = (id, extra = {}) => ({ findingId: id, findingVersion: 1, plantProfileId: null, mappingCandidateId: null, longitude: 106.1, latitude: 10.4, observedAt: '2026-11-20T01:00:00Z', suspectedClassCode: 'ANTHRACNOSE', classificationNature: 'SUSPECTED', confidence: 0.82, uncertainty: 'MEDIUM', limitations: [], evidenceMediaIds: [`img-${id}`], ...extra })
const batch = {
  batchId: 'batch', jobId: 'job', sourceRevision: 2, canonicalFingerprint: fp('b'), producedAt: '2026-11-20T02:00:00Z', importedAt: '2026-11-20T02:01:00Z',
  blockingCount: 1, blockingReasons: ['BoundaryException:edge-1:OUTSIDE_BOUNDARY'], status: 'Pending', resultNature: 'PRELIMINARY', limitationNotice: 'Không thay thế chẩn đoán',
  findings: [finding('f1'), finding('f2')], boundaryExceptions: [{ sourceReferenceId: 'edge-1', longitude: 1, latitude: 1, boundaryClassification: 'OUTSIDE', measuredBoundaryDistanceM: 3, boundaryThresholdM: 1, evidenceMediaIds: ['img-edge'] }],
  diseaseZones: [{ sourceProposalId: 'zone-1', geometry: { type: 'Polygon', coordinates: [] }, suspectedClassCode: 'ANTHRACNOSE', membershipVersion: 1, memberships: [{ findingId: 'f1', plantProfileId: null, mappingCandidateId: null, confidence: 0.8 }], guidanceCandidates: [{ guidanceId: 'g1', versionNumber: 3, code: 'SPRAY-A', sourceReference: 'ref' }, { guidanceId: 'g2', versionNumber: 1, code: 'PRUNE', sourceReference: 'ref' }], evidenceMediaIds: ['img-zone'] }],
}
export const comboReview = { ...mapReview, serviceCode: 'COMBO', screensDisease: true, comboPendingBatch: batch }
const ready = draft => ({ ...draft, reviewReason: 'Đã đối chiếu ảnh', zones: { 'zone-1': { ...draft.zones['zone-1'], guidanceId: 'g1' } }, blockers: { 'BoundaryException:edge-1:OUTSIDE_BOUNDARY': { resolution: 'AcceptedWithJustification', reason: 'Cây sát ranh giới' } } })

test('blocking reasons parse back into the BE key, even when the source ID contains colons', () => {
  assert.deepEqual(flow.parseBlockingReason('BoundaryException:edge-1:OUTSIDE_BOUNDARY'), { key: 'BoundaryException:edge-1:OUTSIDE_BOUNDARY', sourceType: 'BoundaryException', sourceId: 'edge-1', reasonCode: 'OUTSIDE_BOUNDARY' })
  assert.equal(flow.parseBlockingReason('Zone:a:b:LOW_COVERAGE').sourceId, 'a:b')
  for (const invalid of ['', 'only', 'two:parts', ':id:code', 'type::code']) assert.equal(flow.parseBlockingReason(invalid), null, invalid)
})

test('outside findings default to exclusion and POST rebuilds all blocker keys with the finding evidence', () => {
  const review = { ...comboReview, comboPendingBatch: { ...batch, diseaseZones: [], blockingReasons: [
    'BOUNDARY_EXCEPTION:f1:OUT_OF_BOUNDARY', 'FINDING_UNCERTAINTY:f1:REQUIRES_REVIEW', 'FINDING_UNCERTAINTY:f2:REQUIRES_REVIEW',
  ] } }
  const original = { ...flow.initialComboReviewDraft(review), reviewReason: 'Đã đối chiếu ảnh' }
  const groups = flow.comboBlockerGroups(review.comboPendingBatch, flow.blockerItems(review.comboPendingBatch))
  assert.equal(groups.length, 2)
  assert.equal(groups[0].items.length, 2)
  // Điểm ngoài ranh tự loại ngay từ bản nháp, với lý do mặc định theo mẫu; không còn trong diện loại hàng loạt.
  assert.equal(original.findings.f1.decision, 'Exclude')
  assert.ok(original.findings.f1.reason.trim())
  assert.equal(original.findings.f2.decision, 'Accept')
  assert.deepEqual(flow.comboZoneDecisionOptions(batch.diseaseZones[0], original).map(item => item.value), ['Adjust', 'Reject'])
  assert.equal(flow.canExcludeComboGroup(original, groups[0]), false)
  assert.equal(flow.excludeComboGroups(original, groups, ' '), original)
  const draft = flow.excludeComboGroups(original, [groups[1]], 'Nhận diện nhầm')
  draft.findings.f1 = { ...draft.findings.f1, reason: ' Nằm ngoài vườn ' }
  delete draft.blockers[groups[0].items[0].key]
  draft.blockers[groups[0].items[1].key] = { resolution: 'Resolved', reason: 'Giá trị cũ' }
  assert.throws(() => flow.comboReviewBody(review, draft), /Không ghi nhận nghi bệnh/)
  draft.confirmNoDiseaseObserved = true
  assert.throws(() => flow.comboReviewBody(review, draft), /bằng chứng/)
  draft.negativeEvidence = 'Đã rà soát ảnh'
  const body = flow.comboReviewBody(review, draft)
  assert.deepEqual(body.findingDecisions[0], { findingId: 'f1', decision: 'Exclude', reason: 'Nằm ngoài vườn', evidenceMediaIds: ['img-f1'] })
  assert.equal(body.confirmNoDiseaseObserved, true)
  assert.equal(body.negativeResultConfirmationEvidence, 'Đã rà soát ảnh')
  assert.deepEqual(body.blockerResolutions.map(item => [item.sourceType, item.sourceId, item.resolution, item.reason, item.evidenceMediaIds]), [
    ['BOUNDARY_EXCEPTION', 'f1', 'Excluded', 'Nằm ngoài vườn', ['img-f1']],
    ['FINDING_UNCERTAINTY', 'f1', 'Excluded', 'Nằm ngoài vườn', ['img-f1']],
    ['FINDING_UNCERTAINTY', 'f2', 'Excluded', 'Nhận diện nhầm', ['img-f2']],
  ])
  const staleDraft = { ...draft, findings: { ...draft.findings, f1: { decision: 'Accept', reason: 'Giá trị cũ', reviewedPlantProfileId: 'old-profile' } } }
  assert.deepEqual(flow.comboReviewBody(review, staleDraft).findingDecisions[0], {
    findingId: 'f1', decision: 'Exclude', reason: original.findings.f1.reason, evidenceMediaIds: ['img-f1'],
  })
  const missingEvidence = { ...review, comboPendingBatch: { ...review.comboPendingBatch,
    findings: [finding('f1', { evidenceMediaIds: [] }), finding('f2')] } }
  assert.throws(() => flow.comboReviewBody(missingEvidence, draft), /thiếu ảnh minh chứng/)
})

test('grouped acceptance applies to linked near-boundary points while outside points stay excluded', () => {
  const pending = { ...batch, findings: [
    finding('f1', { mappingCandidateId: 'candidate-1' }), finding('f2', { mappingCandidateId: 'candidate-2' }), finding('f3'),
  ], blockingReasons: [
    'BOUNDARY_EXCEPTION:f1:NEEDS_REVIEW', 'FINDING_UNCERTAINTY:f1:REQUIRES_REVIEW',
    'BOUNDARY_EXCEPTION:f2:OUT_OF_BOUNDARY', 'BOUNDARY_EXCEPTION:f3:NEEDS_REVIEW',
  ] }
  const draft = flow.initialComboReviewDraft({ ...comboReview, comboPendingBatch: pending })
  const groups = flow.comboBlockerGroups(pending, flow.blockerItems(pending))
  assert.deepEqual(groups.map(group => flow.canAcceptNearBoundaryGroup(draft, group)), [true, false, false])
  const revised = { ...flow.acceptNearBoundaryGroups(draft, groups, 'Đã đối chiếu ảnh và trụ'), reviewReason: 'Lý do chung' }
  const decisions = flow.blockerItems(pending).map(item => flow.comboBlockerDecision(revised, item))
  assert.deepEqual(decisions.map(item => item.resolution), ['AcceptedWithJustification', 'AcceptedWithJustification', 'Excluded', 'AcceptedWithJustification'])
  assert.deepEqual(decisions.slice(0, 2).map(item => item.reason), ['Đã đối chiếu ảnh và trụ', 'Đã đối chiếu ảnh và trụ'])
  assert.equal(decisions[3].reason, 'Lý do chung')
})

test('SNAP saves the selected verified profile and the original finding evidence, and resolves the identity blocker', () => {
  // Trụ cách ~3,3 m: ngoài ngưỡng tự gắn 2,5 m nhưng trong giới hạn gắn thủ công 5 m (maxSnapDistanceMeters mặc định).
  const target = { plantProfileId: 'target-profile', mappingCandidateId: 'target-candidate', sourceCandidateId: 'source-candidate', latitude: 10.40003, longitude: 106.1, row: 1, column: 2 }
  const review = { ...comboReview, comboSnapTargets: [target], comboPendingBatch: {
    ...batch, findings: [finding('f1')], diseaseZones: [], boundaryExceptions: [],
    blockingReasons: ['FINDING_IDENTITY:f1:UnresolvedIdentity'],
  } }
  const draft = { ...flow.initialComboReviewDraft(review), reviewReason: 'Đã kiểm tra' }
  draft.findings.f1.reviewedPlantProfileId = target.plantProfileId
  assert.throws(() => flow.comboReviewBody(review, draft), /lý do gắn lại trụ/)
  draft.findings.f1.reason = 'Ảnh khớp với trụ đã chọn'
  assert.throws(() => flow.comboReviewBody({ ...review, maxSnapDistanceMeters: 3 }, draft), /vượt giới hạn 3 m/)
  const body = flow.comboReviewBody(review, draft)
  assert.deepEqual(body.findingDecisions, [{ findingId: 'f1', decision: 'Accept', reviewedPlantProfileId: target.plantProfileId,
    reason: draft.findings.f1.reason, evidenceMediaIds: ['img-f1'] }])
  assert.deepEqual(body.blockerResolutions, [{ sourceType: 'FINDING_IDENTITY', sourceId: 'f1', reasonCode: 'UnresolvedIdentity',
    resolution: 'Corrected', reason: draft.findings.f1.reason, evidenceMediaIds: ['img-f1'] }])
  const refreshed = flow.initialComboReviewDraft({ ...review, currentComboReview: { ...body } })
  assert.equal(refreshed.findings.f1.reviewedPlantProfileId, target.plantProfileId)
  assert.deepEqual(flow.comboFindingPosition(review.comboPendingBatch.findings[0], refreshed, [target]), target)
  const plant = { plantId: 'p2', mappingCandidateId: target.sourceCandidateId, plantCode: 'P-2', row: 1, col: 2, lat: target.latitude, lon: target.longitude, lifecycleStatus: 'ACTIVE' }
  assert.equal(flow.comboReviewPlantLinks(review.comboPendingBatch, [plant], refreshed.findings, [target]).findingsByPlant.get('p2')[0].findingId, 'f1')
  assert.throws(() => flow.comboReviewBody({ ...review, comboSnapTargets: [] }, draft), /phải thuộc bản đồ/)
  const outside = { ...review, comboPendingBatch: { ...review.comboPendingBatch, blockingReasons: ['FINDING_SPATIAL:f1:OUT_OF_BOUNDARY'] } }
  assert.equal(flow.canSnapComboFinding(outside.comboPendingBatch, outside.comboPendingBatch.findings[0]), false)
  assert.throws(() => flow.comboReviewBody(outside, draft), /Không ghi nhận nghi bệnh/)
})

test('COMBO preselects a verified pole for nearby points, prefills blocker handling and excludes outside points', () => {
  const verified = { plantProfileId: 'p1', mappingCandidateId: 'c1', sourceCandidateId: 's1', latitude: 10.4, longitude: 106.10001, row: 5, column: 3 }
  const review = { ...comboReview, comboSnapTargets: [verified], comboPendingBatch: {
    ...batch, diseaseZones: [],
    findings: [
      finding('near', { plantProfileId: 'p1', mappingCandidateId: 's1' }),
      finding('unlinked'),
      finding('already-linked', { plantProfileId: 'p1', mappingCandidateId: 's1' }),
      finding('outside'),
      finding('far', { longitude: 106.101 }),
      finding('no-photo', { evidenceMediaIds: [] }),
      finding('conflicting', { plantProfileId: 'p-other', mappingCandidateId: 's1' }),
    ],
    boundaryExceptions: [{ ...batch.boundaryExceptions[0], sourceReferenceId: 'near', boundaryClassification: 'NEEDS_REVIEW' }],
    blockingReasons: [
      'BOUNDARY_EXCEPTION:near:NEEDS_REVIEW', 'FINDING_UNCERTAINTY:near:REQUIRES_REVIEW',
      'FINDING_SPATIAL:outside:OUT_OF_BOUNDARY', 'FINDING_IDENTITY:unlinked:UnresolvedIdentity',
    ],
  } }
  const draft = flow.initialComboReviewDraft(review)
  assert.equal(draft.findings.near.reviewedPlantProfileId, 'p1')
  assert.equal(draft.findings.unlinked.autoSnapped, true)
  assert.match(draft.findings.near.reason, /GPS.*1\.09 m/)
  for (const id of ['already-linked', 'outside', 'far', 'no-photo', 'conflicting']) {
    assert.equal(draft.findings[id].reviewedPlantProfileId, undefined, id)
  }
  const resolutions = flow.blockerItems(review.comboPendingBatch).map(item => flow.comboBlockerDecision(draft, item)?.resolution)
  assert.deepEqual(resolutions, ['AcceptedWithJustification', 'AcceptedWithJustification', 'Excluded', 'Corrected'])
  assert.equal(draft.findings.outside.decision, 'Exclude')
  const pending = review.comboPendingBatch
  assert.deepEqual(pending.findings.filter(item => flow.canSnapComboFinding(pending, item)).map(item => item.findingId), ['near', 'unlinked'])
  const otherBoundary = square(106.2, 10.4, 0.01)
  assert.equal(flow.canSnapComboFinding(pending, pending.findings[0], otherBoundary), false)
  const ambiguous = flow.initialComboReviewDraft({ ...review, comboSnapTargets: [verified, { ...verified, plantProfileId: 'p2', mappingCandidateId: 'c2', sourceCandidateId: 's2' }] })
  assert.equal(ambiguous.findings.unlinked.reviewedPlantProfileId, undefined)
  assert.equal(ambiguous.findings.near.reviewedPlantProfileId, 'p1')
  const previous = { findingDecisions: [{ findingId: 'near', decision: 'Exclude', reason: 'Đã kiểm tra' }], zoneDecisions: [], blockerResolutions: [] }
  assert.deepEqual(flow.initialComboReviewDraft({ ...review, currentComboReview: previous }).findings.near, { decision: 'Exclude', reason: 'Đã kiểm tra' })
  assert.equal(flow.initialComboReviewDraft({ ...review, comboSnapTargets: undefined }).findings.near.reviewedPlantProfileId, undefined)
})

test('zone adjustment sends the edited polygon, kept members, reason, guidance and evidence', async () => {
  const geometry = await import(geometryUrl)
  const points = [[[106.09, 10.39], [106.11, 10.39], [106.11, 10.41], [106.09, 10.41]]]
  const polygon = geometry.zonePolygon(points)
  assert.deepEqual(polygon.coordinates[0].at(-1), points[0][0])
  assert.equal(geometry.zonePolygon([points[0].slice(0, 2)]), null)
  assert.equal(geometry.zoneCoversPoint(polygon, 106.1, 10.4), true)
  assert.equal(geometry.zoneCoversPoint(polygon, 106.12, 10.4), false)
  const draft = ready(flow.initialComboReviewDraft(comboReview))
  draft.findings.f1 = { decision: 'Exclude', reason: 'Nhận diện sai' }
  draft.zones['zone-1'] = { decision: 'Adjust', guidanceId: 'g1', geometry: polygon, findingIds: ['f2'], reason: 'Bỏ phát hiện sai khỏi vùng' }
  const body = flow.comboReviewBody(comboReview, draft)
  assert.deepEqual(body.zoneDecisions[0], {
    sourceProposalId: 'zone-1', decision: 'Adjust', reviewedGeometry: polygon, reviewedFindingIds: ['f2'],
    selectedGuidanceId: 'g1', selectedGuidanceVersionNumber: 3, reason: 'Bỏ phát hiện sai khỏi vùng', evidenceMediaIds: ['img-zone'],
  })
  const saved = flow.initialComboReviewDraft({ ...comboReview, currentComboReview: {
    findingDecisions: body.findingDecisions, zoneDecisions: body.zoneDecisions, blockerResolutions: body.blockerResolutions,
  } })
  assert.deepEqual(saved.zones['zone-1'], draft.zones['zone-1'])
  draft.zones['zone-1'].findingIds = ['f1']
  assert.throws(() => flow.comboReviewBody(comboReview, draft), /đã bị loại/)
})

test('COMBO shows detections on trụ only for exact mapping candidate links without spatial exceptions', () => {
  const plant = { plantId: 'c1', plantCode: 'P-1', row: 1, col: 1, lat: 10.4001, lon: 106.1001, lifecycleStatus: 'CANDIDATE' }
  const activePlant = { ...plant, plantId: 'p2', mappingCandidateId: 'c2', row: 2, lifecycleStatus: 'ACTIVE' }
  const historicalPlant = { ...plant, plantId: 'c3', row: 3, lifecycleStatus: 'HISTORICAL' }
  const links = flow.comboReviewPlantLinks({
    ...batch,
    findings: [finding('linked', { mappingCandidateId: 'C1' }), finding('second', { mappingCandidateId: 'c1' }),
      finding('linked-active', { mappingCandidateId: 'C2' }), finding('linked-historical', { mappingCandidateId: 'c3' }),
      finding('profile-only', { plantProfileId: 'c1' }), finding('wrong-id-type', { mappingCandidateId: 'p2' }),
      finding('removed', { mappingCandidateId: 'c4' }), finding('ambiguous', { mappingCandidateId: 'c5' }),
      finding('near', { mappingCandidateId: 'c2' }), finding('outside', { mappingCandidateId: 'c2' })],
    boundaryExceptions: [{ ...batch.boundaryExceptions[0], sourceReferenceId: 'outside' }],
    blockingReasons: ['FINDING_SPATIAL:near:NEEDS_REVIEW'],
  }, [plant, activePlant, historicalPlant,
    { ...activePlant, plantId: 'p4', mappingCandidateId: 'c4', lifecycleStatus: 'REMOVED' },
    { ...activePlant, plantId: 'p5', mappingCandidateId: 'c5' },
    { ...activePlant, plantId: 'p6', mappingCandidateId: 'c5' }])
  assert.deepEqual([...links.plantByFinding.keys()], ['linked', 'second', 'linked-active', 'linked-historical'])
  assert.equal(links.plantByFinding.get('linked-active'), activePlant)
  assert.deepEqual(links.findingsByPlant.get('c1').map(item => item.findingId), ['linked', 'second'])
  assert.deepEqual(links.gpsFindings.map(item => item.findingId), ['profile-only', 'wrong-id-type', 'removed', 'ambiguous', 'near'])
})

test('the default COMBO draft accepts every finding, approves zones and leaves blockers unresolved', () => {
  const draft = flow.initialComboReviewDraft(comboReview)
  assert.deepEqual(Object.values(draft.findings).map(item => item.decision), ['Accept', 'Accept'])
  assert.equal(draft.zones['zone-1'].decision, 'Approve')
  assert.equal(draft.zones['zone-1'].guidanceId, null) // hai hướng dẫn: người duyệt phải chọn
  assert.equal(draft.blockers['BoundaryException:edge-1:OUTSIDE_BOUNDARY'].resolution, 'Unresolved')
  const problems = flow.comboReviewProblems(comboReview, draft).map(item => item.message)
  assert.ok(problems.some(item => /hướng dẫn/.test(item)))
  assert.ok(problems.some(item => /mục chặn chưa xử lý/.test(item)))
  assert.ok(problems.some(item => /lý do duyệt/.test(item)))
  // Lần duyệt trước được nạp lại làm bản nháp.
  const previous = { ...comboReview, currentComboReview: { reviewRevisionId: 'r1', revisionNumber: 1, outcome: 'Rejected', findingDecisions: [{ findingId: 'f2', decision: 'Exclude', reason: 'Bóng lá', evidenceMediaIds: ['img-f2'] }], zoneDecisions: [{ sourceProposalId: 'zone-1', decision: 'Approve', selectedGuidanceId: 'g2' }], blockerResolutions: [{ sourceType: 'BoundaryException', sourceId: 'edge-1', reasonCode: 'OUTSIDE_BOUNDARY', resolution: 'Excluded', reason: 'Ngoài vườn' }], confirmNoDiseaseObserved: false, negativeResultConfirmationEvidence: null } }
  const reloaded = flow.initialComboReviewDraft(previous)
  assert.equal(reloaded.findings.f2.decision, 'Exclude')
  assert.equal(reloaded.findings.f2.reason, 'Bóng lá')
  assert.equal(reloaded.zones['zone-1'].guidanceId, 'g2')
  assert.equal(reloaded.blockers['BoundaryException:edge-1:OUTSIDE_BOUNDARY'].resolution, 'Excluded')
})

test('COMBO review body carries every decision, the exact batch tokens and the evidence BE requires', () => {
  const draft = ready(flow.initialComboReviewDraft(comboReview))
  draft.findings.f2 = { decision: 'Exclude', reason: ' Bóng lá ' }
  assert.deepEqual(flow.comboReviewProblems(comboReview, draft), [])
  const body = flow.comboReviewBody(comboReview, draft)
  assert.equal(body.expectedOrderVersion, 40)
  assert.equal(body.expectedBatchId, 'batch')
  assert.equal(body.expectedSourceRevision, 2)
  assert.equal(body.expectedBatchFingerprint, fp('b'))
  assert.equal(body.expectedPreviousReviewId, null)
  assert.equal(body.outcome, 'Approved')
  assert.deepEqual(body.findingDecisions, [
    { findingId: 'f1', decision: 'Accept', reason: null, evidenceMediaIds: [] },
    { findingId: 'f2', decision: 'Exclude', reason: 'Bóng lá', evidenceMediaIds: ['img-f2'] },
  ])
  assert.deepEqual(body.zoneDecisions, [{ sourceProposalId: 'zone-1', decision: 'Approve', reviewedGeometry: null, reviewedFindingIds: null, selectedGuidanceId: 'g1', selectedGuidanceVersionNumber: 3, reason: null, evidenceMediaIds: [] }])
  assert.deepEqual(body.blockerResolutions, [{ sourceType: 'BoundaryException', sourceId: 'edge-1', reasonCode: 'OUTSIDE_BOUNDARY', resolution: 'AcceptedWithJustification', reason: 'Cây sát ranh giới', evidenceMediaIds: ['img-edge'] }])
  assert.equal(body.confirmNoDiseaseObserved, false)
  assert.equal(body.negativeResultConfirmationEvidence, null)
})

test('COMBO review refuses missing reasons, zones with excluded members and an unconfirmed negative result', () => {
  const base = ready(flow.initialComboReviewDraft(comboReview))
  // Lý do loại / giải trình để trống thì lấy "Lý do duyệt" chung; cả hai đều trống thì chỉ báo thiếu lý do duyệt.
  const blankExclude = { ...base, findings: { ...base.findings, f2: { decision: 'Exclude', reason: ' ' } } }
  assert.equal(flow.comboReviewBody(comboReview, blankExclude).findingDecisions[1].reason, base.reviewReason)
  assert.throws(() => flow.comboReviewBody(comboReview, { ...blankExclude, reviewReason: '' }), /lý do duyệt/)
  assert.throws(() => flow.comboReviewBody(comboReview, { ...base, zones: { 'zone-1': { decision: 'Reject', guidanceId: null, reason: '' } } }), /từ chối vùng/)
  assert.throws(() => flow.comboReviewBody(comboReview, { ...base, findings: { ...base.findings, f1: { decision: 'Exclude', reason: 'sai' } } }), /đã bị loại/)
  const blankBlocker = { ...base, blockers: { 'BoundaryException:edge-1:OUTSIDE_BOUNDARY': { resolution: 'Resolved', reason: '' } } }
  assert.equal(flow.comboReviewBody(comboReview, blankBlocker).blockerResolutions[0].reason, base.reviewReason)
  // Loại hết phát hiện + từ chối vùng: phải xác nhận không ghi nhận nghi bệnh và có bằng chứng.
  const none = { ...base, findings: { f1: { decision: 'Exclude', reason: 'sai' }, f2: { decision: 'Exclude', reason: 'sai' } }, zones: { 'zone-1': { decision: 'Reject', guidanceId: null, reason: 'Không có bệnh' } } }
  assert.throws(() => flow.comboReviewBody(comboReview, none), /Không ghi nhận nghi bệnh/)
  assert.throws(() => flow.comboReviewBody(comboReview, { ...none, confirmNoDiseaseObserved: true }), /bằng chứng/)
  const negative = flow.comboReviewBody(comboReview, { ...none, confirmNoDiseaseObserved: true, negativeEvidence: ' Kiểm tra thực địa ' })
  assert.equal(negative.confirmNoDiseaseObserved, true)
  assert.equal(negative.negativeResultConfirmationEvidence, 'Kiểm tra thực địa')
  assert.deepEqual(negative.zoneDecisions[0].evidenceMediaIds, ['img-zone'])
  // Từ chối kết quả: được gửi khi còn mục chặn, không kèm xác nhận âm tính.
  const rejected = flow.comboReviewBody(comboReview, { ...base, outcome: 'Rejected', blockers: { 'BoundaryException:edge-1:OUTSIDE_BOUNDARY': { resolution: 'Unresolved', reason: '' } } })
  assert.equal(rejected.outcome, 'Rejected')
  assert.deepEqual(rejected.blockerResolutions[0].evidenceMediaIds, [])
})

test('MAP freeze sends only count tokens; COMBO freeze needs an approved review with no open blockers', () => {
  assert.equal(flow.freezeBlocker(mapReview), null)
  assert.equal(flow.defaultFreezeDecision(mapReview), 'Approved')
  assert.deepEqual(flow.freezeResultBody(mapReview, { reviewDecision: 'Approved', freezeReason: ' Đủ số trụ ' }), { expectedOrderVersion: 40, expectedAttemptId: 'att', expectedCountSnapshotId: 'snap', expectedCountFingerprint: fp('a'), reviewDecision: 'Approved', freezeReason: 'Đủ số trụ', expectedComboBatchId: null, expectedComboSourceRevision: null, expectedComboBatchFingerprint: null, expectedComboReviewRevisionId: null, expectedComboReviewFingerprint: null })
  assert.throws(() => flow.freezeResultBody(mapReview, { reviewDecision: 'Approved', freezeReason: '' }), /lý do chốt/)
  for (const changes of [{ currentApprovedResultRevisionId: 'r' }, { orderStatus: 'AWAITING_SETTLEMENT' }, { captureAttemptStatus: 'ACCEPTED' }]) assert.ok(flow.freezeBlocker({ ...mapReview, ...changes }), JSON.stringify(changes))
  assert.match(flow.freezeBlocker(comboReview), /duyệt phát hiện/)
  const summary = { reviewRevisionId: 'r2', outcome: 'Approved', unresolvedBlockersCount: 0, acceptedFindingsCount: 1 }
  const comboTokens = { ...tokens, expectedComboBatchId: 'batch', expectedComboSourceRevision: 2, expectedComboBatchFingerprint: fp('b'), expectedComboReviewRevisionId: 'r2', expectedComboReviewFingerprint: fp('c') }
  const approved = { ...comboReview, currentComboReview: summary, expectedFreezeTokens: comboTokens }
  assert.equal(flow.freezeBlocker(approved), null)
  assert.equal(flow.defaultFreezeDecision(approved), 'ApprovedWithObservations')
  const body = flow.freezeResultBody(approved, { reviewDecision: 'ApprovedWithObservations', freezeReason: 'Đã duyệt' })
  assert.equal(body.expectedComboReviewRevisionId, 'r2')
  assert.equal(body.expectedComboReviewFingerprint, fp('c'))
  assert.match(flow.freezeBlocker({ ...approved, currentComboReview: { ...summary, outcome: 'Rejected' } }), /từ chối/)
  assert.match(flow.freezeBlocker({ ...approved, currentComboReview: { ...summary, unresolvedBlockersCount: 1 } }), /mục chặn/)
})

test('result-review API routes, and a 409 stale-token error is recognised and translated', async () => {
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push([options.method ?? 'GET', new URL(url).pathname])
    assert.equal(options.headers.Authorization, 'Bearer manager')
    return Response.json(options.method ? { isReplay: false } : mapReview, { status: options.method ? 201 : 200 })
  }
  assert.deepEqual(await v3Api.getResultReview('manager', 'o/1'), mapReview)
  await v3Api.recordComboReview('manager', 'o/1', { operationId: 'op' })
  await v3Api.freezeResultReview('manager', 'o/1', { operationId: 'op' })
  assert.deepEqual(calls, [['GET', '/api/v3/system-manager/survey-orders/o%2F1/result-review'], ['POST', '/api/v3/system-manager/survey-orders/o%2F1/result-review/combo-reviews'], ['POST', '/api/v3/system-manager/survey-orders/o%2F1/result-review/freeze']])
  globalThis.fetch = async () => Response.json({ errorCode: 'ComboBatch.NotFound' }, { status: 409 })
  assert.equal(await v3Api.getResultReview('manager', 'o'), null)
  globalThis.fetch = async () => Response.json({ errorCode: 'CountSnapshot.Missing' }, { status: 409 })
  await assert.rejects(v3Api.getResultReview('manager', 'o'), { status: 409, code: 'CountSnapshot.Missing' })
  globalThis.fetch = async () => Response.json({ errorCode: 'CountSnapshot.Stale', detail: 'stale' }, { status: 409 })
  await assert.rejects(v3Api.freezeResultReview('manager', 'o', { operationId: 'op' }), error => flow.isStaleReviewError(error) && /Tải lại dữ liệu duyệt/.test(surveyWorkflow.workflowError(error)))
  assert.equal(flow.isStaleReviewError(new Error('x')), false)
})

test('COMBO zone members follow BE rules: accepted, same disease, one finding per pole, original GPS inside', () => {
  const zone = { suspectedClassCode: 'anthracnose ' }
  const box = { type: 'Polygon', coordinates: [[[106, 10.3], [106.2, 10.3], [106.2, 10.5], [106, 10.5], [106, 10.3]]] }
  const draft = { findings: { a: { decision: 'Accept' }, b: { decision: 'Accept' }, c: { decision: 'Accept' }, x: { decision: 'Exclude' }, far: { decision: 'Accept' } } }
  const a = finding('a', { plantProfileId: 'P1' }), b = finding('b', { plantProfileId: 'p1' }), c = finding('c', { suspectedClassCode: 'SOFT_ROT' })
  assert.equal(flow.comboZoneMemberIssue(zone, a, [], draft, box), null)
  assert.equal(flow.comboZoneMemberIssue(zone, finding('x'), [], draft, box), 'NotAccepted')
  assert.equal(flow.comboZoneMemberIssue(zone, c, [], draft, box), 'ClassMismatch')
  assert.equal(flow.comboZoneMemberIssue(zone, b, [a], draft, box), 'DuplicatePole')
  assert.equal(flow.comboZoneMemberIssue(zone, finding('far', { longitude: 107 }), [], draft, box), 'Outside')
})

test('COMBO zone class check normalizes codes like BE (DISEASE_BROWN_SPOT = BROWN_SPOT)', () => {
  const box = { type: 'Polygon', coordinates: [[[106, 10.3], [106.2, 10.3], [106.2, 10.5], [106, 10.5], [106, 10.3]]] }
  const draft = { findings: { a: { decision: 'Accept' } } }
  assert.equal(flow.comboZoneMemberIssue({ suspectedClassCode: 'DISEASE_BROWN_SPOT' }, finding('a', { suspectedClassCode: 'BROWN_SPOT' }), [], draft, box), null)
  assert.equal(flow.comboZoneMemberIssue({ suspectedClassCode: 'DISEASE_SUN_BURN' }, finding('a', { suspectedClassCode: 'SUNBURN' }), [], draft, box), null)
  assert.equal(flow.comboZoneMemberIssue({ suspectedClassCode: 'DISEASE_SOFT_ROT' }, finding('a', { suspectedClassCode: 'Disease Soft Rot' }), [], draft, box), null)
  assert.equal(flow.comboZoneMemberIssue({ suspectedClassCode: 'DISEASE_SOFT_ROT' }, finding('a', { suspectedClassCode: 'BROWN_SPOT' }), [], draft, box), 'ClassMismatch')
})

// Ô vuông quanh (lon, lat) cạnh 2*half độ, dùng cho kiểm tra ranh cục bộ.
const square = (lon, lat, half) => ({ type: 'Polygon', coordinates: [[[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half], [lon - half, lat + half], [lon - half, lat - half]]] })
const twoZoneReview = () => {
  const zone = (id, lon) => ({ ...batch.diseaseZones[0], sourceProposalId: id, suspectedClassCode: 'SOFT_ROT', guidanceCandidates: [], geometry: square(lon, 10.4, 0.0002),
    memberships: [{ findingId: `f-${id}`, plantProfileId: null, mappingCandidateId: null, confidence: 0.8 }] })
  return { ...comboReview, comboPendingBatch: { ...batch, blockingCount: 0, blockingReasons: [], boundaryExceptions: [],
    findings: [finding('f-zone-a', { suspectedClassCode: 'SOFT_ROT', longitude: 106.1, latitude: 10.4 }), finding('f-zone-b', { suspectedClassCode: 'SOFT_ROT', longitude: 106.2, latitude: 10.4 })],
    diseaseZones: [zone('zone-a', 106.1), zone('zone-b', 106.2)] } }
}

test('zone options and the POST guard reject outside outlines and allow an adjustment within the farm', () => {
  const review = twoZoneReview()
  // Ranh chỉ phủ quanh 106.1 nên cả hai vùng đều vượt ranh theo kiểm tra cục bộ khi ranh nhỏ hơn vùng.
  const boundary = square(106.1, 10.4, 0.0001)
  const draft = { ...flow.initialComboReviewDraft(review), reviewReason: 'Đã đối chiếu' }
  const problems = flow.comboReviewProblems(review, draft, boundary)
  const outside = problems.filter(item => item.key.endsWith(':outside-boundary'))
  assert.deepEqual(outside.map(item => item.key), ['zone:zone-a:outside-boundary', 'zone:zone-b:outside-boundary'])
  assert.deepEqual(outside.map(item => item.sourceProposalId), ['zone-a', 'zone-b'])
  assert.ok(outside.every(item => item.severity === 'blocking'))
  assert.match(outside[0].message, /1\. Thối mềm/)
  assert.match(outside[1].message, /2\. Thối mềm/)
  assert.equal(new Set(problems.map(item => item.key)).size, problems.length, 'mọi key đều riêng')
  const [zoneA] = review.comboPendingBatch.diseaseZones
  assert.deepEqual(flow.comboZoneDecisionOptions(zoneA, draft, boundary).map(item => item.value), ['Adjust', 'Reject'])
  assert.throws(() => flow.comboReviewBody(review, draft, boundary), /vượt ranh vườn/)

  // Từ chối vùng a chỉ gỡ cảnh báo của vùng a; cần lý do mới gửi được.
  const rejected = { ...draft, zones: { ...draft.zones, 'zone-a': { ...draft.zones['zone-a'], decision: 'Reject', reason: '' } } }
  const after = flow.comboReviewProblems(review, rejected, boundary)
  assert.deepEqual(after.filter(item => item.key.endsWith(':outside-boundary')).map(item => item.sourceProposalId), ['zone-b'])
  assert.deepEqual(after.map(item => item.key), ['zone:zone-a:reject-reason', 'zone:zone-b:outside-boundary'])
  assert.throws(() => flow.comboReviewBody(review, rejected), /từ chối vùng 1\. Thối mềm/)

  const fixed = { ...draft, zones: {
    'zone-a': { ...draft.zones['zone-a'], decision: 'Adjust', geometry: square(106.1, 10.4, 0.00005), reason: 'Thu gọn theo ranh' },
    'zone-b': { ...draft.zones['zone-b'], decision: 'Reject', reason: 'Vùng nằm ngoài trang trại' },
  } }
  assert.deepEqual(flow.comboReviewBody(review, fixed, boundary).zoneDecisions.map(item => item.decision), ['Adjust', 'Reject'])
})

test('zone coverage allows a farm hole already excluded by the zone outline', async () => {
  const { polygonWithin } = await import(geometryUrl)
  const shell = square(106.1, 10.4, 0.001)
  const hole = square(106.1, 10.4, 0.0001).coordinates[0]
  const boundary = { ...shell, coordinates: [...shell.coordinates, hole] }
  const inside = square(106.1, 10.4, 0.0005)
  assert.equal(polygonWithin(inside, boundary), false)
  assert.equal(polygonWithin({ ...inside, coordinates: [...inside.coordinates, hole] }, boundary), true)
})

test('zone shape follows the decision: approve keeps the proposal, adjust uses the drawn outline', () => {
  const zone = twoZoneReview().comboPendingBatch.diseaseZones[0]
  const drawn = square(106.1, 10.4, 0.00005)
  assert.equal(flow.comboZoneShape(zone, { decision: 'Approve', geometry: drawn }), zone.geometry)
  assert.equal(flow.comboZoneShape(zone, { decision: 'Adjust', geometry: drawn }), drawn)
  assert.equal(flow.comboZoneShape(zone, { decision: 'Adjust', geometry: null }), zone.geometry)
  assert.equal(flow.comboZoneShape(zone, undefined), zone.geometry)
})

test('one handling control per finding: shared value, Excluded switches the finding, outside points stay locked', () => {
  const pending = { ...batch, diseaseZones: [], findings: [finding('f1'), finding('f2')], boundaryExceptions: [], blockingReasons: [
    'BOUNDARY_EXCEPTION:f1:NEEDS_REVIEW', 'FINDING_UNCERTAINTY:f1:REQUIRES_REVIEW', 'BOUNDARY_EXCEPTION:f2:OUT_OF_BOUNDARY', 'FINDING_UNCERTAINTY:f2:REQUIRES_REVIEW',
  ] }
  const review = { ...comboReview, comboPendingBatch: pending }
  const items = id => flow.blockerItems(pending).filter(item => item.sourceId === id)
  let draft = flow.initialComboReviewDraft(review)
  assert.deepEqual(flow.comboFindingHandling(pending, draft, 'f1', items('f1')), {
    resolution: 'AcceptedWithJustification', reason: '', locked: false, snapped: false, editable: items('f1') })
  draft = flow.setComboFindingHandling(pending, draft, 'f1', items('f1'), { reason: 'Đã xem ảnh' })
  assert.deepEqual(items('f1').map(item => draft.blockers[item.key]), [
    { resolution: 'AcceptedWithJustification', reason: 'Đã xem ảnh' }, { resolution: 'AcceptedWithJustification', reason: 'Đã xem ảnh' }])
  draft = flow.setComboFindingHandling(pending, draft, 'f1', items('f1'), { resolution: 'Excluded' })
  assert.equal(draft.findings.f1.decision, 'Exclude')
  draft = flow.setComboFindingHandling(pending, draft, 'f1', items('f1'), { reason: 'Nhận diện nhầm' })
  assert.deepEqual(draft.findings.f1, { decision: 'Exclude', reason: 'Nhận diện nhầm', reviewedPlantProfileId: null, autoSnapped: false })
  draft = flow.setComboFindingHandling(pending, draft, 'f1', items('f1'), { resolution: 'Resolved' })
  assert.equal(draft.findings.f1.decision, 'Accept')
  assert.deepEqual(items('f1').map(item => flow.comboBlockerDecision(draft, item).resolution), ['Resolved', 'Resolved'])
  // f2 ngoài ranh: luôn Loại, không đổi được sang Chấp nhận.
  assert.equal(flow.comboFindingHandling(pending, draft, 'f2', items('f2')).locked, true)
  assert.equal(flow.setComboFindingHandling(pending, draft, 'f2', items('f2'), { resolution: 'AcceptedWithJustification' }).findings.f2.decision, 'Exclude')
  const body = flow.comboReviewBody(review, { ...draft, reviewReason: 'Đã duyệt' })
  assert.deepEqual(body.blockerResolutions.map(item => `${item.sourceType}:${item.sourceId}:${item.reasonCode}=${item.resolution}`), [
    'BOUNDARY_EXCEPTION:f1:NEEDS_REVIEW=Resolved', 'FINDING_UNCERTAINTY:f1:REQUIRES_REVIEW=Resolved',
    'BOUNDARY_EXCEPTION:f2:OUT_OF_BOUNDARY=Excluded', 'FINDING_UNCERTAINTY:f2:REQUIRES_REVIEW=Excluded',
  ])
  assert.deepEqual(body.findingDecisions.map(item => item.decision), ['Accept', 'Exclude'])
})

test('comboPlantDiseaseGroups groups findings on one pole by normalized disease and tracks accepted/excluded/editable ids', () => {
  const findings = [
    finding('f1', { suspectedClassCode: 'DISEASE_SOFT_ROT', confidence: 0.78 }),
    finding('f2', { suspectedClassCode: 'SOFT_ROT', confidence: 0.65 }),
    finding('f3', { suspectedClassCode: 'SUNBURN', confidence: 0.85 }),
    finding('f4', { suspectedClassCode: 'DISEASE_SUN_BURN', confidence: 0.52 }),
  ]
  const draftFindings = {
    f1: { decision: 'Accept', reason: '' },
    f2: { decision: 'Exclude', reason: '' },
    f3: { decision: 'Exclude', reason: '' },
    f4: { decision: 'Exclude', reason: '' },
  }
  const groups = flow.comboPlantDiseaseGroups(findings, draftFindings, new Set(['f4']))
  assert.deepEqual(groups.map(g => ({ code: g.code, label: g.label, total: g.total, accepted: g.accepted, excluded: g.excluded, editableIds: g.editableIds })), [
    { code: 'SOFT_ROT', label: 'Thối mềm', total: 2, accepted: 1, excluded: 1, editableIds: ['f1', 'f2'] },
    { code: 'SUNBURN', label: 'Cháy nắng', total: 2, accepted: 0, excluded: 2, editableIds: ['f3'] },
  ])
})
