import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

// G7 — trang duyệt kết quả V3 với dữ liệu đúng dạng response BE.
const fp = char => char.repeat(64)
const tokens = { orderId: 'order', expectedOrderVersion: 40, expectedAttemptId: 'att', expectedCountSnapshotId: 'snap', expectedCountFingerprint: fp('a'), expectedComboBatchId: null, expectedComboSourceRevision: null, expectedComboBatchFingerprint: null, expectedComboReviewRevisionId: null, expectedComboReviewFingerprint: null }
const mapReview = { orderId: 'order', tenantId: 't', farmId: 'farm', orderVersion: 40, orderStatus: 'PROCESSING', serviceCode: 'MAP', screensDisease: false, mappingKind: 'FirstBaseline', captureAttemptId: 'att', captureAttemptVersion: 9, captureAttemptStatus: 'PROCESSING', missionId: 'm', farmBaseMapVersionId: 'map', baselineMapVersionId: 'base', farmBoundaryVersionId: 'b', mappingCandidateBatchId: 'mb', verifiedPoleCountSnapshotId: 'snap', verifiedBillablePoleCount: 1234, countSnapshotFingerprint: fp('a'), countSnapshotRevision: 1, currentApprovedResultRevisionId: null, currentApprovedResultFingerprint: null, comboPendingBatch: null, currentComboReview: null, expectedFreezeTokens: tokens }
const batch = {
  batchId: 'batch', jobId: 'job', sourceRevision: 2, canonicalFingerprint: fp('b'), producedAt: '2026-11-20T02:00:00Z', importedAt: '2026-11-20T02:01:00Z',
  blockingCount: 2, blockingReasons: ['BOUNDARY_EXCEPTION:f1:OUT_OF_BOUNDARY', 'FINDING_UNCERTAINTY:f1:REQUIRES_REVIEW'], status: 'Pending', resultNature: 'PRELIMINARY', limitationNotice: 'Kết quả sơ bộ, không thay thế chẩn đoán',
  findings: [{ findingId: 'f1', findingVersion: 1, plantProfileId: null, mappingCandidateId: null, longitude: 106.1, latitude: 10.4, observedAt: '2026-11-20T01:00:00Z', suspectedClassCode: 'ANTHRACNOSE', classificationNature: 'SUSPECTED', confidence: 0.82, uncertainty: 'MEDIUM', limitations: [], evidenceMediaIds: ['img-f1'] }],
  boundaryExceptions: [{ sourceReferenceId: 'f1', longitude: 106.1, latitude: 10.4, boundaryClassification: 'OUT_OF_BOUNDARY', measuredBoundaryDistanceM: 2.5, boundaryThresholdM: 1, evidenceMediaIds: ['img-f1'] }],
  diseaseZones: [{ sourceProposalId: 'zone-1', geometry: { type: 'Polygon', coordinates: [] }, suspectedClassCode: 'ANTHRACNOSE', membershipVersion: 1, memberships: [{ findingId: 'f1', plantProfileId: null, mappingCandidateId: null, confidence: 0.8 }], guidanceCandidates: [{ guidanceId: 'g1', versionNumber: 3, code: 'SPRAY-A', sourceReference: 'ref' }], evidenceMediaIds: ['img-zone'] }],
}

