import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Checkbox, Form, Input, Modal, Radio, Select, Space, Table, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { StatusNote } from '../../components/StatusNote'
import { useAuth } from '../auth/AuthContext'
import { PlantHealthProcessingPanel } from '../missions/PlantHealthProcessingPanel'
import { getMapVersion } from '../baseMaps/api'
import { mapBoundary } from '../baseMaps/workflow'
import { ComboReviewVisuals, selectionForComboBlocker, type ComboReviewSelection } from './ComboReviewVisuals'
import { ManagerInvoicePanel } from './ManagerInvoicePanel'
import { getAssignedOrder } from './orderApi'
import { ownerGuid } from './ownerOrderWorkflow'
import { orderStatusLabels } from './orderWorkflow'
import {
  acceptNearBoundaryGroups, blockerItems, blockerResolutionLabels, canAcceptNearBoundaryGroup, canExcludeComboGroup, comboBlockerDecision, comboBlockerGroups, comboBlockerLabel,
  comboFindingHandling, comboFindingHandlingOptions, comboFindingLabel, comboReviewBody, comboReviewPlantLinks, comboReviewProblems, comboZoneDecisionOptions, comboZoneName,
  defaultFreezeDecision, enforceOutsideComboExclusions, excludeComboGroups, findingDecisionLabels, freezeBlocker,
  freezeDecisionLabels, freezeResultBody, initialComboReviewDraft, isCombo, isDerivedComboBlocker, isFrozen, isStaleReviewError, outcomeLabels,
  outsideComboFindingIds, outsideComboFindingLabel, setComboFindingHandling,
  type BlockerItem, type ComboBlockerGroup, type ComboReviewDraft, type ComboReviewProblem,
} from './resultReviewWorkflow'
import { freezeResultReview, getCaptureAttempts, getResultReview, recordComboReview } from './v3Api'
import type { ComboBlockerResolutionValue, ComboFindingDecisionValue, ComboPendingFinding, ComboPendingZone, ComboZoneDecisionValue, FreezeResult, FreezeResultReviewDecision, ResultReview } from './v3Types'
import { captureAttemptStatusLabels, isActiveCaptureAttempt, v3OperationFor, v3ServiceKind, type V3Operation } from './v3Workflow'
import { dateTime, workflowError } from './workflow'

function MutationError({ error, reload }: { error: Error | null; reload: () => void }) {
  if (!error) return null
  return <Alert className="workflow-notice" showIcon type="error" title={workflowError(error)}
    description={<>{error instanceof ApiError ? <p>Mã lỗi: <code>{error.code ?? `HTTP ${error.status}`}</code>{error.traceId ? <> · Mã tra cứu: <code>{error.traceId}</code></> : null}</p> : null}
      {isStaleReviewError(error) ? <Button onClick={reload}>Tải lại dữ liệu duyệt</Button> : null}</>} />
}

// BE xác nhận viền vùng nằm ngoài ranh vườn (ST_Covers). detail có sourceProposalId: mở đúng vùng nếu khớp batch, draft giữ nguyên để sửa.
function ZoneBoundaryError({ error, zones, open }: { error: ApiError; zones: ComboPendingZone[]; open: (zoneId: string) => void }) {
  const zone = zones.find(item => error.message.toLowerCase().includes(item.sourceProposalId.toLowerCase()))
  const name = zone ? comboZoneName({ diseaseZones: zones }, zone) : null
  return <Alert className="workflow-notice" showIcon type="error"
    title={name ? `Máy chủ xác nhận viền vùng ${name} nằm ngoài ranh vườn` : 'Máy chủ xác nhận có viền vùng nằm ngoài ranh vườn'}
    description={<>
      <p>Bản nháp được giữ nguyên. Chỉnh viền bằng tay, đổi thành viên rồi vẽ lại viền, hoặc từ chối vùng, sau đó gửi lại.</p>
      <p>Mã lỗi: <code>{error.code}</code>{error.traceId ? <> · Mã tra cứu: <code>{error.traceId}</code></> : null}</p>
      {zone ? <Button size="small" onClick={() => open(zone.sourceProposalId)}>Mở vùng {name}</Button> : null}
    </>} />
}

function ProblemList({ problems, openZone }: { problems: ComboReviewProblem[]; openZone: (zoneId: string) => void }) {
  return <ul>{problems.map(problem => <li key={problem.key}>{problem.message}
    {problem.sourceProposalId ? <> <Button type="link" size="small" onClick={() => openZone(problem.sourceProposalId!)}>Mở vùng</Button></> : null}</li>)}</ul>
}

