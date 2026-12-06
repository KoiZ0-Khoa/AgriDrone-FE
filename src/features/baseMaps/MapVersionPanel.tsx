import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { readableCode } from '../../components/RecordReference'
import { useAuth } from '../auth/AuthContext'
import { DiseaseGuideSection } from '../surveys/DiseaseGuideSection'
import { getPublishedSurveyHistory, getPublishedSurveyResult } from '../surveys/ownerSurveyResultApi'
import { OwnerPlantMapLayout, PublishedFindingEvidenceDialog, publishedFindingsByProfile, type PublishedPlantEvidence } from '../surveys/PublishedPlantFindings'
import { comboFindingLabel } from '../surveys/resultReviewWorkflow'
import { dateTime } from '../surveys/workflow'
import { getMapVersion } from './api'
import { BaseMapViewer } from './BaseMapViewer'
import { EditableBaseMapViewer } from './EditableBaseMapViewer'
import { MapReadError } from './MapReadError'
import { PlantLifecycleDialog } from './PlantLifecycleDialog'
import type { ManualMapChange, MapPlant, MapVersionDetail } from './types'
import { useBaseMapOrthophoto } from './useBaseMapOrthophoto'
import { changeLabel, formatGridMeters, isReleasedMap, lifecycleLabel, mapState, mapStatusLabel } from './workflow'

export function MapVersionPanel({ token, scopeKey, farmId, farmName, versionId, path, manager }: { token: string; scopeKey: string; farmId: string; farmName: string; versionId: string; path: string; manager: boolean }) {
  const query = useQuery({ queryKey: ['farm-map-version', scopeKey, farmId, versionId], queryFn: ({ signal }) => getMapVersion(token, farmId, versionId, signal), retry: false })
  const back = <Link className="back-link" to={path}><ArrowLeftOutlined /> Các phiên bản bản đồ</Link>
  if (query.isPending) return <>{back}<CommonState type="loading" title="Đang tải bản đồ" /></>
  if (query.isError) return <>{back}<MapReadError error={query.error} retry={() => query.refetch()} owner={!manager} /></>
  if (!manager && !isReleasedMap(query.data.status)) return <>{back}<CommonState type="forbidden" description="Bản đồ này chưa được phát hành." /></>
  return <>{back}<MapDetail key={versionId} token={token} scopeKey={scopeKey} map={query.data} farmName={farmName} manager={manager} refresh={() => { void query.refetch() }} refreshing={query.isFetching} /></>
}

