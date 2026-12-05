import { Button, Modal, Select, Tag } from 'antd'
import type { ReactNode } from 'react'
import { evidenceMediaLabels, evidenceMediaRoles, type EvidenceMediaRef } from './evidenceMedia'
import type { PublishedSurveyFinding, PublishedSurveyResult, PublishedSurveySummary } from './ownerSurveyResultApi'
import { PublishedSurveyImagePicker } from './PublishedSurveyImagePicker'
import { comboFindingLabel } from './resultReviewWorkflow'
import './ownerPlantMap.css'

export type PublishedPlantEvidence = { label: string; imageIds: string[]; media?: EvidenceMediaRef[] }
const confidencePercent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 })

export function publishedFindingsByProfile(result: PublishedSurveyResult | null | undefined, findingIds?: string[]) {
  const byProfile = new Map<string, PublishedSurveyFinding[]>()
  if (result?.summary.serviceCode !== 'COMBO') return byProfile
  const allowedIds = findingIds && new Set(findingIds.map(id => id.toLowerCase()))
  for (const finding of result.findings) {
    if (allowedIds && !allowedIds.has(finding.findingId.toLowerCase())) continue
    if (finding.suspectedClassCode.toUpperCase().startsWith('HEALTHY_')) continue
    const profileId = finding.plantProfileId.toLowerCase()
    const findings = byProfile.get(profileId) ?? []
    findings.push(finding)
    byProfile.set(profileId, findings)
  }
  return byProfile
}

export function groupPublishedFindings(findings: PublishedSurveyFinding[]) {
  const groups = new Map<string, { label: string; count: number; confidence: number; imageIds: Set<string>; media: EvidenceMediaRef[] }>()
  for (const finding of findings) {
    const label = comboFindingLabel(finding.suspectedClassCode.trim())
    const key = label.toUpperCase()
    const group = groups.get(key) ?? { label, count: 0, confidence: 0, imageIds: new Set<string>(), media: [] }
    group.count += 1
    group.confidence = Math.max(group.confidence, finding.confidence)
    for (const imageId of finding.evidenceMediaIds ?? []) group.imageIds.add(imageId)
    group.media.push(...(finding.evidenceMedia ?? []))
    groups.set(key, group)
  }
  return Array.from(groups.values(), group => ({ ...group, imageIds: [...group.imageIds] }))
}

export type OwnerMapPlantOption = { id: string; label: string; suspected: boolean }

export function OwnerPlantMapLayout({ plants, selectedId, onSelect, findings, onViewEvidence, onViewHistory, emptyDescription, children }: {
  plants: OwnerMapPlantOption[]; selectedId?: string; onSelect: (id: string | undefined) => void
  findings: PublishedSurveyFinding[]; onViewEvidence: (evidence: PublishedPlantEvidence) => void
  onViewHistory?: () => void; emptyDescription?: string; children: ReactNode
}) {
  const selected = plants.find(plant => plant.id === selectedId)
  const suspected = plants.filter(plant => plant.suspected).length
  return <div className="owner-plant-map-layout">
    <div className="owner-plant-map">
      <div className="owner-plant-map__canvas">{children}</div>
      <aside className="owner-plant-map__details" aria-label="Chi tiết trụ">
        <div className="owner-plant-map__heading">
          <strong>Chi tiết trụ</strong>
          {suspected ? <Tag color="red">{suspected} trụ nghi bệnh</Tag> : null}
        </div>
        {plants.length ? <Select aria-label="Chọn trụ trên bản đồ" placeholder="Tìm theo mã trụ hoặc hàng, cột" allowClear
          showSearch={{ optionFilterProp: 'label' }} className="owner-plant-map__select" value={selected?.id} onChange={onSelect}
          options={plants.map(plant => ({ value: plant.id, label: plant.suspected ? `${plant.label} · Nghi bệnh` : plant.label }))} /> : null}
        {selected ? <>
          <div className="owner-plant-map__selected"><strong>{selected.label}</strong></div>
          {findings.length ? <ul className="owner-plant-map__findings">
            {groupPublishedFindings(findings).map(group => <li key={group.label}>
              <strong>{group.label}</strong>
              <span>{group.count > 1 ? `${group.count} phát hiện · Cao nhất ` : 'Độ tin cậy '}{confidencePercent.format(group.confidence)}</span>
              {group.imageIds.length ? <Button size="small" onClick={() => onViewEvidence(group)}>Xem ảnh minh chứng</Button>
                : <small>Chưa có ảnh minh chứng được phát hành.</small>}
            </li>)}
          </ul> : <p className="owner-plant-map__hint">Chưa ghi nhận dấu hiệu nghi bệnh trên trụ này.</p>}
          {onViewHistory ? <Button onClick={onViewHistory}>Lịch sử trụ</Button> : null}
        </> : <p className="owner-plant-map__hint">{plants.length ? 'Chọn một trụ trên bản đồ hoặc trong danh sách.' : emptyDescription ?? 'Phiên bản này chưa có trụ để xem.'}</p>}
      </aside>
    </div>
  </div>
}

export function PublishedFindingEvidenceDialog({ token, tenantId, summary, evidence, close }: {
  token: string; tenantId: string; summary: PublishedSurveySummary; evidence: PublishedPlantEvidence; close: () => void
}) {
  const title = `Ảnh minh chứng · ${evidence.label}`
  return <Modal open title={title} footer={null} width={820} onCancel={close}>
    <PublishedSurveyImagePicker token={token} tenantId={tenantId} summary={summary}
      imageIds={evidence.imageIds} label={title} initialImageId={evidence.imageIds[0]}
      labels={evidenceMediaLabels(evidence.imageIds, evidenceMediaRoles(evidence.media))} />
  </Modal>
}
