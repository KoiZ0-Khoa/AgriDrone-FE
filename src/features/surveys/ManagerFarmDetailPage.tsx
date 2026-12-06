import { readableCode } from '../../components/RecordReference'
import { ArrowLeftOutlined, ArrowRightOutlined, CopyOutlined, EditOutlined, EnvironmentOutlined, ExportOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Space, Table, Tag } from 'antd'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { LatLngTuple } from 'leaflet'
import { CommonState } from '../../components/CommonState'
import { ActionModal } from '../../management/ActionModal'
import { farmAction, isActive, type Action } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { getMapVersion, getMapVersions } from '../baseMaps/api'
import { getAssignedFarms } from './api'
import { FarmBoundaryExceptions } from './FarmBoundaryExceptions'
import { FarmBoundaryModal } from './FarmBoundaryModals'
import { getFarmContext } from './farmOperationsApi'
import { SurveyMutationError } from './SurveyMutationError'
import { dateTime, workflowError } from './workflow'
import { getFarmMissions } from '../missions/missionApi'
import type { MissionListItem } from '../missions/missionTypes'
import { effectiveMissionStatus, missionStatusLabel, surveyOrderIdFromMissionCode } from '../missions/missionWorkflow'
import { getCaptureAttempts } from './v3Api'
import { StatusNote } from '../../components/StatusNote'

// Dùng chung bản đồ xem nhanh + CSS .farm-overview-* với trang chi tiết nông trại của Owner (features/farms/FarmDetailPage).
const FarmOverviewMap = lazy(() => import('../farms/FarmOverviewMap'))
const finishedMission = (status: string) => ['COMPLETED', 'CANCELLED', 'FLIGHT_FAILED', 'UPLOAD_FAILED', 'PROCESSING_FAILED'].includes(status.toUpperCase())
const dateShort = (value: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value))

function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="farm-overview-metric"><span>{label}</span><strong>{value}</strong>{hint ? <small>{hint}</small> : null}</div>
}