// G7 — trang duyệt kết quả V3 cho Manager. MAP: xem số trụ đã xác minh rồi chốt. COMBO: duyệt toàn bộ phát hiện, vùng bệnh
// và mục chặn, rồi chốt. Chốt nội bộ chưa phát hành cho Owner (phát hành là bước riêng, G11).
export function ManagerResultReviewPage() {
  const token = useAuth().session!.accessToken
  const { orderId = '' } = useParams()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['result-review', orderId], queryFn: ({ signal }) => getResultReview(token, orderId, signal), retry: false, refetchOnWindowFocus: false })
  const [frozen, setFrozen] = useState<FreezeResult | null>(null)
  const checkingHandoff = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const back = <Link className="back-link" to={`/manager/orders/${encodeURIComponent(orderId)}`}><ArrowLeftOutlined /> Về đơn khảo sát</Link>
  async function reload() {
    await Promise.all([client.invalidateQueries({ queryKey: ['result-review', orderId] }), client.invalidateQueries({ queryKey: ['manager-order-context', orderId] }), client.invalidateQueries({ queryKey: ['capture-attempts', orderId] })])
  }
  async function checkComboHandoff(afterSourceRevision = 0) {
    if (checkingHandoff.current) return
    checkingHandoff.current = true
    try {
      for (const delay of [0, 1000, 2000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay))
        if (!mounted.current) return
        const result = await query.refetch()
        if (result.isError || (result.data?.comboPendingBatch?.sourceRevision ?? 0) > afterSourceRevision) return
      }
    } finally {
      checkingHandoff.current = false
    }
  }
  if (query.isPending) return <>{back}<CommonState type="loading" title="Đang tải dữ liệu duyệt" /></>
  if (query.isError) return <>{back}<CommonState type="error" description={workflowError(query.error)} retry={() => query.refetch()} /></>
  const review = query.data
  if (review === null) return <>{back}<PendingComboAnalysis token={token} orderId={orderId} reload={reload} checkHandoff={checkComboHandoff} /></>
  const combo = isCombo(review)
  return <>
    {back}
    <section className="resource-page-heading"><div><span className="page-kicker">Duyệt kết quả khảo sát</span><h1>{combo ? 'Bản đồ & sàng lọc bệnh' : 'Bản đồ & đếm trụ'}</h1><p>{orderStatusLabels[review.orderStatus.toUpperCase()] ?? review.orderStatus}</p></div>
      <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { void reload() }}>Tải lại</Button>
    </section>
    <section className="resource-panel">
      <dl className="detail-list">
        <div><dt>Số trụ đã xác minh</dt><dd><strong>{review.verifiedBillablePoleCount.toLocaleString('vi-VN')} trụ</strong> (phiên bản {review.countSnapshotRevision})</dd></div>
        <div><dt>Lần bay</dt><dd>{captureAttemptStatusLabels[review.captureAttemptStatus.toUpperCase() as keyof typeof captureAttemptStatusLabels] ?? review.captureAttemptStatus}</dd></div>
        <div><dt>Loại bản đồ</dt><dd>{review.mappingKind === 'FirstBaseline' ? 'Bản đồ nền lần đầu' : review.mappingKind === 'FollowUp' ? 'Bản đồ khảo sát lại' : review.mappingKind}</dd></div>
        <div><dt>Kết quả nội bộ</dt><dd>{isFrozen(review) ? <Tag color="success">Đã chốt</Tag> : <Tag>Chưa chốt</Tag>}</dd></div>
      </dl>
      {isFrozen(review) || frozen ? <StatusNote tone="success" title="Đã chốt kết quả nội bộ"
        description={<>{frozen ? `Chốt lúc ${dateTime(frozen.frozenAt)} · ${frozen.verifiedBillablePoleCount.toLocaleString('vi-VN')} trụ · ${frozen.healthAssessmentStatus}. ` : ''}Sau khi chốt hóa đơn, chủ vườn có thể kiểm tra số tiền còn lại.</>} /> : null}
    </section>
    {combo ? <ComboReviewSection key={`${review.comboPendingBatch?.batchId}:${review.currentComboReview?.reviewRevisionId}`} token={token} review={review} reload={reload} checkHandoff={checkComboHandoff} /> : null}
    {isFrozen(review) ? <ManagerInvoicePanel key={review.orderId} token={token} review={review} refreshing={query.isFetching} reload={reload} /> : null}
    {!isFrozen(review) && !frozen ? <FreezeSection key={review.expectedFreezeTokens.expectedComboReviewRevisionId ?? review.verifiedPoleCountSnapshotId} token={token} review={review} reload={reload} done={async result => { setFrozen(result); await reload() }} /> : null}
  </>
}

