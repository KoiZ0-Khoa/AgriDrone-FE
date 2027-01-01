import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { EvidenceGallery } from '../../components/EvidenceGallery'
import { evidenceMediaLabels, evidenceMediaRoles } from './evidenceMedia'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Input, Select, Space, Tag } from 'antd'
import { lazy, Suspense, useState } from 'react'
import { getMapVersion } from '../baseMaps/api'
import { useBaseMapOrthophoto } from '../baseMaps/useBaseMapOrthophoto'
import { mapBoundary, previewUrl } from '../baseMaps/workflow'
import { getMissionMediaDownloadUrl } from '../missions/missionApi'
import { plantsByDistance } from './healthReviewWorkflow'
import { polygonWithin, shrinkZoneToPoints, type ZoneVertex } from './zoneGeometry'
import {
  blockerResolutionLabels, canSnapComboFinding, comboBlockerDecision, comboBlockerLabel, comboFindingHandling, comboFindingHandlingOptions, comboFindingLabel, comboFindingPosition,
  comboPlantDiseaseGroups, comboReviewPlantLinks, comboZoneDecisionOptions, comboZoneMemberIssue, comboZoneMemberIssueLabels, comboZoneShape, findingDecisionLabels, isDerivedComboBlocker,
  normalizeComboClassCode, outsideComboFindingIds, outsideComboFindingLabel, comboMaxSnapDistanceM,
  type BlockerDraft, type BlockerItem, type ComboReviewDraft, type ComboReviewProblem, type FindingDraft, type ZoneDraft,
} from './resultReviewWorkflow'
import type { ComboPendingBatch, ResultReview } from './v3Types'
import './comboReviewVisuals.css'

const ComboReviewMap = lazy(() => import('./ComboReviewMap'))
const ZoneShapeEditor = lazy(() => import('./ZoneShapeEditor'))

export type ComboReviewSelection = { kind: 'finding' | 'boundary' | 'zone'; id: string | null }

export function selectionForComboBlocker(batch: ComboPendingBatch, blocker: BlockerItem): ComboReviewSelection | null {
  const id = blocker.sourceId
  if (blocker.sourceType === 'BOUNDARY_EXCEPTION' && batch.boundaryExceptions.some(item => item.sourceReferenceId === id)) return { kind: 'boundary', id }
  if (batch.findings.some(item => item.findingId === id)) return { kind: 'finding', id }
  if (batch.diseaseZones.some(item => item.sourceProposalId === id)) return { kind: 'zone', id }
  return null
}

type Props = {
  token: string; review: ResultReview; batch: ComboPendingBatch; draft: ComboReviewDraft; blockers: BlockerItem[]; disabled: boolean
  selection: ComboReviewSelection; onSelect: (selection: ComboReviewSelection) => void
  onFindingChange: (id: string, change: Partial<FindingDraft>) => void
  onZoneChange: (id: string, change: Partial<ZoneDraft>) => void
  onBlockerChange: (key: string, change: Partial<BlockerDraft>) => void
  onFindingHandlingChange: (findingId: string, items: BlockerItem[], change: { resolution?: BlockerDraft['resolution']; reason?: string }) => void
  problems?: ComboReviewProblem[]
}