export function ManagerFarmDetailPage() {
  const { farmId = '' } = useParams()
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const { message } = App.useApp()
  const [action, setAction] = useState<Action | null>(null)
  const [boundaryOpen, setBoundaryOpen] = useState(false)
  const assigned = useQuery({ queryKey: ['manager-assigned-farms'], queryFn: ({ signal }) => getAssignedFarms(token, signal) })
  const assignment = assigned.data?.find(farm => farm.farmId === farmId)
  const detail = useQuery({ queryKey: ['manager-farm-context', farmId], queryFn: ({ signal }) => getFarmContext(token, farmId, signal), enabled: Boolean(assignment), retry: false })
  // Danh sách đầy đủ, không phụ thuộc việc suy ra Mission từ Order (missionCode prefix) — luôn là đường vào Mission dù Mission
  // có gắn đúng Order hay không (BE chưa có GET 1 Mission riêng, xem ghi chú trong mission-flight-plan-2026-10-30.md).
  const missionsQuery = useQuery({ queryKey: ['manager-farm-missions', farmId], queryFn: ({ signal }) => getFarmMissions(token, farmId, 1, 50, signal), enabled: Boolean(assignment) })
  // Nhiệm vụ V3 lấy trạng thái cuối từ lần bay (xem effectiveMissionStatus). Cùng queryKey với trang nhiệm vụ/đơn nên cache dùng chung.
  const v3OrderIds = [...new Set((missionsQuery.data?.items ?? [])
    .filter(mission => /^V3(?:CAP|DIS|R\d+)-/i.test(mission.missionCode))
    .map(mission => surveyOrderIdFromMissionCode(mission.missionCode))
    .filter((id): id is string => !!id))]
  const attemptStatusByMission = useQueries({
    queries: v3OrderIds.map(orderId => ({
      queryKey: ['capture-attempts', orderId],
      queryFn: ({ signal }: { signal: AbortSignal }) => getCaptureAttempts(token, orderId, signal),
      retry: false,
    })),
    combine: results => new Map(results.flatMap(result => (result.data ?? [])
      .filter(attempt => attempt.missionId)
      .map(attempt => [attempt.missionId!, attempt.status] as const))),
  })
  const missionStatus = (mission: MissionListItem) => effectiveMissionStatus(mission.status, attemptStatusByMission.get(mission.id))
  const publishedMapId = detail.data?.publishedBaseMap?.id
  // Bản đồ nền đã công bố: số trụ + vị trí trụ cho bản đồ xem nhanh. Lỗi thì chỉ hiện "—", không chặn trang.
  const mapsQuery = useQuery({ queryKey: ['manager-farm-overview-maps', farmId], queryFn: ({ signal }) => getMapVersions(token, farmId, false, signal), enabled: Boolean(publishedMapId), retry: false })
  const mapDetailQuery = useQuery({ queryKey: ['manager-farm-overview-map', farmId, publishedMapId], queryFn: ({ signal }) => getMapVersion(token, farmId, publishedMapId!, signal), enabled: Boolean(publishedMapId), retry: false })
  async function refresh() { await Promise.all([client.invalidateQueries({ queryKey: ['manager-farm-context', farmId] }), client.invalidateQueries({ queryKey: ['manager-assigned-farms'] }), client.invalidateQueries({ queryKey: ['farm-boundary-exceptions', farmId] }), client.invalidateQueries({ queryKey: ['manager-order-scope'] }), client.invalidateQueries({ queryKey: ['manager-farm-overview-maps', farmId] })]) }
  const back = <Link className="back-link" to="/manager"><ArrowLeftOutlined /> Nông trại phụ trách</Link>
  if (assigned.isPending) return <CommonState type="loading" title="Đang kiểm tra phân công nông trại" />
  if (assigned.isError) return <CommonState type="error" description={workflowError(assigned.error)} retry={() => assigned.refetch()} />
  if (!assignment) return <>{back}<CommonState type="forbidden" description="Nông trại không có trong danh sách bạn đang được phân công." /></>
  if (detail.isPending) return <>{back}<CommonState type="loading" title="Đang tải nông trại" /></>
  if (detail.isError) return <>{back}<SurveyMutationError error={detail.error} /><Button onClick={() => { void refresh() }}>Tải lại nông trại</Button></>
  const farm = detail.data
  if (farm.farmId !== farmId || farm.tenantId !== assignment.tenantId) return <>{back}<CommonState type="error" description="Thông tin nông trại không khớp phân công hiện tại." retry={refresh} /></>
  const validVersion = Number.isSafeInteger(farm.version) && farm.version > 0
  const busy = detail.isFetching || assigned.isFetching
  const active = isActive(farm.status)
  const canEdit = validVersion && active && farm.centerPoint !== undefined
  const coordinates = farm.centerPoint?.coordinates
  const center: LatLngTuple | null = coordinates ? [coordinates[1], coordinates[0]] : null
  const boundary = farm.approvedBoundary
  const code = readableCode(farm.code)
  const farmPath = `/manager/farms/${encodeURIComponent(farmId)}`
  const publishedMap = mapsQuery.data?.find(map => map.versionId.toLowerCase() === publishedMapId?.toLowerCase())
  const plants = mapDetailQuery.data?.plants.filter(plant => plant.lifecycleStatus.toUpperCase() === 'ACTIVE' && Number.isFinite(plant.lat) && Number.isFinite(plant.lon)) ?? []
  const missions = missionsQuery.data?.items ?? []
  const runningMissions = missions.filter(mission => !finishedMission(missionStatus(mission))).length
  const mapLoading = mapDetailQuery.isLoading
  const showMap = !mapLoading && (plants.length > 0 || !!boundary?.geometry || !!center)
  const canEditBoundary = !!boundary && !busy && active && validVersion && !!boundary.geometry && Number.isSafeInteger(boundary.versionNumber) && boundary.versionNumber >= 1

  async function copyCoordinates() {
    if (!center) return
    try { await navigator.clipboard.writeText(`${center[0].toFixed(7)}, ${center[1].toFixed(7)}`); void message.success('Đã sao chép tọa độ.') }
    catch { void message.error('Không sao chép được. Hãy chọn và sao chép thủ công.') }
  }

  const tools = [
    { to: `${farmPath}/base-maps`, title: 'Bản đồ và trụ cây', text: 'Các phiên bản bản đồ, vòng đời từng trụ.' },
    { to: `${farmPath}/base-map-drafts`, title: 'Duyệt bản đồ nền', text: 'Kiểm tra cây/trụ nhận diện, phát hành bản đồ.' },
    { to: `${farmPath}/plant-health`, title: 'Bản đồ sức khỏe cây', text: 'Tình trạng cây từ các chuyến bay quét bệnh.' },
  ]

  return <>
    {back}
    <section className="resource-page-heading detail-heading farm-overview-heading">
      <div>
        <div className="farm-overview-title"><h1>{farm.name}</h1><Tag color={active ? 'success' : 'default'} bordered={false}>{active ? 'Đang hoạt động' : farm.status}</Tag></div>
        <p>{[code, farm.address ?? 'Chưa cập nhật địa chỉ', `Phân công từ ${dateShort(assignment.assignedAt)}`].filter(Boolean).join(' · ')}</p>
      </div>
      <Space wrap><Button icon={<ReloadOutlined />} loading={busy} onClick={() => { void refresh() }}>Tải lại</Button><Button type="primary" icon={<EditOutlined />} disabled={!canEdit || busy} onClick={() => {
        if (!canEdit) return
        setAction({ ...farmAction(token, farm.farmId, { name: farm.name, address: farm.address, areaHectares: farm.areaHectares, boundary: boundary?.geometry ?? null, centerPoint: farm.centerPoint!, expectedVersion: farm.version }), after: refresh })
      }}>Chỉnh sửa nông trại</Button></Space>
    </section>
    {!validVersion ? <Alert className="workflow-notice" showIcon type="warning" title="Thiếu phiên bản nông trại. Tải lại trước khi cập nhật." /> : null}
    {farm.centerPoint === undefined ? <StatusNote tone="neutral" title="Chưa thể sửa thông tin chung" description="Thông tin vị trí tâm chưa được cung cấp đầy đủ. Chức năng chỉnh sửa tạm khóa để tránh làm mất tọa độ đã lưu. Bạn vẫn có thể xem và xử lý ranh giới bên dưới." /> : null}

    <div className="farm-overview-metrics">
      <Metric label="Diện tích" value={farm.areaHectares == null ? '—' : `${farm.areaHectares.toLocaleString('vi-VN')} ha`} hint={farm.areaHectares == null ? 'Chưa cập nhật' : undefined} />
      <Metric label="Số trụ cây" value={publishedMap ? publishedMap.totalPoles.toLocaleString('vi-VN') : mapsQuery.isLoading ? '…' : '—'} hint={publishedMapId ? undefined : 'Chưa có bản đồ nền'} />
      <Metric label="Khu vực" value={farm.zones.length} />
      <Metric label="Nhiệm vụ bay" value={missionsQuery.isPending ? '…' : missionsQuery.isError ? '—' : missions.length} hint={runningMissions ? `${runningMissions} đang thực hiện` : undefined} />
    </div>

    <div className="farm-overview-grid">
      <section className="resource-panel farm-overview-map-card">
        <div className="farm-overview-map">
          {mapLoading ? <div className="farm-overview-map-empty"><span>Đang tải bản đồ…</span></div>
            : showMap ? <Suspense fallback={<div className="farm-overview-map-empty"><span>Đang tải bản đồ…</span></div>}><FarmOverviewMap center={center} boundary={boundary?.geometry ?? null} plants={plants} /></Suspense>
              : <div className="farm-overview-map-empty"><EnvironmentOutlined aria-hidden="true" /></div>}
        </div>
        <div className="farm-overview-map-caption">
          <div>
            <strong>{boundary ? `Ranh giới đã duyệt · phiên bản ${boundary.versionNumber}` : 'Chưa xác lập ranh giới'}</strong>
            <span>{boundary
              ? [`${boundary.geometry?.coordinates[0]?.length ?? 0} điểm`, boundary.reviewedAt ? `duyệt ${dateShort(boundary.reviewedAt)}` : null, boundary.reviewReason].filter(Boolean).join(' · ')
              : 'Thu thập tại buổi khảo sát bản đồ nền.'}</span>
          </div>
          {boundary ? <Button icon={<EditOutlined />} disabled={!canEditBoundary} onClick={() => setBoundaryOpen(true)}>Cập nhật ranh giới</Button>
            : <Link className="workflow-detail-link" to="/manager/orders">Mở công việc khảo sát <ArrowRightOutlined /></Link>}
        </div>
      </section>

      <section className="resource-panel farm-overview-info">
        <strong className="farm-overview-section-title">Thông tin</strong>
        <dl>
          {code ? <div><dt>Mã nông trại</dt><dd>{code}</dd></div> : null}
          <div><dt>Phân công từ</dt><dd>{dateTime(assignment.assignedAt)}</dd></div>
          <div><dt>Bản đồ nền</dt><dd>{farm.publishedBaseMap ? <Link to={`${farmPath}/base-maps`}>{`Phiên bản ${farm.publishedBaseMap.versionNumber}`}</Link> : 'Chưa công bố'}</dd></div>
          <div><dt>Tọa độ tâm</dt><dd>{center ? `${center[0].toFixed(7)}, ${center[1].toFixed(7)}` : farm.centerPoint === undefined ? 'Chưa có dữ liệu vị trí tâm' : 'Chưa cập nhật'}</dd></div>
        </dl>
        {center ? <div className="farm-overview-coordinate-actions">
          <Button size="small" icon={<CopyOutlined />} onClick={() => { void copyCoordinates() }}>Sao chép</Button>
          <a className="workflow-detail-link" href={`https://www.google.com/maps?q=${center[0]},${center[1]}`} target="_blank" rel="noopener noreferrer"><ExportOutlined /> Google Maps</a>
        </div> : null}
      </section>
    </div>

    <nav className="farm-overview-tools" aria-label="Công cụ bản đồ">
      {tools.map(tool => <Link key={tool.to} to={tool.to} className="farm-overview-tool">
        <strong>{tool.title} <ArrowRightOutlined aria-hidden="true" /></strong><span>{tool.text}</span>
      </Link>)}
    </nav>

    <section className="resource-panel workflow-section"><div className="resource-panel-heading"><div><strong>Nhiệm vụ bay</strong><span>Mở từng nhiệm vụ để làm checklist, tải dữ liệu bay và ghép bản đồ.</span></div><Button size="small" icon={<ReloadOutlined />} loading={missionsQuery.isFetching} onClick={() => { void missionsQuery.refetch() }}>Tải lại</Button></div>
      {missionsQuery.isError ? <CommonState type="error" description={workflowError(missionsQuery.error)} retry={() => missionsQuery.refetch()} />
        : <Table<MissionListItem> rowKey="id" size="small" loading={missionsQuery.isPending} dataSource={missions} pagination={false} locale={{ emptyText: 'Chưa có nhiệm vụ bay nào.' }} columns={[
          { title: 'Mã nhiệm vụ', render: (_, mission) => readableCode(mission.missionCode) ?? mission.missionCode },
          { title: 'Trạng thái', render: (_, mission) => missionStatusLabel(missionStatus(mission)) },
          { title: 'Lịch bay', render: (_, mission) => mission.scheduledAt ? dateTime(mission.scheduledAt) : 'Chưa lên lịch' },
          { title: 'Tạo lúc', render: (_, mission) => dateTime(mission.createdAt) },
          { title: 'Thao tác', render: (_, mission) => <Link className="workflow-detail-link" to={`${farmPath}/missions/${encodeURIComponent(mission.id)}`}>Xem →</Link> },
        ]} />}
    </section>
    <section className="resource-panel workflow-section"><div className="resource-panel-heading"><div><strong>Khu vực</strong><span>{farm.publishedBaseMap ? `Bản đồ đã công bố: phiên bản ${farm.publishedBaseMap.versionNumber} · ${dateTime(farm.publishedBaseMap.publishedAt)}` : 'Chưa có bản đồ nền đã công bố'}</span></div></div><Table rowKey="id" size="small" dataSource={farm.zones} pagination={false} locale={{ emptyText: 'Chưa có khu vực.' }} columns={[{ title: 'Mã', render: (_, zone) => readableCode(zone.code) ?? '—' }, { title: 'Khu vực', dataIndex: 'name' }, { title: 'Diện tích', render: (_, zone) => zone.areaHectares == null ? 'Chưa cập nhật' : `${zone.areaHectares} ha` }, { title: 'Trạng thái', render: (_, zone) => isActive(zone.status) ? 'Đang hoạt động' : zone.status }]} /></section>
    <FarmBoundaryExceptions key={farmId} token={token} farm={farm} disabled={busy || !active || !validVersion} />
    {boundaryOpen ? <FarmBoundaryModal token={token} farm={farm} close={() => { setBoundaryOpen(false); void refresh() }} done={async () => { setBoundaryOpen(false); await refresh() }} /> : null}
    {action ? <ActionModal action={action} close={() => { setAction(null); void refresh() }} /> : null}
  </>
}
