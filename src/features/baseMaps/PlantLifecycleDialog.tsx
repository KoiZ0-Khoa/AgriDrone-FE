import { useQuery } from '@tanstack/react-query'
import { Drawer, Empty, Space, Tag, Timeline } from 'antd'
import { EvidenceGallery } from '../../components/EvidenceGallery'
import { readableCode } from '../../components/RecordReference'
import { getMissionMediaDownloadUrl } from '../missions/missionApi'
import { getPublishedSurveyImage } from '../surveys/ownerSurveyResultApi'
import { evidenceMediaLabels, evidenceMediaRoles } from '../surveys/evidenceMedia'
import { comboFindingLabel } from '../surveys/resultReviewWorkflow'
import { dateTime } from '../surveys/workflow'
import { getPlantLifecycle } from './api'
import { MapReadError } from './MapReadError'
import type { PlantLifecycleDiseaseFinding, PlantLifecycleDiseaseVersion } from './types'
import { assessmentLabel, changeLabel, lifecycleLabel, lifecycleMoved, mapState, previewUrl } from './workflow'

const position = (value: { lat: number; lon: number } | null) => value ? `${value.lat}, ${value.lon}` : null
const assessmentColor = (status: string) => ({ DISEASEDETECTED: 'red', NODISEASEDETECTED: 'green' }[mapState(status)] ?? 'default')

export function PlantLifecycleDialog({ token, scopeKey, farmId, plantId, close, owner }: { token: string; scopeKey: string; farmId: string; plantId: string; close: () => void; owner: boolean }) {
  const query = useQuery({ queryKey: ['plant-lifecycle', scopeKey, farmId, plantId], queryFn: ({ signal }) => getPlantLifecycle(token, farmId, plantId, signal), retry: false })
  const data = query.data
  const diseaseHistory = data?.diseaseHistory ?? []
  return <Drawer open title="Lịch sử trụ cây" size={560} onClose={close} loading={query.isPending}>
    {query.isError ? <MapReadError error={query.error} retry={() => query.refetch()} owner={owner} /> : data ? <>
      <h2>{readableCode(data.plantCode) ?? 'Trụ cây'}</h2>
      <dl className="detail-list"><div><dt>Trạng thái hiện tại</dt><dd>{lifecycleLabel(data.lifecycleStatus)}</dd></div><div><dt>Vị trí hiện tại</dt><dd>Hàng {data.currentRow ?? '—'} · Cột {data.currentCol ?? '—'}</dd></div><div><dt>Tọa độ hiện tại</dt><dd>{position(data.currentLocation) ?? 'Chưa có'}</dd></div></dl>

      <h3>Vòng đời trụ</h3>
      {data.timeline.length ? <Timeline items={data.timeline.map(event => {
        const kept = mapState(event.changeType) === 'MATCHEXISTING'
        // Trụ từng bị thay: mốc cũ mang mã trụ cũ, hiện để biết sự kiện thuộc bản ghi nào.
        const otherPlant = event.plantCode && event.plantCode !== data.plantCode ? readableCode(event.plantCode) ?? event.plantCode : null
        return { key: event.eventId, color: kept ? 'gray' : undefined, children: <>
          <Space wrap size={4}>
            <strong>{changeLabel(event.changeType)}</strong>
            {event.versionNumber != null ? <Tag color="blue">Phiên bản v{event.versionNumber}</Tag> : null}
            {otherPlant ? <Tag>Trụ {otherPlant}</Tag> : null}
          </Space>
          <p className="form-hint">{dateTime(event.createdAt)}{event.missionCode ? ` · ${event.missionCode}` : ''}</p>
          {event.summary && event.summary !== event.notes ? <p>{event.summary}</p> : null}
          {lifecycleMoved(event) ? <p className="form-hint">{position(event.oldPosition) ?? 'Chưa có vị trí'} → {position(event.newPosition) ?? 'Không có vị trí mới'}</p>
            : kept && (event.newPosition || event.oldPosition) ? <p className="form-hint">Vị trí giữ nguyên: {position(event.newPosition ?? event.oldPosition)}</p> : null}
          {event.notes ? <p className="workflow-prewrap"><strong>Ghi chú</strong><br />{event.notes}</p> : null}
        </> }
      })} /> : <Empty description="Chưa có sự kiện vòng đời." />}

      <h3>Lịch sử bệnh qua các phiên bản</h3>
      {diseaseHistory.length ? <div className="combo-review-fields">{diseaseHistory.map((version, index) =>
        <DiseaseVersion key={`${version.farmBaseMapVersionId ?? version.missionId ?? 'legacy'}:${version.recordedAt ?? index}`}
          token={token} farmId={farmId} owner={owner} version={version} />)}</div>
        : <Empty description="Chưa có đợt khảo sát nào ghi nhận tình trạng bệnh của trụ này." />}
    </> : null}
  </Drawer>
}

function DiseaseVersion({ token, farmId, owner, version }: { token: string; farmId: string; owner: boolean; version: PlantLifecycleDiseaseVersion }) {
  const detected = mapState(version.assessmentStatus) === 'DISEASEDETECTED'
  return <section className="resource-panel" aria-label={`Phiên bản ${version.versionNumber ?? 'cũ'}`}>
    <Space wrap size={4}>
      <strong>{version.versionNumber != null ? `Phiên bản v${version.versionNumber}` : 'Dữ liệu trước V3'}</strong>
      <Tag color={assessmentColor(version.assessmentStatus)}>{assessmentLabel(version.assessmentStatus, version.serviceCode)}</Tag>
    </Space>
    <p className="form-hint">{[version.missionCode, version.recordedAt ? dateTime(version.recordedAt) : null].filter(Boolean).join(' · ') || 'Chưa rõ thời điểm ghi nhận'}</p>
    {detected ? version.findings.map(finding => <DiseaseFinding key={finding.findingId} token={token} farmId={farmId} owner={owner} version={version} finding={finding} />)
      : null}
    {detected && !version.findings.length ? <p className="form-hint">Không có chi tiết phát hiện.</p> : null}
  </section>
}

function DiseaseFinding({ token, farmId, owner, version, finding }: { token: string; farmId: string; owner: boolean; version: PlantLifecycleDiseaseVersion; finding: PlantLifecycleDiseaseFinding }) {
  // Owner xem ảnh qua kết quả đã phát hành của đơn; Manager qua link tải của chuyến bay chứa ảnh.
  const source = owner ? version.surveyOrderId : version.missionId
  return <div className="combo-review-fields">
    <Space wrap size={4}>
      <Tag color="red">{comboFindingLabel(finding.suspectedClassCode)}</Tag>
      <span>{Math.round(finding.confidence * 100)}%</span>
      <span className="form-hint">{dateTime(finding.observedAt)}</span>
    </Space>
    {finding.notes ? <p>{finding.notes}</p> : null}
    {finding.evidenceMediaIds.length && source ? <EvidenceGallery mode="button" mediaIds={finding.evidenceMediaIds}
      cacheKey={['plant-lifecycle-evidence', owner ? 'owner' : 'manager', source]} alt="Ảnh minh chứng bệnh của trụ"
      labels={evidenceMediaLabels(finding.evidenceMediaIds, evidenceMediaRoles(finding.evidenceMedia))}
      load={async (mediaId, signal) => owner
        ? { blob: await getPublishedSurveyImage(token, source, mediaId, signal) }
        : { url: previewUrl((await getMissionMediaDownloadUrl(token, farmId, source, mediaId, signal)).downloadUrl) }} /> : null}
  </div>
}