function MapDetail({ token, scopeKey, map, farmName, manager, refresh, refreshing }: { token: string; scopeKey: string; map: MapVersionDetail; farmName: string; manager: boolean; refresh: () => void; refreshing: boolean }) {
  const { session } = useAuth()
  const [plant, setPlant] = useState<MapPlant | null>(null)
  const [selectedPlantId, setSelectedPlantId] = useState<string>()
  const [evidence, setEvidence] = useState<PublishedPlantEvidence>()
  // This read endpoint signs existing media. It does not start map reconstruction.
  const { shownMap, image } = useBaseMapOrthophoto(token, scopeKey, map, manager)
  const tenantId = session?.role === 'OWNER' ? session.tenant?.id : undefined
  const canReadPublication = !!tenantId && !!map.sourceSurveyOrderId
  const history = useQuery({
    queryKey: ['owner-published-history', tenantId, map.farmId],
    queryFn: ({ signal }) => getPublishedSurveyHistory(token, map.farmId, signal),
    enabled: canReadPublication,
    retry: false,
  })
  const combo = history.isError ? undefined : history.data?.find(item =>
    item.serviceCode === 'COMBO' && item.orderId === map.sourceSurveyOrderId && item.mapVersionId === map.versionId)
  const publication = useQuery({
    queryKey: ['owner-published-result', tenantId, combo?.orderId],
    queryFn: ({ signal }) => getPublishedSurveyResult(token, combo!.orderId, signal),
    enabled: canReadPublication && !!combo,
    retry: false,
  })
  const result = publication.isError ? null : publication.data
  const matchesMap = result?.summary.mapVersionId === map.versionId && result.summary.farmId === map.farmId
  const showHealthSummary = !manager && !!tenantId && matchesMap && result?.summary.serviceCode === 'COMBO'
  const findingsByProfile = publishedFindingsByProfile(matchesMap ? result : null)
  const findingsForPlant = (item: MapPlant) => findingsByProfile.get(item.plantProfileId?.toLowerCase() ?? '') ?? []
  const profileIdsOnMap = new Set(map.plants.map(item => item.plantProfileId?.toLowerCase()))
  const countsByLabel = new Map<string, number>()
  let suspectedPlantCount = 0
  for (const [profileId, findings] of findingsByProfile) {
    if (!profileIdsOnMap.has(profileId)) continue
    suspectedPlantCount++
    const labels = new Set(findings.map(finding => comboFindingLabel(finding.suspectedClassCode.trim().toUpperCase())))
    for (const label of labels) countsByLabel.set(label, (countsByLabel.get(label) ?? 0) + 1)
  }
  const healthCounts = Array.from(countsByLabel).sort(([labelA, countA], [labelB, countB]) => countB - countA || labelA.localeCompare(labelB, 'vi'))
  const selectedPlant = map.plants.find(item => item.plantId === selectedPlantId)
  const plantOptions = tenantId ? map.plants.map(item => {
    const grid = `Hàng ${item.row}, cột ${item.col}`
    const code = readableCode(item.plantCode)
    return { id: item.plantId, label: code ? `${code} · ${grid}` : grid, suspected: findingsForPlant(item).length > 0 }
  }) : []
  const displayedMap = shownMap ?? map

  function reload() {
    refresh()
    if (manager && map.sourceMissionId) void image.refetch()
    if (canReadPublication) void history.refetch()
    if (canReadPublication && combo) void publication.refetch()
  }

  return <>
    <section className="resource-page-heading"><div><span className="page-kicker">{farmName}</span><h1>Bản đồ phiên bản {map.versionNumber}</h1><p>{mapStatusLabel(map.status)}{map.publishedAt ? ` · ${dateTime(map.publishedAt)}` : ''}</p></div><Space wrap>{manager && mapState(map.status) === 'DRAFT' ? <Link className="workflow-detail-link" to={`/manager/farms/${encodeURIComponent(map.farmId)}/base-map-drafts/${encodeURIComponent(map.versionId)}`}>Duyệt bản đồ nháp →</Link> : null}<Button icon={<ReloadOutlined />} loading={refreshing || image.isFetching || history.isFetching || publication.isFetching} onClick={reload}>Tải lại</Button></Space></section>
    <div className="mapping-summary">
      <div><span>Số trụ</span><strong>{map.totalPoles}</strong></div>
      <div><span>Khoảng cách hàng</span><strong>{formatGridMeters(map.rowSpacingM)}</strong></div>
      <div><span>Khoảng cách trụ</span><strong>{formatGridMeters(map.plantSpacingM)}</strong></div>
      <div><span>Chỉnh sửa thực địa</span><strong>{map.manualChanges?.length ?? 0}</strong></div>
      {showHealthSummary ? <div className="mapping-health-summary" role="group" aria-label="Thống kê sàng lọc sức khỏe">
        <span><b>{suspectedPlantCount.toLocaleString('vi-VN')}</b> trụ có dấu hiệu</span>
        {healthCounts.length ? <Space wrap size={[8, 6]}>{healthCounts.map(([label, count]) => (
          <Tag key={label}>{label} · {count.toLocaleString('vi-VN')} trụ</Tag>
        ))}</Space> : null}
        {healthCounts.reduce((total, [, count]) => total + count, 0) > suspectedPlantCount ?
          <small className="form-hint">Một trụ có thể xuất hiện ở nhiều nhãn.</small> : null}
      </div> : null}
    </div>
    <section className="resource-panel">
      {canReadPublication && (history.isError || publication.isError) ? <Alert className="workflow-notice" showIcon type="warning" title="Chưa tải được kết quả sàng lọc. Bấm Tải lại để thử lại." /> : null}
      {manager ? <EditableBaseMapViewer token={token} scopeKey={scopeKey} map={displayedMap} canEdit={['PUBLISHED', 'DRAFT'].includes(mapState(map.status))} disabled={refreshing} selectPlant={setPlant} />
        : tenantId ? <OwnerPlantMapLayout plants={plantOptions} selectedId={selectedPlantId} onSelect={setSelectedPlantId}
          findings={selectedPlant ? findingsForPlant(selectedPlant) : []} onViewEvidence={setEvidence}
          onViewHistory={selectedPlant ? () => setPlant(selectedPlant) : undefined}>
          <BaseMapViewer key={`${map.versionId}:${map.previewUrl}`} map={map}
            ownerSelection={{ selectedId: selectedPlantId, onSelect: setSelectedPlantId, isSuspected: item => findingsForPlant(item).length > 0 }} />
        </OwnerPlantMapLayout>
          : <BaseMapViewer key={`${map.versionId}:${map.previewUrl}`} map={map} selectPlant={setPlant} />}
    </section>
    {showHealthSummary ? <DiseaseGuideSection guides={result.guides}
      emptyMessage={suspectedPlantCount > 0 ? 'Kết quả khảo sát này chưa có hướng dẫn tham khảo.' : undefined} /> : null}
    <section className="resource-panel workflow-section"><div className="resource-panel-heading"><strong>Trụ trên bản đồ</strong></div><Table<MapPlant> rowKey="plantId" dataSource={map.plants} pagination={{ pageSize: 20, showSizeChanger: false }} scroll={{ x: 700 }} locale={{ emptyText: 'Phiên bản này chưa có trụ.' }} columns={[
      { title: 'Trụ', render: (_, item) => readableCode(item.plantCode) ?? `Hàng ${item.row} · Cột ${item.col}` },
      { title: 'Hàng · Cột', render: (_, item) => `${item.row} · ${item.col}` },
      { title: 'Tọa độ', render: (_, item) => `${item.lat.toFixed(7)}, ${item.lon.toFixed(7)}` },
      { title: 'Trạng thái', render: (_, item) => <Tag>{lifecycleLabel(item.lifecycleStatus)}</Tag> },
      { title: 'Thao tác', render: (_, item) => <Button onClick={() => setPlant(item)}>Lịch sử trụ</Button> },
    ]} /></section>
    <section className="resource-panel workflow-section"><div className="resource-panel-heading"><div><strong>Chỉnh sửa thực địa</strong><span>Các thay đổi được ghi nhận cho phiên bản này.</span></div></div><Table<ManualMapChange> rowKey="eventId" dataSource={map.manualChanges ?? []} pagination={{ pageSize: 10, showSizeChanger: false }} scroll={{ x: 650 }} locale={{ emptyText: 'Chưa có chỉnh sửa thực địa.' }} columns={[
      { title: 'Thay đổi', render: (_, item) => changeLabel(item.changeType) },
      { title: 'Vị trí', render: (_, item) => `${item.oldRow ?? '—'} · ${item.oldCol ?? '—'} → ${item.newRow ?? '—'} · ${item.newCol ?? '—'}` },
      { title: 'Lý do', render: (_, item) => item.notes || '—' },
      { title: 'Thời điểm', render: (_, item) => dateTime(item.createdAt) },
    ]} /></section>
    {plant ? <PlantLifecycleDialog key={plant.plantId} token={token} scopeKey={scopeKey} farmId={map.farmId} plantId={plant.plantId} owner={!manager} close={() => setPlant(null)} /> : null}
    {tenantId && result && matchesMap && evidence ? <PublishedFindingEvidenceDialog token={token} tenantId={tenantId}
      summary={result.summary} evidence={evidence} close={() => setEvidence(undefined)} /> : null}
  </>
}