export function ComboReviewVisuals({ token, review, batch, draft, blockers, disabled, selection: requestedSelection, onSelect, onFindingChange, onZoneChange, onBlockerChange, onFindingHandlingChange, problems = [] }: Props) {
  const [editingZone, setEditingZone] = useState<string | null>(null)
  const [shrinkError, setShrinkError] = useState<{ zoneId: string; message: string } | null>(null)
  const mapVersionId = batch.farmBaseMapVersionId ?? review.farmBaseMapVersionId
  const mapQuery = useQuery({
    queryKey: ['combo-review-map-version', review.tenantId, review.farmId, mapVersionId],
    queryFn: ({ signal }) => getMapVersion(token, review.farmId, mapVersionId, signal),
    enabled: Boolean(mapVersionId), retry: false,
  })
  const { shownMap, image } = useBaseMapOrthophoto(token, review.tenantId, mapQuery.data)
  const snapTargets = review.comboSnapTargets ?? []
  const links = comboReviewPlantLinks(batch, shownMap?.plants ?? [], draft.findings, snapTargets)
  const selection: ComboReviewSelection = requestedSelection.kind === 'finding' && requestedSelection.id && !links.plantByFinding.has(requestedSelection.id)
    ? { kind: 'boundary', id: requestedSelection.id } : requestedSelection
  const layers = [
    { kind: 'finding', label: 'Trụ khảo sát', count: shownMap?.plants.length ?? review.verifiedBillablePoleCount },
    { kind: 'boundary', label: 'Điểm cần đối chiếu', count: batch.boundaryExceptions.length + links.gpsFindings.length },
    { kind: 'zone', label: 'Vùng nghi bệnh', count: batch.diseaseZones.length },
  ] as const
  const finding = selection.kind !== 'zone' ? batch.findings.find(item => item.findingId === selection.id) : undefined
  const findingDraft = finding ? draft.findings[finding.findingId] : undefined
  const captureBoundaryId = (batch.farmBoundaryVersionId ?? review.farmBoundaryVersionId)?.toLowerCase()
  const captureBoundary = captureBoundaryId && shownMap?.farmBoundaryVersionId?.toLowerCase() === captureBoundaryId ? mapBoundary(shownMap.boundaryGeoJson) : null
  const outsideIds = outsideComboFindingIds(batch, blockers)
  const outsideFinding = !!finding && outsideIds.has(finding.findingId.toLowerCase())
  const canSnap = !!finding && !!captureBoundary && findingDraft?.decision === 'Accept' && canSnapComboFinding(batch, finding, captureBoundary)
  const snappedTarget = canSnap ? snapTargets.find(target => target.plantProfileId === findingDraft?.reviewedPlantProfileId) : undefined
  // Chỉ cho gắn vào trụ trong giới hạn Admin cấu hình (maxSnapDistanceMeters); trụ đã chọn trước đó vẫn hiện để bỏ chọn.
  const maxSnapM = comboMaxSnapDistanceM(review)
  const snapOptions = finding && canSnap
    ? plantsByDistance(snapTargets.map(target => ({ ...target, lat: target.latitude, lon: target.longitude })), finding.latitude, finding.longitude)
      .filter(({ plant, distance }) => (distance != null && distance <= maxSnapM) || plant.plantProfileId === findingDraft?.reviewedPlantProfileId)
      .map(({ plant, distance }) => ({ value: plant.plantProfileId, label: `Hàng ${plant.row ?? '—'}, cột ${plant.column ?? '—'} · ${distance?.toFixed(1) ?? '—'} m` }))
    : []
  const boundary = selection.kind === 'boundary' ? batch.boundaryExceptions.find(item => item.sourceReferenceId === selection.id) : undefined
  const zone = selection.kind === 'zone' ? batch.diseaseZones.find(item => item.sourceProposalId === selection.id) : undefined
  const plant = selection.kind === 'finding' && selection.id ? links.plantByFinding.get(selection.id) : undefined
  const plantFindings = plant ? links.findingsByPlant.get(plant.plantId) ?? [] : []
  const plantDiseaseGroups = plant ? comboPlantDiseaseGroups(plantFindings, draft.findings, outsideIds) : []
  const activeDiseaseCode = finding ? normalizeComboClassCode(finding.suspectedClassCode) : null
  const plantAcceptedCount = plantFindings.filter(item => draft.findings[item.findingId]?.decision === 'Accept').length
  const plantAcceptedDiseaseGroups = plantDiseaseGroups.filter(group => group.accepted > 0 && !group.code.startsWith('HEALTHY_'))
  const nearest = selection.kind === 'boundary' ? plantsByDistance(
    (shownMap?.plants ?? []).filter(item => ['ACTIVE', 'CANDIDATE', 'HISTORICAL'].includes(item.lifecycleStatus.toUpperCase()) && Number.isFinite(item.lat) && Number.isFinite(item.lon)),
    boundary?.latitude ?? finding?.latitude ?? null, boundary?.longitude ?? finding?.longitude ?? null,
  )[0] : undefined
  const zoneDraft = zone ? draft.zones[zone.sourceProposalId] : undefined
  const zoneOptions = zone ? comboZoneDecisionOptions(zone, draft, captureBoundary) : []
  // Cùng viền BE kiểm tra: Duyệt dùng viền đề xuất, Chỉnh dùng viền đã vẽ nếu có.
  const zoneGeometry = zone ? comboZoneShape(zone, zoneDraft) : undefined
  const zoneMembers = (zoneDraft?.decision === 'Adjust' ? zoneDraft.findingIds : null) ?? zone?.memberships.map(member => member.findingId) ?? []
  const memberFindings = zoneMembers.flatMap(id => batch.findings.filter(item => item.findingId === id))
  // Thành viên chỉ so trùng trụ với các thành viên đứng trước, để khi bỏ trùng vẫn giữ lại một phát hiện cho trụ đó.
  const memberIssue = (item: ComboPendingBatch['findings'][number]) => {
    if (!zone) return 'NotAccepted' as const
    const index = memberFindings.findIndex(entry => entry.findingId === item.findingId)
    return comboZoneMemberIssue(zone, item, index >= 0 ? memberFindings.slice(0, index) : memberFindings, draft, zoneGeometry)
  }
  const zoneOutsideBoundary = !!zone && zoneDraft?.decision !== 'Reject' && !!captureBoundary && !!zoneGeometry && !polygonWithin(zoneGeometry, captureBoundary)
  const selectedZoneProblems = zone ? problems.filter(problem => problem.sourceProposalId === zone.sourceProposalId) : []
  const canKeepMember = (item: ComboPendingBatch['findings'][number]) => memberIssue(item) === null
  const validMembers = () => memberFindings.reduce<ComboPendingBatch['findings']>((kept, item) =>
    zone && comboZoneMemberIssue(zone, item, kept, draft, zoneGeometry) === null ? [...kept, item] : kept, []).map(item => item.findingId)
  const findingLabel = (item: ComboPendingBatch['findings'][number]) => `${comboFindingLabel(item.suspectedClassCode)} · ${Math.round(item.confidence * 100)}%`
  const mapPlants = (shownMap?.plants ?? []).filter(item => ['ACTIVE', 'CANDIDATE', 'HISTORICAL'].includes(item.lifecycleStatus.toUpperCase()) && Number.isFinite(item.lat) && Number.isFinite(item.lon))
  // Vị trí trụ của một phát hiện: trụ đã liên kết, trụ đã gắn lại (SNAP), hoặc trụ gần GPS nhất để người duyệt biết là cây nào.
  const findingPlantLabel = (item: ComboPendingBatch['findings'][number]) => {
    const linked = links.plantByFinding.get(item.findingId)
    if (linked) return `Trụ hàng ${linked.row}, cột ${linked.col}`
    const snapped = snapTargets.find(target => target.plantProfileId === draft.findings[item.findingId]?.reviewedPlantProfileId)
    if (snapped) return `Trụ hàng ${snapped.row ?? '—'}, cột ${snapped.column ?? '—'}`
    const near = plantsByDistance(mapPlants, item.latitude, item.longitude)[0]
    return near?.distance != null ? `Gần trụ hàng ${near.plant.row}, cột ${near.plant.col}` : 'Vị trí GPS'
  }
  const zoneMemberLabel = (item: ComboPendingBatch['findings'][number]) => `${findingPlantLabel(item)} · ${findingLabel(item)}`
  const zoneEditable = !!zone && !!zoneDraft && !disabled && zoneDraft.decision !== 'Reject'
  const zoneMemberPoints = zone ? batch.findings.flatMap(item => {
    const member = zoneMembers.includes(item.findingId)
    if (!member && !canKeepMember(item)) return []
    const point = comboFindingPosition(item, draft, snapTargets)
    return Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
      ? [{ id: item.findingId, lat: point.latitude, lon: point.longitude, label: zoneMemberLabel(item), member }] : []
  }) : []
  // BE kiểm tra viền theo GPS gốc của phát hiện, nên viền thu gọn phủ cả GPS gốc lẫn trụ đã gắn lại (SNAP).
  const shrinkZone = () => {
    if (!zone || !zoneEditable) return
    const points = batch.findings.filter(item => zoneMembers.includes(item.findingId)).flatMap(item => {
      const snapped = comboFindingPosition(item, draft, snapTargets)
      return [[item.longitude, item.latitude], [snapped.longitude, snapped.latitude]] as ZoneVertex[]
    })
    // Chỉ thu gọn theo ranh đúng phiên bản của lô. Đường bao lồi băng qua phần lõm của vườn thì nới nhỏ đến đâu cũng tràn ranh.
    const geometry = points.length ? shrinkZoneToPoints(points, captureBoundary) : null
    if (!geometry) { setShrinkError({ zoneId: zone.sourceProposalId, message: points.length
      ? 'Không thu gọn được viền nằm trong ranh vườn: đường bao các cây băng qua phần lõm của vườn. Hãy chỉnh viền bằng tay, bỏ bớt cây ở phía bên kia chỗ lõm rồi thu gọn lại, hoặc từ chối vùng.'
      : 'Vùng chưa còn cây nào để thu gọn.' }); return }
    setShrinkError(null)
    onZoneChange(zone.sourceProposalId, { decision: 'Adjust', geometry, findingIds: zoneMembers })
  }
  const toggleZoneMember = (findingId: string) => {
    if (!zone || !zoneEditable) return
    const findingIds = zoneMembers.includes(findingId) ? zoneMembers.filter(id => id !== findingId) : [...zoneMembers, findingId]
    onZoneChange(zone.sourceProposalId, { decision: 'Adjust', findingIds })
  }
  const options = selection.kind === 'finding'
    ? (plant ? plantFindings : batch.findings.filter(item => links.plantByFinding.has(item.findingId)))
      .map((item, index) => {
        const decision = draft.findings[item.findingId]?.decision
        const suffix = decision === 'Exclude' ? ' · Đã loại' : decision === 'Accept' ? ' · Chấp nhận' : ''
        return { value: item.findingId, label: `${index + 1}. ${findingLabel(item)}${suffix}` }
      })
    : selection.kind === 'boundary'
      ? [...batch.boundaryExceptions.map(item => ({ value: item.sourceReferenceId, label: comboBlockerLabel(item.boundaryClassification) })),
        ...links.gpsFindings.map(item => ({ value: item.findingId, label: findingLabel(item) }))].map((item, index) => ({ ...item, label: `${index + 1}. ${item.label}` }))
      : batch.diseaseZones.map((item, index) => ({ value: item.sourceProposalId, label: `${index + 1}. ${comboFindingLabel(item.suspectedClassCode)}` }))
  // Mục chặn của phát hiện đang chọn gộp thành một ô (xem comboFindingHandling); mục chặn không gắn phát hiện vẫn hiện riêng.
  const findingBlockers = finding ? blockers.filter(item => item.sourceId === finding.findingId) : []
  const handling = finding && findingBlockers.length ? comboFindingHandling(batch, draft, finding.findingId, findingBlockers) : undefined
  const matchingBlockers = outsideFinding ? [] : blockers.filter(item => item.sourceId === selection.id && !findingBlockers.includes(item))
  const mediaIds = [...new Set([...(boundary?.evidenceMediaIds ?? []), ...(finding?.evidenceMediaIds ?? []), ...(zone?.evidenceMediaIds ?? [])])]
  const optionIndex = selection.id ? options.findIndex(item => item.value === selection.id) : -1
  const stepOption = (delta: number) => {
    if (options.length < 2) return
    const nextIndex = optionIndex < 0 ? 0 : (optionIndex + delta + options.length) % options.length
    onSelect({ kind: selection.kind, id: options[nextIndex].value })
  }

  return <section className="combo-review-visuals" aria-label="Bản đồ và ảnh minh chứng">
    <div className="combo-review-visual-heading">
      <h3>Bản đồ và ảnh minh chứng</h3>
      <Space wrap>{layers.map(({ kind, label, count }) => <Button key={kind} aria-pressed={selection.kind === kind} type={selection.kind === kind ? 'primary' : 'default'}
        onClick={() => onSelect({ kind, id: null })}>{label} ({count})</Button>)}</Space>
    </div>
    <div className="combo-review-visual-grid">
      <div className="combo-review-map-stack">
        {mapVersionId && mapQuery.isPending ? <div className="combo-review-map-placeholder" role="status">Đang tải bản đồ khảo sát…</div>
          : shownMap ? <Suspense fallback={<div className="combo-review-map-placeholder" role="status">Đang tải bản đồ khảo sát…</div>}>
            <ComboReviewMap map={shownMap} batch={batch} draft={draft} links={links} selection={selection}
              nearestPlant={snappedTarget ? { lat: snappedTarget.latitude, lon: snappedTarget.longitude } : nearest?.distance != null ? nearest.plant : undefined}
              onSelect={onSelect} zoneMembers={zoneMemberPoints} onToggleZoneMember={zoneEditable ? toggleZoneMember : undefined} />
          </Suspense> : <Alert type="warning" showIcon title="Chưa tải được bản đồ trụ"
            action={mapVersionId ? <Button size="small" onClick={() => void mapQuery.refetch()}>Tải lại bản đồ</Button> : undefined} />}
        {shownMap && image.isError && !shownMap.previewUrl ? <Button size="small" onClick={() => void image.refetch()}>Tải lại ảnh nền</Button> : null}
        {shownMap && selection.kind === 'finding' ? <p className="form-hint">{links.plantByFinding.size
          ? 'Màu đỏ đánh dấu trụ còn phát hiện nghi bệnh được chấp nhận; màu xám là trụ không ghi nhận bệnh. Bấm vào trụ để duyệt từng bệnh.'
          : 'Chưa có liên kết trụ đối chiếu được với phiên bản bản đồ này. Xem GPS và ngoại lệ trong Điểm cần đối chiếu.'}</p> : null}
        {shownMap && zone ? <p className="form-hint">Chấm đỏ đặc là cây thuộc vùng, chấm viền đứt là cây trong viền nhưng đã bỏ khỏi vùng.
          {zoneEditable ? ' Bấm vào chấm để bỏ hoặc thêm lại cây; vùng sẽ chuyển sang Chỉnh vùng và cần nhập lý do.' : ''}</p> : null}
      </div>
      <aside className="combo-review-inspector" aria-label="Chi tiết mục đang chọn">
        {plant ? <div className="combo-plant-summary" aria-label="Tổng quan bệnh của trụ đang chọn">
          <div className="combo-plant-summary-head">
            <strong>Trụ hàng {plant.row}, cột {plant.col}</strong>
            {plantAcceptedDiseaseGroups.length > 0
              ? <Tag color="error">{plantAcceptedDiseaseGroups.length} loại bệnh ({plantAcceptedCount}/{plantFindings.length})</Tag>
              : plantAcceptedCount > 0
                ? <Tag color="success">Bình thường ({plantAcceptedCount}/{plantFindings.length})</Tag>
                : <Tag>Không ghi nhận bệnh</Tag>}
          </div>
          <div className="combo-plant-disease-list">
            {plantDiseaseGroups.map(group => {
              const allExcluded = group.accepted === 0
              const partial = group.accepted > 0 && group.excluded > 0
              const isActive = activeDiseaseCode === group.code
              const statusText = allExcluded
                ? `Đã loại (${group.total})`
                : partial
                  ? `Giữ ${group.accepted}/${group.total}`
                  : `Chấp nhận (${group.total})`
              return <div key={group.code} className={`combo-plant-disease-row${isActive ? ' is-active' : ''}${allExcluded ? ' is-excluded' : ''}`}>
                <button type="button" className="combo-plant-disease-pick" onClick={() => onSelect({ kind: 'finding', id: group.findings[0].findingId })}>
                  <span className="combo-plant-disease-name">{group.label}</span>
                  <span className="combo-plant-disease-meta">{statusText} · tối đa {Math.round(group.maxConfidence * 100)}%</span>
                </button>
                {!disabled && group.editableIds.length > 0 ? <div className="combo-plant-disease-actions">
                  {partial ? <Button
                    size="small"
                    type="text"
                    aria-label={`Giữ tất cả bệnh ${group.label} trên trụ hàng ${plant.row}, cột ${plant.col}`}
                    onClick={() => { for (const id of group.editableIds) onFindingChange(id, { decision: 'Accept' }) }}
                  >Giữ hết</Button> : null}
                  <Button
                    size="small"
                    danger={!allExcluded}
                    type={allExcluded ? 'default' : 'text'}
                    aria-label={`${allExcluded ? 'Chấp nhận' : 'Loại'} bệnh ${group.label} trên trụ hàng ${plant.row}, cột ${plant.col}`}
                    onClick={() => { for (const id of group.editableIds) onFindingChange(id, { decision: allExcluded ? 'Accept' : 'Exclude' }) }}
                  >{allExcluded ? 'Chấp nhận' : partial ? 'Loại hết' : 'Loại bệnh'}</Button>
                </div> : null}
              </div>
            })}
          </div>
        </div> : null}
        <div className="combo-review-fields">
          {plant ? <span className="combo-review-label">Phát hiện trên trụ ({optionIndex >= 0 ? `${optionIndex + 1}/` : ''}{plantFindings.length})</span> : null}
          <div className="combo-review-stepper">
            {options.length > 1 ? <Button size="small" icon={<LeftOutlined />} aria-label="Mục trước" onClick={() => stepOption(-1)} /> : null}
            <Select aria-label="Chọn mục trên bản đồ" placeholder="Chọn một mục" showSearch={{ optionFilterProp: 'label' }} value={selection.id ?? undefined}
              options={options} onChange={id => onSelect({ kind: selection.kind, id })} notFoundContent="Không có mục trong nhóm này" />
            {options.length > 1 ? <Button size="small" icon={<RightOutlined />} aria-label="Mục tiếp theo" onClick={() => stepOption(1)} /> : null}
          </div>
        </div>
        {finding || boundary || zone ? <>
          {(!plant && finding) || boundary || zone ? <Space wrap>
            {!plant && finding ? <Tag color={findingDraft?.decision === 'Exclude' ? 'default' : 'blue'}>
              {comboFindingLabel(finding.suspectedClassCode)} · {Math.round(finding.confidence * 100)}%{findingDraft?.decision === 'Exclude' ? ' · Đã loại' : ''}
            </Tag> : null}
            {boundary ? <Tag color="orange">{comboBlockerLabel(boundary.boundaryClassification)} · {boundary.measuredBoundaryDistanceM.toFixed(2)} m tới mép</Tag> : null}
            {zone ? <Tag color="orange">{comboFindingLabel(zone.suspectedClassCode)} · {zoneDraft?.decision === 'Adjust' ? zoneMembers.length : zone.memberships.length} phát hiện</Tag> : null}
          </Space> : null}
          {snappedTarget ? <p className="form-hint">{findingDraft?.autoSnapped ? 'Đã tự gắn trong bản nháp vào' : 'Trụ đã chọn ở'} hàng {snappedTarget.row ?? '—'}, cột {snappedTarget.column ?? '—'}.</p>
            : nearest?.distance != null ? <p className="form-hint">Trụ gần GPS nhất trên bản đồ là hàng {nearest.plant.row}, cột {nearest.plant.col}, cách {nearest.distance.toFixed(2)} m.</p> : null}
          {!disabled && selection.kind === 'boundary' && canSnap && review.comboSnapTargets == null
            ? <p className="form-hint">Máy chủ chưa trả danh sách trụ đã xác minh để gắn điểm này.</p> : null}
          <ComboEvidenceImage key={`${selection.kind}:${selection.id}`} token={token} farmId={review.farmId} missionId={review.missionId} mediaIds={mediaIds}
            roles={evidenceMediaRoles(boundary?.evidenceMedia, finding?.evidenceMedia, zone?.evidenceMedia)} />
          {finding ? <div className="combo-review-fields">
            <strong>Quyết định phát hiện đang xem</strong>
            {outsideFinding ? <Tag color="error">{outsideComboFindingLabel}</Tag> : <div className="combo-decision-toggle" role="group" aria-label="Quyết định phát hiện đang chọn">
              <Button
                type={findingDraft?.decision === 'Accept' ? 'primary' : 'default'}
                disabled={disabled || handling?.locked}
                aria-pressed={findingDraft?.decision === 'Accept'}
                onClick={() => onFindingChange(finding.findingId, { decision: 'Accept' })}
              >{findingDecisionLabels.Accept}</Button>
              <Button
                danger
                type={findingDraft?.decision === 'Exclude' ? 'primary' : 'default'}
                disabled={disabled || handling?.locked}
                aria-pressed={findingDraft?.decision === 'Exclude'}
                onClick={() => onFindingChange(finding.findingId, { decision: 'Exclude' })}
              >{findingDecisionLabels.Exclude}</Button>
            </div>}
            {plant && !outsideFinding ? <span className="combo-review-subnote">Chỉ áp dụng cho phát hiện này — không loại trụ khỏi khảo sát.</span> : null}
            {canSnap && !snapOptions.length ? <p className="form-hint">Không có trụ đã xác minh nào trong bán kính {maxSnapM} m để gắn điểm này.</p> : null}
            {snapOptions.length ? <>
              <strong>Gắn vào trụ (SNAP)</strong>
              <span className="form-hint">Chỉ hiện trụ cách điểm phát hiện tối đa {maxSnapM} m (cấu hình của Admin).</span>
              <Select aria-label="Gắn vào trụ (SNAP)" placeholder="Chọn trụ đã xác minh" allowClear showSearch={{ optionFilterProp: 'label' }}
                disabled={disabled} value={findingDraft?.reviewedPlantProfileId ?? undefined} options={snapOptions}
                onChange={reviewedPlantProfileId => onFindingChange(finding.findingId, { reviewedPlantProfileId: reviewedPlantProfileId ?? null })} />
              {snappedTarget ? <p className="form-hint">Vị trí GPS gốc được giữ để đối chiếu. Trụ đã chọn được lưu khi gửi duyệt.</p> : null}
            </> : null}
            {findingDraft?.decision === 'Exclude' || findingDraft?.reviewedPlantProfileId ? <Input.TextArea
              aria-label={findingDraft.decision === 'Exclude' ? 'Lý do loại phát hiện' : 'Lý do gắn lại trụ'}
              placeholder={findingDraft.decision === 'Exclude' ? 'Để trống sẽ dùng lý do duyệt chung' : 'Nhập lý do gắn lại trụ'} autoSize maxLength={500} disabled={disabled}
              value={findingDraft.reason} onChange={event => onFindingChange(finding.findingId, { reason: event.target.value })} /> : null}
          </div> : null}
          {zone && zoneDraft ? <div className="combo-review-fields">
            <strong>Quyết định vùng</strong>
            <Select aria-label="Quyết định vùng đang chọn" disabled={disabled}
              value={zoneOptions.some(option => option.value === zoneDraft.decision) ? zoneDraft.decision : undefined}
              placeholder="Chỉnh hoặc từ chối" options={zoneOptions}
              onChange={decision => onZoneChange(zone.sourceProposalId, { decision })} />
            {zoneOutsideBoundary ? <Alert type="warning" showIcon title="Viền vùng vượt ranh vườn"
              description="Thu gọn hoặc chỉnh viền vào trong ranh, hoặc từ chối vùng." /> : null}
            {selectedZoneProblems.length ? <Alert type="error" showIcon title="Cần hoàn tất cho vùng này"
              description={<ul>{selectedZoneProblems.map(problem => <li key={problem.key}>{problem.message}</li>)}</ul>} /> : null}
            {zoneDraft.decision !== 'Approve' ? <Input.TextArea aria-label="Lý do chỉnh hoặc từ chối vùng" placeholder="Nhập lý do" autoSize maxLength={500} disabled={disabled}
              value={zoneDraft.reason} onChange={event => onZoneChange(zone.sourceProposalId, { reason: event.target.value })} /> : null}
            {zoneDraft.decision !== 'Reject' && zone.guidanceCandidates.length ? <Select aria-label="Hướng dẫn xử lý vùng đang chọn" placeholder="Chọn hướng dẫn xử lý" disabled={disabled}
              value={zoneDraft.guidanceId ?? undefined} onChange={guidanceId => onZoneChange(zone.sourceProposalId, { guidanceId })}
              options={zone.guidanceCandidates.map(item => ({ value: item.guidanceId, label: `${item.code} · v${item.versionNumber}` }))} /> : null}
            {zoneDraft.decision === 'Adjust' ? <>
              <Space wrap>
                <Button disabled={disabled || !shownMap} onClick={() => setEditingZone(zone.sourceProposalId)}>Chỉnh viền trên bản đồ</Button>
                <Button disabled={!zoneEditable || !zoneMembers.length} onClick={shrinkZone}>Thu gọn viền theo cây còn lại</Button>
              </Space>
              {shrinkError?.zoneId === zone.sourceProposalId ? <Alert type="warning" showIcon title={shrinkError.message} /> : <p className="form-hint">Thu gọn vẽ lại viền bao sát các cây còn trong vùng, cách mỗi cây khoảng 1,5 m.</p>}
              <Select mode="multiple" aria-label="Thành viên vùng bệnh" placeholder="Chọn phát hiện trong viền" showSearch={{ optionFilterProp: 'label' }} disabled={disabled} maxTagCount={3}
                value={zoneMembers} onChange={findingIds => onZoneChange(zone.sourceProposalId, { findingIds })}
                options={batch.findings.flatMap((item, index) => {
                  const issue = memberIssue(item)
                  return !issue || zoneMembers.includes(item.findingId) ? [{ value: item.findingId, label: `${index + 1}. ${zoneMemberLabel(item)}${issue ? ` · Cần bỏ: ${comboZoneMemberIssueLabels[issue]}` : ''}` }] : []
                })} />
              {zoneMembers.some(id => !memberFindings.some(item => item.findingId === id && canKeepMember(item))) ? <Button disabled={disabled}
                onClick={() => onZoneChange(zone.sourceProposalId, { findingIds: validMembers() })}>
                Bỏ thành viên không hợp lệ
              </Button> : null}
            </> : null}
          </div> : null}
          {finding && handling ? <div className="combo-review-fields">
            <strong>Xử lý và giải trình</strong>
            <Space wrap size={4}>{findingBlockers.map(item => <Tag key={item.key}>{comboBlockerLabel(item.reasonCode)}</Tag>)}</Space>
            {handling.locked ? <p className="form-hint">Điểm nằm ngoài ranh vườn nên tự động loại khỏi kết quả. Máy chủ không cho chấp nhận điểm này.</p>
              : handling.resolution === 'Excluded' ? <p className="form-hint">Tự động loại theo quyết định phát hiện.</p>
              : <>
                <Select aria-label="Xử lý mục chặn của phát hiện đang chọn" disabled={disabled} value={handling.resolution}
                  options={comboFindingHandlingOptions.map(value => ({ value, label: blockerResolutionLabels[value] }))}
                  onChange={resolution => onFindingHandlingChange(finding.findingId, findingBlockers, { resolution })} />
                {handling.resolution !== 'Unresolved' ? <Input.TextArea aria-label="Giải trình mục chặn của phát hiện đang chọn" placeholder="Để trống sẽ dùng lý do duyệt chung" autoSize maxLength={500} disabled={disabled}
                  value={handling.reason} onChange={event => onFindingHandlingChange(finding.findingId, findingBlockers, { reason: event.target.value })} /> : null}
                {handling.snapped ? <Tag>Đã gắn trụ (SNAP)</Tag> : null}
              </>}
          </div> : null}
          {matchingBlockers.map(item => {
            const value = comboBlockerDecision(draft, item)
            return <div key={item.key} className="combo-review-fields">
            <strong>{comboBlockerLabel(item.reasonCode)}</strong>
            {isDerivedComboBlocker(draft, item) ? <Tag>Đã gắn trụ (SNAP)</Tag> : <><Select aria-label={`Xử lý ${comboBlockerLabel(item.reasonCode)}`} disabled={disabled} value={value?.resolution}
              options={Object.entries(blockerResolutionLabels).map(([value, label]) => ({ value, label }))}
              onChange={resolution => onBlockerChange(item.key, { resolution })} />
            {value?.resolution !== 'Unresolved' ? <Input.TextArea aria-label={`Giải trình ${comboBlockerLabel(item.reasonCode)}`} placeholder="Nhập giải trình" autoSize maxLength={500} disabled={disabled}
              value={value?.reason} onChange={event => onBlockerChange(item.key, { reason: event.target.value })} /> : null}</>}
          </div>})}
        </> : <p className="form-hint">{selection.kind === 'finding' ? 'Bấm một trụ có phát hiện để xem ảnh và duyệt.' : 'Bấm điểm hoặc vùng trên bản đồ để xem ảnh và duyệt.'}</p>}
      </aside>
    </div>
    {zone && shownMap && editingZone === zone.sourceProposalId ? <Suspense fallback={null}>
      <ZoneShapeEditor key={zone.sourceProposalId} title="Chỉnh viền vùng nghi bệnh" geometry={zoneGeometry ?? null}
        boundaryGeoJson={shownMap.boundaryGeoJson} checkBoundary={captureBoundary} bounds={shownMap.bounds} imageUrl={shownMap.previewUrl}
        memberPoints={memberFindings.map(item => ({ id: item.findingId, lon: item.longitude, lat: item.latitude, label: zoneMemberLabel(item) }))}
        onClose={() => setEditingZone(null)} onSave={geometry => { onZoneChange(zone.sourceProposalId, { geometry }); setEditingZone(null) }} />
    </Suspense> : null}
  </section>
}

