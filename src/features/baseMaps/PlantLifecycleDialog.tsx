import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Drawer, Empty, Select, Space, Tag, Timeline } from 'antd'
import { useEffect, useState } from 'react'
import { readableCode } from '../../components/RecordReference'
import { getMissionMediaDownloadUrl } from '../missions/missionApi'
import { getPublishedSurveyImage } from '../surveys/ownerSurveyResultApi'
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
          {event.summary || event.notes ? <p>{event.summary || event.notes}</p> : null}
          {lifecycleMoved(event) ? <p className="form-hint">{position(event.oldPosition) ?? 'Chưa có vị trí'} → {position(event.newPosition) ?? 'Không có vị trí mới'}</p>
            : kept && (event.newPosition || event.oldPosition) ? <p className="form-hint">Vị trí giữ nguyên: {position(event.newPosition ?? event.oldPosition)}</p> : null}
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
  const [showImages, setShowImages] = useState(false)
  // Owner xem ảnh qua kết quả đã phát hành của đơn; Manager qua link tải của chuyến bay chứa ảnh.
  const canLoad = owner ? !!version.surveyOrderId : !!version.missionId
  return <div className="combo-review-fields">
    <Space wrap size={4}>
      <Tag color="red">{comboFindingLabel(finding.suspectedClassCode)}</Tag>
      <span>{Math.round(finding.confidence * 100)}%</span>
      <span className="form-hint">{dateTime(finding.observedAt)}</span>
    </Space>
    {finding.notes ? <p>{finding.notes}</p> : null}
    {finding.evidenceMediaIds.length && canLoad ? (showImages
      ? <EvidenceImage token={token} farmId={farmId} owner={owner} version={version} mediaIds={finding.evidenceMediaIds} />
      : <Button size="small" onClick={() => setShowImages(true)}>Xem ảnh minh chứng ({finding.evidenceMediaIds.length})</Button>) : null}
  </div>
}

function EvidenceImage({ token, farmId, owner, version, mediaIds }: { token: string; farmId: string; owner: boolean; version: PlantLifecycleDiseaseVersion; mediaIds: string[] }) {
  const [mediaId, setMediaId] = useState(mediaIds[0])
  const [blobUrl, setBlobUrl] = useState<{ mediaId: string; url: string } | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const image = useQuery({
    queryKey: ['plant-lifecycle-evidence', owner ? 'owner' : 'manager', owner ? version.surveyOrderId : version.missionId, mediaId],
    queryFn: async ({ signal }) => owner
      ? { blob: await getPublishedSurveyImage(token, version.surveyOrderId!, mediaId, signal) }
      : { url: previewUrl((await getMissionMediaDownloadUrl(token, farmId, version.missionId!, mediaId, signal)).downloadUrl) },
    staleTime: 60_000, gcTime: 60_000, retry: false, refetchOnWindowFocus: false,
  })
  useEffect(() => {
    if (!image.data || !('blob' in image.data) || !image.data.blob) return
    const url = URL.createObjectURL(image.data.blob)
    setBlobUrl({ mediaId, url })
    return () => URL.revokeObjectURL(url)
  }, [image.data, mediaId])
  const src = image.data && 'url' in image.data ? image.data.url : blobUrl?.mediaId === mediaId ? blobUrl.url : null
  return <>
    {mediaIds.length > 1 ? <Select aria-label="Chọn ảnh minh chứng" size="small" value={mediaId} onChange={setMediaId} style={{ minWidth: 160 }}
      options={mediaIds.map((id, index) => ({ value: id, label: `Ảnh minh chứng ${index + 1}` }))} /> : null}
    {image.isPending ? <p className="form-hint" role="status">Đang tải ảnh minh chứng…</p>
      : image.isError || !src || failedUrl === src ? <Alert type="warning" showIcon title="Chưa tải được ảnh minh chứng"
        action={<Button size="small" onClick={() => { setFailedUrl(null); void image.refetch() }}>Tải lại ảnh</Button>} />
      : <img src={src} alt="Ảnh minh chứng bệnh của trụ" onError={() => setFailedUrl(src)} style={{ display: 'block', maxWidth: '100%', maxHeight: 320, borderRadius: 6 }} />}
  </>
}