function PendingComboAnalysis({ token, orderId, reload, checkHandoff }: { token: string; orderId: string; reload: () => Promise<void>; checkHandoff: () => Promise<void> }) {
  const order = useQuery({
    queryKey: ['manager-order-context', orderId],
    queryFn: ({ signal }) => getAssignedOrder(token, orderId, signal),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const attempts = useQuery({
    queryKey: ['capture-attempts', orderId],
    queryFn: ({ signal }) => getCaptureAttempts(token, orderId, signal),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  if (order.isError || attempts.isError) {
    return <CommonState type="error" description={workflowError(order.error ?? attempts.error)} retry={reload} />
  }
  if (order.isPending || attempts.isPending) return <CommonState type="loading" title="Đang tải lần bay gói kết hợp" />

  const processingAttempts = attempts.data.filter(attempt => attempt.status === 'PROCESSING')
  const attempt = processingAttempts.length === 1 ? processingAttempts[0] : undefined
  const missionId = attempt?.missionId
  const assigned = order.data
  const isAssignedCombo = assigned?.surveyOrderId === orderId && v3ServiceKind(assigned.surveyServiceCode) === 'COMBO'
  const replacement = isAssignedCombo && ['AWAITING_CAPTURE_UPLOAD', 'AWAITING_INPUT_REVIEW'].includes(assigned.status)
    ? attempts.data.findLast(item => item.mappingSourceAttemptId && ['AWAITING_UPLOAD', 'UPLOADED'].includes(item.status) &&
      item.history?.some(transition => transition.action === 'ReopenApprovedUpload')) : undefined
  if (replacement?.missionId && assigned && ownerGuid(assigned.farmId) && ownerGuid(replacement.missionId)) {
    return <StatusNote tone="waiting" title="Chờ bộ dữ liệu thay thế của chuyến bay bệnh"
      description="Hoàn tất tải ảnh, nhập nhật ký bay và duyệt bộ dữ liệu thay thế trước khi chạy nhận diện."
      extra={<Link to={`/manager/farms/${encodeURIComponent(assigned.farmId)}/missions/${encodeURIComponent(replacement.missionId)}?orderId=${encodeURIComponent(orderId)}`}>Mở nhiệm vụ bay bệnh</Link>} />
  }
  const orderPath = `/manager/orders/${encodeURIComponent(orderId)}`
  const diseaseAttempts = attempts.data.filter(item => item.mappingSourceAttemptId)
  if (isAssignedCombo && !attempt?.mappingSourceAttemptId && (assigned.requiresBaselineMapping || diseaseAttempts.length > 0)) {
    const diseaseMissionId = diseaseAttempts.findLast(isActiveCaptureAttempt)?.missionId
    const missionPath = ownerGuid(assigned.farmId) && diseaseMissionId && ownerGuid(diseaseMissionId)
      ? `/manager/farms/${encodeURIComponent(assigned.farmId)}/missions/${encodeURIComponent(diseaseMissionId)}?orderId=${encodeURIComponent(orderId)}`
      : null
    return <StatusNote tone="waiting" title={diseaseAttempts.length ? 'Chờ duyệt dữ liệu chuyến bay bệnh' : 'Cần tạo chuyến bay bệnh'}
      description={diseaseAttempts.length ? 'Hoàn tất chuyến bay bệnh, tải ảnh và duyệt bộ dữ liệu trên nhiệm vụ của chuyến đó.' : 'Dùng bản đồ đã duyệt để tạo chuyến bay bệnh từ trang đơn khảo sát.'}
      extra={missionPath ? <Link to={missionPath}>Mở nhiệm vụ bay bệnh</Link> : <Link to={orderPath}>Mở đơn khảo sát</Link>} />
  }
  if (!assigned || !isAssignedCombo || assigned.status !== 'PROCESSING' || !ownerGuid(assigned.farmId) || !missionId || !ownerGuid(missionId)) {
    return <Alert className="workflow-notice" showIcon type="warning" title="Chưa xác định được nhiệm vụ để nhận diện bệnh"
      description="Kiểm tra lại đơn bản đồ & sàng lọc bệnh và lần bay đang xử lý trong trang đơn khảo sát." />
  }
  const inputReopenedAt = attempt?.history?.findLast(transition => transition.action === 'ReopenApprovedUpload')?.createdAt
  return <>
    {!assigned.requiresBaselineMapping && !attempt?.mappingSourceAttemptId ? <StatusNote
      title="Cần tải bộ ảnh soi bệnh riêng?"
      description="Sau khi duyệt bản đồ của đơn này, tạo chuyến bay bệnh và tải ảnh có GPS trên nhiệm vụ mới."
      extra={<Link to={orderPath}>Mở đơn khảo sát</Link>} /> : null}
    <PlantHealthProcessingPanel key={`${missionId}:${inputReopenedAt ?? ''}`} token={token} farmId={assigned.farmId} missionId={missionId}
      surveyOrderId={orderId} disabled={false} onComboHandoff={checkHandoff} inputReopenedAt={inputReopenedAt} />
  </>
}

function ComboReviewSection({ token, review, reload, checkHandoff }: { token: string; review: ResultReview; reload: () => Promise<void>; checkHandoff: (afterSourceRevision?: number) => Promise<void> }) {
  const batch = review.comboPendingBatch
  const [draft, setDraft] = useState<ComboReviewDraft | null>(() => batch ? initialComboReviewDraft(review) : null)
  const [selection, setSelection] = useState<ComboReviewSelection>({ kind: 'finding', id: null })
  const [selectedGroups, setSelectedGroups] = useState<string[]>([])
  const [bulkReason, setBulkReason] = useState<string | null>(null)
  const [bulkAction, setBulkAction] = useState<'exclude' | 'accept'>('exclude')
  const [groupFilter, setGroupFilter] = useState<'all' | 'pending' | 'outside' | 'near'>('all')
  // Dùng chung cache với bản đồ trong ComboReviewVisuals để lấy ranh vườn, kiểm tra vùng tràn ranh trước khi gửi.
  const mapVersionId = batch?.farmBaseMapVersionId ?? review.farmBaseMapVersionId
  const mapQuery = useQuery({
    queryKey: ['combo-review-map-version', review.tenantId, review.farmId, mapVersionId],
    queryFn: ({ signal }) => getMapVersion(token, review.farmId, mapVersionId, signal),
    enabled: Boolean(batch && mapVersionId), retry: false,
  })
  const captureBoundaryId = batch?.farmBoundaryVersionId ?? review.farmBoundaryVersionId
  const farmBoundary = mapQuery.data?.farmBoundaryVersionId && captureBoundaryId
    && mapQuery.data.farmBoundaryVersionId.toLowerCase() === captureBoundaryId.toLowerCase()
    ? mapBoundary(mapQuery.data.boundaryGeoJson) : null
  // Cùng cách ghép phát hiện ↔ trụ như bản đồ (ComboReviewVisuals), để bảng hiện hàng/cột của trụ (kể cả trụ đã gắn lại trong bản nháp).
  const plantLinks = batch && draft ? comboReviewPlantLinks(batch, mapQuery.data?.plants ?? [], draft.findings, review.comboSnapTargets ?? []) : null
  const mapAnchor = useRef<HTMLDivElement>(null)
  const operation = useRef<V3Operation | null>(null)
  useEffect(() => { operation.current = null }, [review.orderVersion])
  const mutation = useMutation({ retry: false, mutationFn: async () => {
    const body = comboReviewBody(review, draft!, farmBoundary)
    operation.current = await v3OperationFor(operation.current, body)
    return recordComboReview(token, review.orderId, { ...body, operationId: operation.current.operationId })
  }, onSuccess: async () => { await reload() } })
  if (!batch) {
    if (!isFrozen(review) && review.orderStatus.toUpperCase() === 'PROCESSING' && review.captureAttemptStatus.toUpperCase() === 'PROCESSING') {
      if (review.mappingKind === 'FirstBaseline') return <PendingComboAnalysis token={token} orderId={review.orderId} reload={reload} checkHandoff={checkHandoff} />
      return <PlantHealthProcessingPanel key={review.missionId} token={token} farmId={review.farmId} missionId={review.missionId}
        surveyOrderId={review.orderId} disabled={false} onComboHandoff={checkHandoff} />
    }
    return <StatusNote tone="waiting" title="Chưa có kết quả phân tích sàng lọc bệnh"
      description="Nhận diện bệnh sẽ mở khi đơn và lần bay ở bước xử lý kết quả." />
  }
  if (!draft) return null
  const editable = !isFrozen(review) && review.orderStatus.toUpperCase() === 'PROCESSING'
  const problems = comboReviewProblems(review, draft, farmBoundary)
  const blockers = blockerItems(batch)
  const outsideIds = outsideComboFindingIds(batch, blockers)
  const zoneProblems = (zoneId: string) => problems.filter(problem => problem.sourceProposalId === zoneId)
  const zoneBoundaryError = mutation.error instanceof ApiError && mutation.error.code === 'ComboReview.ZoneOutOfBoundary' ? mutation.error : null
  const accepted = batch.findings.filter(finding => draft.findings[finding.findingId]?.decision === 'Accept').length
  const setFinding = (id: string, change: Partial<ComboReviewDraft['findings'][string]>) => setDraft(value => {
    if (!value) return value
    const previous = value.findings[id]
    if (outsideIds.has(id.toLowerCase())) {
      if (change.reason === undefined) return value
      return enforceOutsideComboExclusions(batch, { ...value, findings: { ...value.findings, [id]: { ...previous, reason: change.reason } } })
    }
    const next = { ...previous, ...change }
    if (next.decision === 'Exclude') next.reviewedPlantProfileId = null
    if (previous.autoSnapped && next.reviewedPlantProfileId !== previous.reviewedPlantProfileId) {
      next.autoSnapped = false
      if (change.reason === undefined) next.reason = ''
    }
    return { ...value, findings: { ...value.findings, [id]: next } }
  })
  const setZone = (id: string, change: Partial<ComboReviewDraft['zones'][string]>) => setDraft(value => value && ({ ...value, zones: { ...value.zones, [id]: { ...value.zones[id], ...change } } }))
  const setHandling = (findingId: string, items: BlockerItem[], change: { resolution?: ComboBlockerResolutionValue; reason?: string }) =>
    setDraft(value => value && setComboFindingHandling(batch, value, findingId, items, change))
  const setBlockers = (keys: string[], change: Partial<ComboReviewDraft['blockers'][string]>) => setDraft(value => {
    if (!value) return value
    const blockers = { ...value.blockers }
    for (const key of keys) blockers[key] = { ...blockers[key], ...change }
    return enforceOutsideComboExclusions(batch, { ...value, blockers })
  })
  const current = review.currentComboReview
  const disabled = !editable || mutation.isPending
  const groups = comboBlockerGroups(batch, blockers)
  const groupPending = (group: ComboBlockerGroup) => group.items.some(item => {
    const decision = comboBlockerDecision(draft, item)
    // Giải trình để trống sẽ lấy lý do duyệt chung khi gửi, nên nhóm chỉ còn chờ khi chưa chọn cách xử lý.
    return !decision || decision.resolution === 'Unresolved'
  })
  const pendingGroups = groups.filter(groupPending).length
  const visibleGroups = groupFilter === 'all' ? groups : groups.filter(group => groupFilter === 'pending' ? groupPending(group)
    : groupFilter === 'outside' ? group.items.some(item => outsideIds.has(item.sourceId.toLowerCase()))
    : group.items.some(item => ['BOUNDARY_EXCEPTION', 'FINDING_SPATIAL'].includes(item.sourceType) && item.reasonCode === 'NEEDS_REVIEW'))
  const eligible = visibleGroups.filter(group => canExcludeComboGroup(draft, group))
  const selected = eligible.filter(group => selectedGroups.includes(group.key))
  const allSelected = eligible.length > 0 && selected.length === eligible.length
  const canAcceptSelected = selected.length > 0 && selected.every(group => canAcceptNearBoundaryGroup(draft, group))
  const locate = (next: ComboReviewSelection) => {
    setSelection(next)
    mapAnchor.current?.scrollIntoView({ block: 'start' })
  }
  return <section className="resource-panel workflow-section" aria-label="Duyệt sàng lọc bệnh">
    <div className="resource-panel-heading"><div><strong>Duyệt phát hiện, vùng bệnh và mục chặn</strong><span>Lần phân tích {batch.sourceRevision} · Kết quả sàng lọc sơ bộ</span></div></div>
    <Space wrap className="workflow-toolbar">
      <Tag>Giữ trong lần duyệt: {accepted}/{batch.findings.length} phát hiện</Tag>
      <Tag color={pendingGroups ? 'warning' : 'success'}>Nhóm cần xử lý: {pendingGroups}/{groups.length}</Tag>
    </Space>
    {batch.limitationNotice ? <Alert className="workflow-notice" showIcon type="info" title="Giới hạn của kết quả" description={batch.limitationNotice} /> : null}
    {current ? (() => {
      const title = `Lần duyệt ${current.revisionNumber}: ${outcomeLabels[current.outcome as keyof typeof outcomeLabels] ?? current.outcome}`
      const description = `${dateTime(current.reviewedAt)} · Chấp nhận ${current.acceptedFindingsCount}/${current.findingsCount} phát hiện · Duyệt ${current.approvedZonesCount}/${current.zonesCount} vùng · Còn ${current.unresolvedBlockersCount} mục chặn chưa xử lý.`
      // Duyệt xong, không còn mục chặn → chỉ là trạng thái; còn mục chặn → cần xử lý nên giữ Alert warning.
      return current.outcome === 'Approved' && current.unresolvedBlockersCount === 0
        ? <StatusNote tone="success" title={title} description={description} />
        : <Alert className="workflow-notice" showIcon type="warning" title={title} description={description} />
    })() : null}

    {editable && review.captureAttemptStatus.toUpperCase() === 'PROCESSING' ? <details className="combo-review-list">
      <summary>Phân tích lại ảnh chuyến bay bệnh</summary>
      <p className="form-hint">Dùng lại bộ ảnh đã duyệt. Sau khi gửi và máy chủ nhập lần phân tích mới, hãy duyệt kết quả mới.</p>
      <PlantHealthProcessingPanel key={review.missionId} token={token} farmId={review.farmId} missionId={review.missionId}
        surveyOrderId={review.orderId} disabled={mutation.isPending} importedSourceRevision={batch.sourceRevision} onComboHandoff={() => checkHandoff(batch.sourceRevision)} />
    </details> : null}

    <div ref={mapAnchor} className="combo-review-map-anchor">
      <ComboReviewVisuals token={token} review={review} batch={batch} draft={draft} blockers={blockers} disabled={disabled}
        selection={selection} onSelect={setSelection} onFindingChange={setFinding} onZoneChange={setZone} onBlockerChange={(key, change) => setBlockers([key], change)} onFindingHandlingChange={setHandling} problems={problems} />
    </div>

    <details className="combo-review-list">
    <summary>Danh sách phát hiện ({batch.findings.length})</summary>
    <Table<ComboPendingFinding> rowKey="findingId" size="small" dataSource={batch.findings} pagination={batch.findings.length > 20 ? { pageSize: 20 } : false} scroll={{ x: 900 }} locale={{ emptyText: 'Không có phát hiện nghi bệnh.' }} columns={[
      { title: 'Trụ', render: (_, item) => {
        const plant = plantLinks?.plantByFinding.get(item.findingId)
        if (plant) return <strong className="combo-finding-plant">Hàng {plant.row} · Cột {plant.col}</strong>
        return mapQuery.isLoading ? 'Đang tải…' : <Tag bordered={false}>Chưa gắn trụ</Tag>
      } },
      { title: 'Nhãn AI', render: (_, item) => <><strong>{comboFindingLabel(item.suspectedClassCode)}</strong>{item.uncertainty === 'REQUIRES_REVIEW' ? <div className="form-hint">Cần xem lại</div> : null}</> },
      { title: 'Độ tin cậy', render: (_, item) => `${Math.round(item.confidence * 100)}%` },
      { title: 'Vị trí', render: (_, item) => `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}` },
      { title: 'Bản đồ', render: (_, item) => <Button size="small" onClick={() => locate({ kind: 'finding', id: item.findingId })}>Mở trên bản đồ</Button> },
      { title: 'Quyết định', render: (_, item) => outsideIds.has(item.findingId.toLowerCase())
        ? <Tag color="error">{outsideComboFindingLabel}</Tag>
        : <Select aria-label={`Quyết định phát hiện ${item.findingId}`} disabled={disabled} value={draft.findings[item.findingId]?.decision} onChange={(decision: ComboFindingDecisionValue) => setFinding(item.findingId, { decision })} options={Object.entries(findingDecisionLabels).map(([value, label]) => ({ value, label }))} style={{ minWidth: 120 }} /> },
      { title: 'Lý do loại hoặc gắn lại trụ', render: (_, item) => <Input disabled={disabled} maxLength={500} value={draft.findings[item.findingId]?.reason} onChange={event => setFinding(item.findingId, { reason: event.target.value })} /> },
    ]} />
    </details>

    <details className="combo-review-list">
    <summary>Danh sách vùng nghi bệnh ({batch.diseaseZones.length})</summary>
    <Table<ComboPendingZone> rowKey="sourceProposalId" size="small" dataSource={batch.diseaseZones} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: 'Không có vùng bệnh đề xuất.' }} columns={[
      { title: 'Vùng', render: (_, zone) => <><strong>{comboZoneName(batch, zone)}</strong><div className="form-hint">{zone.memberships.length} phát hiện trong vùng</div>
        {zoneProblems(zone.sourceProposalId).map(problem => <div key={problem.key} className="form-hint" style={{ color: 'var(--ant-color-error, #b42318)' }}>{problem.message}</div>)}</> },
      { title: 'Bản đồ', render: (_, zone) => <Button size="small" onClick={() => locate({ kind: 'zone', id: zone.sourceProposalId })}>Mở trên bản đồ</Button> },
      { title: 'Quyết định', render: (_, zone) => {
        const options = comboZoneDecisionOptions(zone, draft, farmBoundary)
        const decision = draft.zones[zone.sourceProposalId]?.decision
        return <Select aria-label={`Quyết định vùng ${zone.sourceProposalId}`} disabled={disabled}
          value={options.some(option => option.value === decision) ? decision : undefined} placeholder="Chỉnh hoặc từ chối"
          onChange={(decision: ComboZoneDecisionValue) => { setZone(zone.sourceProposalId, { decision }); if (decision === 'Adjust') locate({ kind: 'zone', id: zone.sourceProposalId }) }}
          options={options} style={{ minWidth: 130 }} />
      } },
      { title: 'Hướng dẫn xử lý', render: (_, zone) => zone.guidanceCandidates.length === 0 ? <span className="form-hint">Không có</span>
        : <Select aria-label={`Hướng dẫn vùng ${zone.sourceProposalId}`} disabled={disabled || draft.zones[zone.sourceProposalId]?.decision === 'Reject'} value={draft.zones[zone.sourceProposalId]?.guidanceId ?? undefined} placeholder="Chọn hướng dẫn" onChange={(guidanceId: string) => setZone(zone.sourceProposalId, { guidanceId })} options={zone.guidanceCandidates.map(candidate => ({ value: candidate.guidanceId, label: `${candidate.code} · v${candidate.versionNumber}` }))} style={{ minWidth: 160 }} /> },
      { title: 'Lý do chỉnh hoặc từ chối', render: (_, zone) => <Input disabled={disabled} maxLength={500} value={draft.zones[zone.sourceProposalId]?.reason} onChange={event => setZone(zone.sourceProposalId, { reason: event.target.value })} /> },
    ]} />
    </details>

    <details className="combo-review-list">
    <summary>Mục cần xử lý ({pendingGroups}/{groups.length} nhóm)</summary>
    <Space wrap className="workflow-toolbar">
      <Select aria-label="Lọc mục cần xử lý" value={groupFilter} onChange={filter => { setGroupFilter(filter); setSelectedGroups([]) }} options={[
        { value: 'all', label: 'Tất cả nhóm' }, { value: 'pending', label: 'Chưa xử lý hoặc thiếu giải trình' },
        { value: 'outside', label: 'Ngoài ranh giới' }, { value: 'near', label: 'Gần ranh giới' },
      ]} />
      {editable && eligible.length ? <>
      <Button disabled={disabled} onClick={() => setSelectedGroups(allSelected ? [] : eligible.map(group => group.key))}>
        {allSelected ? 'Bỏ chọn tất cả' : `Chọn tất cả (${eligible.length})`}
      </Button>
      <Button danger disabled={disabled || !selected.length} onClick={() => { setBulkAction('exclude'); setBulkReason('') }}>Loại phát hiện đã chọn{selected.length ? ` (${selected.length})` : ''}</Button>
      {eligible.some(group => canAcceptNearBoundaryGroup(draft, group)) ? <Button disabled={disabled || !canAcceptSelected}
        onClick={() => { setBulkAction('accept'); setBulkReason('') }}>Chấp nhận điểm sát mép đã chọn</Button> : null}
      </> : null}
    </Space>
    <Table<ComboBlockerGroup> rowKey="key" size="small" dataSource={visibleGroups} pagination={visibleGroups.length > 10 ? { pageSize: 10 } : false} scroll={{ x: 760 }} locale={{ emptyText: 'Không có mục phù hợp.' }}
      rowSelection={editable && eligible.length ? { selectedRowKeys: selected.map(group => group.key), onChange: keys => setSelectedGroups(keys.map(String)),
        hideSelectAll: true, preserveSelectedRowKeys: true, getCheckboxProps: group => ({ disabled: disabled || !canExcludeComboGroup(draft, group) }) } : undefined} columns={[
      { title: 'Mục', render: (_, group) => <Space orientation="vertical" size={4}>
        {group.finding ? <strong>{comboFindingLabel(group.finding.suspectedClassCode)}</strong> : null}
        <span>{group.items.map(item => comboBlockerLabel(item.reasonCode)).join(' · ')}</span>
      </Space> },
      { title: 'Bản đồ', render: (_, group) => {
        const target = selectionForComboBlocker(batch, group.items[0])
        return target ? <Button size="small" onClick={() => locate(target)}>Mở trên bản đồ</Button> : null
      } },
      { title: 'Xử lý và giải trình', render: (_, group) => {
        // Mỗi phát hiện chỉ một ô xử lý; các mục chặn trùng của cùng phát hiện vẫn được gửi đủ 1-1 khi lưu.
        if (group.finding) {
          const findingId = group.finding.findingId
          const handling = comboFindingHandling(batch, draft, findingId, group.items)
          if (handling.locked) return <Tag color="error">{outsideComboFindingLabel}</Tag>
          return <div className="combo-review-fields">
            <Select aria-label={`Xử lý phát hiện ${findingId}`} disabled={disabled} value={handling.resolution}
              onChange={(resolution: ComboBlockerResolutionValue) => setHandling(findingId, group.items, { resolution })}
              options={comboFindingHandlingOptions.map(value => ({ value, label: blockerResolutionLabels[value] }))} />
            {handling.resolution !== 'Unresolved' ? <Input aria-label={`Giải trình phát hiện ${findingId}`} placeholder="Để trống sẽ dùng lý do duyệt chung"
              disabled={disabled} maxLength={500} value={handling.reason} onChange={event => setHandling(findingId, group.items, { reason: event.target.value })} /> : null}
            {handling.snapped ? <Tag>Đã tự động gắn trụ</Tag> : null}
          </div>
        }
        const first = comboBlockerDecision(draft, group.items[0])
        const shared = group.items.every(item => {
          const value = comboBlockerDecision(draft, item)
          return !isDerivedComboBlocker(draft, item) && value?.resolution === first?.resolution && value?.reason === first?.reason
        })
        const selections = shared ? [group.items] : group.items.map(item => [item])
        return <Space orientation="vertical" size={8} style={{ width: '100%' }}>{selections.map(items => {
          const item = items[0]
          const keys = items.map(entry => entry.key)
          const value = comboBlockerDecision(draft, item)
          return <div key={item.key} className="combo-review-fields">
            {shared ? null : <small>{comboBlockerLabel(item.reasonCode)}</small>}
            {isDerivedComboBlocker(draft, item) ? <Tag>Đã tự động gắn trụ</Tag> : <><Select aria-label={`Xử lý mục chặn ${item.key}`} disabled={disabled} value={value?.resolution}
              onChange={(resolution: ComboBlockerResolutionValue) => setBlockers(keys, { resolution })} options={Object.entries(blockerResolutionLabels).map(([value, label]) => ({ value, label }))} />
            {value?.resolution !== 'Unresolved' ? <Input aria-label={`Giải trình ${item.key}`} placeholder="Nhập giải trình" disabled={disabled} maxLength={500}
              value={value?.reason} onChange={event => setBlockers(keys, { reason: event.target.value })} /> : null}</>}
          </div>
        })}</Space>
      } },
    ]} />
    </details>
    {bulkReason !== null ? <Modal open title={bulkAction === 'exclude' ? `Loại ${selected.length} phát hiện khỏi kết quả` : `Chấp nhận ${selected.length} phát hiện sát mép`} okText="Áp dụng" cancelText="Hủy"
      okButtonProps={{ danger: bulkAction === 'exclude', disabled: disabled || !selected.length || !bulkReason.trim() || (bulkAction === 'accept' && !canAcceptSelected) }} onCancel={() => setBulkReason(null)}
      onOk={() => {
        if (disabled || (bulkAction === 'accept' && !canAcceptSelected)) return
        setDraft(value => value && (bulkAction === 'exclude' ? excludeComboGroups(value, selected, bulkReason) : acceptNearBoundaryGroups(value, selected, bulkReason)))
        setSelectedGroups([])
        setBulkReason(null)
      }}>
      <p>{bulkAction === 'exclude' ? 'Chỉ áp dụng cho các phát hiện đã xác minh cần loại.' : 'Chỉ xác nhận sau khi đã đối chiếu các điểm sát mép với ảnh và trụ liên quan.'} Lý do sẽ được ghi cho từng mục liên quan.</p>
      <Input.TextArea aria-label="Lý do xử lý các phát hiện đã chọn" placeholder="Nhập lý do chung" rows={2} maxLength={500} showCount value={bulkReason} onChange={event => setBulkReason(event.target.value)} />
    </Modal> : null}

    {editable ? <Form layout="vertical" className="workflow-section">
      <Form.Item label="Kết luận lần duyệt"><Radio.Group disabled={disabled} value={draft.outcome} onChange={event => setDraft(value => value && ({ ...value, outcome: event.target.value }))} options={Object.entries(outcomeLabels).map(([value, label]) => ({ value, label }))} /></Form.Item>
      {draft.outcome === 'Approved' && accepted === 0 ? <>
        <Form.Item><Checkbox disabled={disabled} checked={draft.confirmNoDiseaseObserved} onChange={event => setDraft(value => value && ({ ...value, confirmNoDiseaseObserved: event.target.checked }))}>Không ghi nhận nghi bệnh trong phạm vi khảo sát</Checkbox></Form.Item>
        {batch.findings.length > 0 ? <Form.Item label="Bằng chứng kết luận không ghi nhận nghi bệnh"><Input disabled={disabled} maxLength={500} value={draft.negativeEvidence} onChange={event => setDraft(value => value && ({ ...value, negativeEvidence: event.target.value }))} /></Form.Item> : null}
      </> : null}
      <Form.Item label="Lý do duyệt" required><Input.TextArea disabled={disabled} rows={2} maxLength={500} showCount value={draft.reviewReason} onChange={event => setDraft(value => value && ({ ...value, reviewReason: event.target.value }))} /></Form.Item>
      {problems.length ? <Alert className="workflow-notice" showIcon type="warning" title="Cần hoàn tất trước khi gửi"
        description={<ProblemList problems={problems.slice(0, 6)} openZone={id => locate({ kind: 'zone', id })} />} /> : null}
      <Space wrap><Button type="primary" disabled={problems.length > 0 || isStaleReviewError(mutation.error)} loading={mutation.isPending} onClick={() => { if (!mutation.isPending) mutation.mutate() }}>Gửi kết quả duyệt</Button>
        {mutation.isSuccess ? <Tag color="success">Đã lưu lần duyệt {mutation.data.reviewRevisionNumber}</Tag> : null}</Space>
      {zoneBoundaryError ? <ZoneBoundaryError error={zoneBoundaryError} zones={batch.diseaseZones} open={id => locate({ kind: 'zone', id })} />
        : <MutationError error={mutation.error} reload={() => { operation.current = null; mutation.reset(); void reload() }} />}
    </Form> : null}
  </section>
}

function FreezeSection({ token, review, reload, done }: { token: string; review: ResultReview; reload: () => Promise<void>; done: (result: FreezeResult) => Promise<void> }) {
  const [decision, setDecision] = useState<FreezeResultReviewDecision>(() => defaultFreezeDecision(review))
  const [reason, setReason] = useState('')
  const operation = useRef<V3Operation | null>(null)
  const blocked = freezeBlocker(review)
  const mutation = useMutation({ retry: false, mutationFn: async () => {
    const body = freezeResultBody(review, { reviewDecision: decision, freezeReason: reason })
    operation.current = await v3OperationFor(operation.current, body)
    return freezeResultReview(token, review.orderId, { ...body, operationId: operation.current.operationId })
  }, onSuccess: done })
  return <section className="resource-panel workflow-section" aria-label="Chốt kết quả nội bộ">
    <div className="resource-panel-heading"><div><strong>Chốt kết quả nội bộ</strong><span>Khóa số trụ{isCombo(review) ? ' và kết quả duyệt sàng lọc bệnh' : ''} để chốt hóa đơn. Chưa hiện cho chủ vườn.</span></div></div>
    {blocked ? <StatusNote tone="waiting" title={blocked} /> : <Form layout="vertical">
      <Form.Item label="Kết luận"><Select value={decision} disabled={mutation.isPending} onChange={setDecision} options={Object.entries(freezeDecisionLabels).map(([value, label]) => ({ value, label }))} style={{ maxWidth: 320 }} /></Form.Item>
      <Form.Item label="Lý do chốt" required><Input.TextArea rows={2} maxLength={500} showCount disabled={mutation.isPending} value={reason} onChange={event => setReason(event.target.value)} /></Form.Item>
      <Button type="primary" disabled={!reason.trim() || isStaleReviewError(mutation.error)} loading={mutation.isPending} onClick={() => { if (!mutation.isPending) mutation.mutate() }}>Chốt kết quả nội bộ</Button>
      <MutationError error={mutation.error} reload={() => { operation.current = null; mutation.reset(); void reload() }} />
    </Form>}
  </section>
}