function ComboEvidenceImage({ token, farmId, missionId, mediaIds, roles }: { token: string; farmId: string; missionId: string; mediaIds: string[]; roles: Map<string, string> }) {
  // Ưu tiên mở sẵn ảnh khoanh vùng (hoặc ảnh cắt vùng bệnh) để người duyệt thấy ngay vùng AI bắt bệnh.
  const annotatedIndex = mediaIds.findIndex(id => roles.get(id.toLowerCase())?.toLowerCase() === 'annotated_image')
  const cropIndex = mediaIds.findIndex(id => roles.get(id.toLowerCase())?.toLowerCase() === 'crop_image')
  const initialIndex = annotatedIndex >= 0 ? annotatedIndex : cropIndex >= 0 ? cropIndex : 0
  const labels = evidenceMediaLabels(mediaIds, roles).map(label => label
    .replace(/^Ảnh khoanh vùng/, 'Khoanh vùng')
    .replace(/^Ảnh cắt vùng bệnh/, 'Vùng cắt'))
  return <div className="combo-review-fields">
    <EvidenceGallery cacheKey={['combo-review-evidence-image', farmId, missionId]} mediaIds={missionId ? mediaIds : []}
      labels={labels} initialIndex={initialIndex} maxHeight={240} hideHint alt="Ảnh minh chứng của mục đang chọn"
      load={async (mediaId, signal) => ({ url: previewUrl((await getMissionMediaDownloadUrl(token, farmId, missionId, mediaId, signal)).downloadUrl) })} />
  </div>
}