test('V3 result review page renders MAP count and freeze, COMBO decisions, and the frozen state', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const clients = []
  try {
    const { AuthProvider } = await server.ssrLoadModule('/src/features/auth/AuthContext.tsx')
    const { ManagerResultReviewPage } = await server.ssrLoadModule('/src/features/surveys/ManagerResultReviewPage.tsx')
    const { ComboReviewVisuals } = await server.ssrLoadModule('/src/features/surveys/ComboReviewVisuals.tsx')
    const { blockerItems, initialComboReviewDraft } = await server.ssrLoadModule('/src/features/surveys/resultReviewWorkflow.ts')
    const render = (review, invoice, context, attempts, diseaseJob) => {
      Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => JSON.stringify({ role: 'SYSTEM_MANAGER', fullName: 'M', email: 'm@example.test', phone: null, accessToken: 'test-token', expiresAt: '2099-01-01T00:00:00Z', tenant: null }) } })
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, gcTime: Infinity, staleTime: Infinity } } })
      clients.push(client)
      client.setQueryData(['result-review', 'order'], review)
      if (invoice) client.setQueryData(['manager-survey-invoice', 'order'], invoice)
      if (context) client.setQueryData(['manager-order-context', 'order'], context)
      if (attempts) client.setQueryData(['capture-attempts', 'order'], attempts)
      if (diseaseJob) client.setQueryData(['mission-disease-job', (review ?? context).farmId, diseaseJob.missionId], diseaseJob)
      return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: ['/manager/orders/order/result-review'] }, h(AuthProvider, null, h(Routes, null, h(Route, { path: '/manager/orders/:orderId/result-review', element: h(ManagerResultReviewPage) }))))))
    }
    const map = render(mapReview)
    assert.match(map, /Bản đồ &amp; đếm trụ/)
    assert.match(map, /1\.234 trụ/)
    assert.match(map, /Chưa chốt/)
    assert.match(map, /Chốt kết quả nội bộ/)
    assert.doesNotMatch(map, /Duyệt phát hiện, vùng bệnh và mục chặn/)
    assert.doesNotMatch(map, /Bản đồ và ảnh minh chứng/)
    assert.match(map, /href="\/manager\/orders\/order"/)

    const comboPending = render({ ...mapReview, serviceCode: 'COMBO', screensDisease: true, mappingKind: 'FollowUp' })
    assert.match(comboPending, /Chạy nhận diện bệnh/)

    const assignedCombo = { surveyOrderId: 'order', surveyServiceCode: 'COMBO', status: 'PROCESSING', farmId: '10000000-0000-4000-8000-000000000001', requiresBaselineMapping: false }
    const activeAttempt = { missionId: '10000000-0000-4000-8000-000000000002', status: 'PROCESSING' }
    const awaitingAnalysis = render(null, undefined, assignedCombo, [activeAttempt])
    assert.match(awaitingAnalysis, /Chạy nhận diện bệnh/)
    assert.match(awaitingAnalysis, /Cần tải bộ ảnh soi bệnh riêng/)
    assert.doesNotMatch(awaitingAnalysis, /Không thể tải dữ liệu|Chốt kết quả nội bộ/)
    for (const [code, message] of [
      ['NO_IMAGES_PROVIDED', /Chưa có ảnh đầu vào/],
      ['MISSING_EXIF_GPS', /Ảnh đầu vào thiếu GPS trong EXIF/],
      ['MINIO_DOWNLOAD_FAILED', /Máy chủ không tải được ảnh từ kho lưu trữ/],
      ['UNUSABLE_IMAGES', /Bộ ảnh có lỗi GPS hoặc lỗi tải từ kho lưu trữ/],
    ]) {
      const failed = render(null, undefined, assignedCombo, [activeAttempt], {
        missionId: activeAttempt.missionId, status: 'FAILED', error: `DetectDiseases.Failed: ${code}: Internal worker detail`,
      })
      assert.match(failed, message)
      assert.ok(failed.includes(`<code>${code}</code>`))
      assert.doesNotMatch(failed, /Internal worker detail/)
    }

    const firstCombo = { ...assignedCombo, requiresBaselineMapping: true }
    const mapOnly = render(null, undefined, firstCombo, [activeAttempt])
    assert.match(mapOnly, /Cần tạo chuyến bay bệnh/)
    assert.doesNotMatch(mapOnly, /Chạy nhận diện bệnh/)
    const mapAttempt = { ...activeAttempt, captureAttemptId: 'map-attempt', status: 'ACCEPTED' }
    const diseaseAttempt = { missionId: '10000000-0000-4000-8000-000000000004', mappingSourceAttemptId: mapAttempt.captureAttemptId }
    const waiting = render(null, undefined, firstCombo, [mapAttempt, { ...diseaseAttempt, status: 'UPLOADED' }])
    assert.match(waiting, /Chờ duyệt dữ liệu chuyến bay bệnh/)
    assert.doesNotMatch(waiting, /Chạy nhận diện bệnh/)
    const analyzing = render(null, undefined, firstCombo, [mapAttempt, { ...diseaseAttempt, status: 'PROCESSING' }])
    assert.match(analyzing, /Chạy nhận diện bệnh/)
    const followUpWaiting = render(null, undefined, { ...assignedCombo, status: 'AWAITING_CAPTURE_UPLOAD' },
      [mapAttempt, { ...diseaseAttempt, status: 'AWAITING_UPLOAD' }])
    assert.match(followUpWaiting, /Chờ duyệt dữ liệu chuyến bay bệnh/)
    assert.ok(followUpWaiting.includes(`href="/manager/farms/${assignedCombo.farmId}/missions/${diseaseAttempt.missionId}?orderId=order"`))
    assert.doesNotMatch(followUpWaiting, /Chạy nhận diện bệnh/)
    const followUpAnalyzing = render(null, undefined, assignedCombo, [mapAttempt, { ...diseaseAttempt, status: 'PROCESSING' }])
    assert.match(followUpAnalyzing, /Chạy nhận diện bệnh/)
    assert.doesNotMatch(followUpAnalyzing, /Cần tải bộ ảnh soi bệnh riêng/)
    const replacement = { ...diseaseAttempt, status: 'AWAITING_UPLOAD',
      history: [{ action: 'ReopenApprovedUpload', createdAt: '2026-11-28T10:00:00Z' }] }
    const reopened = render(null, undefined, { ...firstCombo, status: 'AWAITING_CAPTURE_UPLOAD' }, [mapAttempt, replacement])
    assert.match(reopened, /Chờ bộ dữ liệu thay thế của chuyến bay bệnh/)
    assert.ok(reopened.includes(`href="/manager/farms/${firstCombo.farmId}/missions/${diseaseAttempt.missionId}?orderId=order"`))
    assert.doesNotMatch(reopened, /Chạy nhận diện bệnh/)
    for (const [order, attempts] of [
      [{ ...assignedCombo, surveyServiceCode: 'MAP' }, [activeAttempt]],
      [assignedCombo, [{ ...activeAttempt, status: 'ACCEPTED' }]],
      [assignedCombo, [activeAttempt, { ...activeAttempt, missionId: '10000000-0000-4000-8000-000000000003' }]],
    ]) {
      const unavailable = render(null, undefined, order, attempts)
      assert.match(unavailable, /Chưa xác định được nhiệm vụ để nhận diện bệnh/)
      assert.doesNotMatch(unavailable, /Chạy nhận diện bệnh/)
    }

    const pendingReview = { ...mapReview, serviceCode: 'COMBO', screensDisease: true, comboPendingBatch: batch }
    const completedJob = (sourceRevision, guides) => ({ jobId: `job-${sourceRevision}`, missionId: 'm', status: 'COMPLETED', result: {
      jobId: `job-${sourceRevision}`, missionId: 'm', sourceRevision, totalImagesScanned: 216, totalDetections: 1, diseaseSummary: {}, detections: [], guides,
    } })
    const combo = render(pendingReview, undefined, undefined, undefined, completedJob(batch.sourceRevision))
    assert.doesNotMatch(combo, /Hướng dẫn tham khảo/)
    const guide = { guidanceId: 'guide-manager', code: 'MANAGER_GUIDE', versionNumber: 1, suspectedClassCode: 'SUNBURN',
      sourceTitle: 'Nguồn cho Manager', sourceReference: 'Tài liệu mẫu, trang 1', guidanceText: 'Nội dung hướng dẫn trong job đã hoàn tất.' }
    const withGuides = render(pendingReview, undefined, undefined, undefined, completedJob(batch.sourceRevision, [guide]))
    assert.match(withGuides, /Hướng dẫn tham khảo/)
    assert.match(withGuides, /Cháy nắng/)
    assert.match(withGuides, /Nội dung hướng dẫn trong job đã hoàn tất/)
    assert.match(withGuides, /Nguồn cho Manager · Tài liệu mẫu, trang 1/)
    assert.doesNotMatch(render(pendingReview, undefined, undefined, undefined, completedJob(batch.sourceRevision, null)), /Hướng dẫn tham khảo/)
    assert.match(combo, /Duyệt phát hiện, vùng bệnh và mục chặn/)
    assert.match(combo, /Bản đồ và ảnh minh chứng/)
    assert.match(combo, /Trụ khảo sát \(1234\)/)
    assert.match(combo, /Điểm cần đối chiếu \(1\)/)
    assert.doesNotMatch(combo, /Đang tải ảnh minh chứng/)
    assert.match(combo, /Chọn mục trên bản đồ/)
    assert.match(combo, /Thán thư/)
    assert.match(combo, /82%/)
    assert.match(combo, /SPRAY-A/) // chỉ một hướng dẫn: chọn sẵn
    assert.match(combo, /Ngoài ranh giới — Bắt buộc loại khi duyệt/)
    // Điểm ngoài ranh tự loại ngay trong bản nháp: một ô duy nhất cho cả hai mục chặn của phát hiện, không còn nhóm chờ xử lý.
    assert.match(combo, /Mục cần xử lý \(0\/1 nhóm\)/)
    assert.match(combo, /Ngoài ranh giới · Phát hiện cần xem lại/)
    assert.doesNotMatch(combo, /aria-label="Quyết định phát hiện f1"|aria-label="Xử lý mục chặn /)
    assert.doesNotMatch(combo, /Chọn tất cả|Loại phát hiện đã chọn/)
    assert.equal((combo.match(/Mở trên bản đồ/g) ?? []).length, 3) // phát hiện, vùng và mục chặn
    assert.ok(combo.indexOf('Bản đồ và ảnh minh chứng') < combo.indexOf('Danh sách phát hiện'))
    assert.doesNotMatch(combo, /Còn mục chặn chưa xử lý/)
    assert.match(combo, /Không ghi nhận nghi bệnh trong phạm vi khảo sát/)
    assert.match(combo, /Bằng chứng kết luận không ghi nhận nghi bệnh/)
    assert.match(combo, /có phát hiện đã bị loại/)
    assert.match(combo, /Kết quả sơ bộ, không thay thế chẩn đoán/)
    assert.match(combo, /Phân tích lại ảnh chuyến bay bệnh/)
    assert.match(combo, /<span>Nhận diện lại<\/span>/)
    assert.doesNotMatch(combo, /Gửi kết quả sơ bộ sang đơn khảo sát/)
    assert.match(combo, /Cần duyệt phát hiện, vùng bệnh và mục chặn trước khi chốt/)
    assert.match(combo, /<button[^>]*disabled[^>]*><span>Gửi kết quả duyệt<\/span><\/button>/)
    const inspectorClient = new QueryClient()
    clients.push(inspectorClient)
    const boundary = { type: 'Polygon', coordinates: [[[106, 10.3], [106.2, 10.3], [106.2, 10.5], [106, 10.5], [106, 10.3]]] }
    inspectorClient.setQueryData(['combo-review-map-version', pendingReview.tenantId, pendingReview.farmId, pendingReview.farmBaseMapVersionId], {
      farmBoundaryVersionId: pendingReview.farmBoundaryVersionId, boundaryGeoJson: JSON.stringify(boundary), plants: [], previewUrl: null,
    })
    const renderInspector = review => renderToStaticMarkup(h(QueryClientProvider, { client: inspectorClient },
      h(ComboReviewVisuals, {
        token: 'test-token', review, batch: review.comboPendingBatch, draft: initialComboReviewDraft(review),
        blockers: blockerItems(review.comboPendingBatch), disabled: false, selection: { kind: 'boundary', id: 'f1' },
        onSelect() {}, onFindingChange() {}, onZoneChange() {}, onBlockerChange() {},
      })))
    const snapTarget = { plantProfileId: 'p1', mappingCandidateId: 'c1', sourceCandidateId: 's1', longitude: 106.1, latitude: 10.4, row: 1, column: 2 }
    const outsideInspector = renderInspector({ ...pendingReview, comboSnapTargets: [snapTarget] })
    assert.match(outsideInspector, /Ngoài ranh giới — Bắt buộc loại khi duyệt/)
    assert.match(outsideInspector, /aria-label="Lý do loại phát hiện"/)
    assert.doesNotMatch(outsideInspector, /aria-label="Quyết định phát hiện đang chọn"|aria-label="Xử lý |Gắn vào trụ \(SNAP\)/)
    const nearReview = { ...pendingReview, comboSnapTargets: [snapTarget], comboPendingBatch: { ...batch, diseaseZones: [],
      blockingReasons: ['BOUNDARY_EXCEPTION:f1:NEEDS_REVIEW'], boundaryExceptions: [{ ...batch.boundaryExceptions[0], boundaryClassification: 'NEEDS_REVIEW' }] } }
    assert.match(renderInspector(nearReview), /aria-label="Gắn vào trụ \(SNAP\)"/)
    const beyondBoundary = { ...nearReview, comboPendingBatch: { ...nearReview.comboPendingBatch, findings: [{ ...batch.findings[0], longitude: 106.3 }] } }
    assert.doesNotMatch(renderInspector(beyondBoundary), /aria-label="Gắn vào trụ \(SNAP\)"/)

    // Trụ có nhiều loại bệnh: hiện danh sách từng bệnh + nút Chấp nhận / Loại bệnh riêng cho từng bệnh trên trụ.
    const poleClient = new QueryClient()
    clients.push(poleClient)
    poleClient.setQueryData(['combo-review-map-version', pendingReview.tenantId, pendingReview.farmId, pendingReview.farmBaseMapVersionId], {
      farmBoundaryVersionId: pendingReview.farmBoundaryVersionId, boundaryGeoJson: JSON.stringify(boundary), previewUrl: null,
      plants: [{ plantId: 'plant-1', mappingCandidateId: 'cand-1', row: 2, col: 2, lat: 10.4, lon: 106.1, lifecycleStatus: 'ACTIVE' }],
    })
    const poleBatch = {
      ...batch, blockingCount: 0, blockingReasons: [], boundaryExceptions: [], diseaseZones: [],
      findings: [
        { ...batch.findings[0], findingId: 'pf1', mappingCandidateId: 'cand-1', suspectedClassCode: 'SOFT_ROT', confidence: 0.78,
          evidenceMediaIds: ['m-src', 'm-ann', 'm-crop'],
          evidenceMedia: [{ mediaAssetId: 'm-src', role: 'source_image' }, { mediaAssetId: 'm-ann', role: 'annotated_image' }, { mediaAssetId: 'm-crop', role: 'crop_image' }] },
        { ...batch.findings[0], findingId: 'pf1b', mappingCandidateId: 'cand-1', suspectedClassCode: 'SOFT_ROT', confidence: 0.55 },
        { ...batch.findings[0], findingId: 'pf2', mappingCandidateId: 'cand-1', suspectedClassCode: 'SUNBURN', confidence: 0.64 },
      ],
    }
    const poleReview = { ...pendingReview, comboPendingBatch: poleBatch }
    const poleDraft = initialComboReviewDraft(poleReview)
    poleDraft.findings.pf1b = { ...poleDraft.findings.pf1b, decision: 'Exclude' }
    poleDraft.findings.pf2 = { ...poleDraft.findings.pf2, decision: 'Exclude' }
    const poleInspector = renderToStaticMarkup(h(QueryClientProvider, { client: poleClient },
      h(ComboReviewVisuals, {
        token: 'test-token', review: poleReview, batch: poleBatch, draft: poleDraft,
        blockers: [], disabled: false, selection: { kind: 'finding', id: 'pf1' },
        onSelect() {}, onFindingChange() {}, onZoneChange() {}, onBlockerChange() {}, onFindingHandlingChange() {},
      })))
    assert.match(poleInspector, /Trụ hàng 2, cột 2/)
    assert.match(poleInspector, /1 loại bệnh \(1\/3\)/)
    assert.match(poleInspector, /Giữ tất cả bệnh Thối mềm trên trụ hàng 2, cột 2/)
    assert.match(poleInspector, /Loại bệnh Thối mềm trên trụ hàng 2, cột 2/)
    assert.match(poleInspector, /Chấp nhận bệnh Cháy nắng trên trụ hàng 2, cột 2/)
    assert.match(poleInspector, /aria-label="Mục trước"/)
    assert.match(poleInspector, /aria-label="Mục tiếp theo"/)
    assert.match(poleInspector, /Khoanh vùng · 2\/3/)
    assert.match(poleInspector, /role="group" aria-label="Quyết định phát hiện đang chọn"/)
    assert.match(poleInspector, /không loại trụ khỏi khảo sát/)
    const allExcludedDraft = { ...poleDraft, findings: {
      pf1: { ...poleDraft.findings.pf1, decision: 'Exclude' },
      pf1b: { ...poleDraft.findings.pf1b, decision: 'Exclude' },
      pf2: { ...poleDraft.findings.pf2, decision: 'Exclude' },
    } }
    const clearedInspector = renderToStaticMarkup(h(QueryClientProvider, { client: poleClient },
      h(ComboReviewVisuals, {
        token: 'test-token', review: poleReview, batch: poleBatch, draft: allExcludedDraft,
        blockers: [], disabled: false, selection: { kind: 'finding', id: 'pf1' },
        onSelect() {}, onFindingChange() {}, onZoneChange() {}, onBlockerChange() {}, onFindingHandlingChange() {},
      })))
    assert.match(clearedInspector, /Không ghi nhận bệnh/)
    const newer = render(pendingReview, undefined, undefined, undefined, completedJob(batch.sourceRevision + 1))
    assert.match(newer, /<button(?:(?!disabled)[^>])*><span>Gửi kết quả sơ bộ sang đơn khảo sát<\/span><\/button>/)
    const closed = render({ ...pendingReview, captureAttemptStatus: 'ACCEPTED' })
    assert.doesNotMatch(closed, /Phân tích lại ảnh chuyến bay bệnh/)
    const processedReview = { ...pendingReview, currentComboReview: { reviewRevisionId: 'review-1', revisionNumber: 1,
      outcome: 'Approved', reviewedAt: batch.importedAt, unresolvedBlockersCount: 0, findingDecisions: [], zoneDecisions: [],
      blockerResolutions: [
        { sourceType: 'BOUNDARY_EXCEPTION', sourceId: 'f1', reasonCode: 'OUT_OF_BOUNDARY', resolution: 'Excluded', reason: 'Ngoài vườn' },
        { sourceType: 'FINDING_UNCERTAINTY', sourceId: 'f1', reasonCode: 'REQUIRES_REVIEW', resolution: 'Excluded', reason: 'Ngoài vườn' },
      ],
    } }
    assert.doesNotMatch(render(processedReview), /Chọn tất cả|Loại phát hiện đã chọn/)

    const frozen = render({ ...mapReview, orderStatus: 'AWAITING_SETTLEMENT', captureAttemptStatus: 'ACCEPTED', currentApprovedResultRevisionId: 'r1', currentApprovedResultFingerprint: fp('d') }, {
      orderId: 'order', invoiceRevisionNumber: 1, verifiedBillablePoleCount: 1234, pricePerPole: 100,
      currency: 'VND', totalAmount: 123400, validAllocatedDepositNet: 20000, confirmedNetReceipts: 20000,
      dueAmount: 103400, overpaymentAmount: 0, hasOpenReconciliation: false,
    })
    assert.match(frozen, /Đã chốt kết quả nội bộ/)
    assert.match(frozen, /Hóa đơn khảo sát/)
    assert.match(frozen, /Còn phải trả/)
    assert.match(frozen, /103\.400/)
    assert.doesNotMatch(frozen, /<span>Chốt kết quả nội bộ<\/span>/)
    for (const client of clients) client.clear()
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage)
    else delete globalThis.sessionStorage
    await server.close()
  }
})
