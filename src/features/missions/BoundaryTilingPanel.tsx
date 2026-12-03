import 'leaflet/dist/leaflet.css'
import { Alert, App, Button, Collapse, Flex, Popconfirm, Slider, Space } from 'antd'
import { divIcon, type Marker as LeafletMarker } from 'leaflet'
import { useState } from 'react'
import { CircleMarker, ImageOverlay, MapContainer, Marker, Polygon, Polyline, useMapEvents } from 'react-leaflet'
import { MapBaseLayers } from '../../components/MapBaseLayers'
import { StatusNote } from '../../components/StatusNote'
import type { GeoJsonPolygon, MissionTilingJob, OrthophotoBounds } from './missionTypes'
import { boundaryRingPoints, closedBoundaryPolygon, completedMissionTiling, countPointsOutsideBounds, estimateAreaHectares, isMissionTilingActive, isWithinOrthophotoBounds, missionError, sameBoundaryPoints } from './missionWorkflow'

// Dùng đúng token màu của app (xem global.css :root / workspace.css .app-shell), không phải màu tối/cyan của map_picker.
const boundaryColor = 'var(--mint)'
const vertexIcon = divIcon({ className: 'boundary-vertex-handle', html: '<span aria-hidden="true"></span>', iconSize: [16, 16], iconAnchor: [8, 8] })
const midpointIcon = divIcon({ className: 'boundary-midpoint-handle', html: '<span aria-hidden="true">+</span>', iconSize: [14, 14], iconAnchor: [7, 7] })

// Bắt buộc chỉ chấm điểm ranh giới trong phạm vi ảnh orthophoto — click ra ngoài (trên nền vệ tinh/OSM) không được tính.
function ClickCapture({ enabled, bounds, onAdd, onOutsideBounds }: { enabled: boolean; bounds: OrthophotoBounds; onAdd: (point: [number, number]) => void; onOutsideBounds: () => void }) {
  useMapEvents({ click: event => {
    if (!enabled) return
    if (!isWithinOrthophotoBounds(event.latlng.lat, event.latlng.lng, bounds)) { onOutsideBounds(); return }
    onAdd([event.latlng.lng, event.latlng.lat])
  } })
  return null
}

export function BoundaryTilingPanel({
  previewUrl, bounds, job, editing, loading, submitting, submitError, statusError, checking, onRefresh,
  onSlice, onUnlock, disabled, approvedBoundary, prefillFromApproved,
}: {
  previewUrl: string; bounds: OrthophotoBounds; job: MissionTilingJob | null | undefined; editing: boolean
  loading: boolean; submitting: boolean; submitError: unknown; statusError: unknown; checking: boolean; onRefresh: () => void
  onSlice: (polygon: GeoJsonPolygon) => void; onUnlock: () => void; disabled?: boolean
  approvedBoundary?: number[][][]
  // Đơn Follow-up: cắt tiles đúng theo ranh giới đã duyệt của vườn, không cho chỉnh điểm (chỉnh sẽ lệch ranh giới BE đã gắn với đơn).
  prefillFromApproved?: boolean
}) {
  const { message } = App.useApp()
  const savedPoints = job?.polygonGeoJson?.coordinates[0]?.slice(0, -1) ?? []
  const approvedPoints = prefillFromApproved ? boundaryRingPoints(approvedBoundary) : []
  const fixedToApproved = approvedPoints.length >= 3
  const missingApproved = !!prefillFromApproved && !fixedToApproved
  // Lượt cắt tiles cũ (trước khi khóa) có thể đã dùng vùng chỉnh tay khác ranh giới đã duyệt.
  const savedDiffers = fixedToApproved && savedPoints.length > 0 && !sameBoundaryPoints(savedPoints, approvedPoints)
  const [drawnPoints, setPoints] = useState<[number, number][]>(() => savedPoints)
  const [drawnLocked, setLocked] = useState(savedPoints.length >= 3 && !editing)
  const points = fixedToApproved ? approvedPoints : drawnPoints
  const locked = fixedToApproved || drawnLocked
  const [opacity, setOpacity] = useState(1)
  const leafletBounds: [[number, number], [number, number]] = [[bounds.minLat, bounds.minLon], [bounds.maxLat, bounds.maxLon]]
  const latLngPoints = points.map(([lng, lat]): [number, number] => [lat, lng])
  const area = estimateAreaHectares(points)
  const outside = countPointsOutsideBounds(points, bounds)

  const active = isMissionTilingActive(job)
  const completed = !editing ? completedMissionTiling(job) : null
  const blocked = disabled || loading || active || submitting || missingApproved
  const canEdit = !locked && !blocked
  const blockOutside = outside > 0 && !fixedToApproved
  const outsideWarning = () => message.warning('Chỉ chấm điểm được trong phạm vi ảnh orthophoto.')
  const movePoint = (index: number, marker: LeafletMarker) => {
    const { lat, lng } = marker.getLatLng()
    if (!isWithinOrthophotoBounds(lat, lng, bounds)) { marker.setLatLng([points[index][1], points[index][0]]); outsideWarning(); return }
    setPoints(previous => previous.map((point, i) => i === index ? [lng, lat] : point))
  }
  const removePoint = (index: number) => {
    if (points.length <= 3) { message.warning('Ranh giới cần tối thiểu 3 điểm.'); return }
    setPoints(previous => previous.filter((_, i) => i !== index))
  }
  const insertAfter = (index: number) => setPoints(previous => {
    const a = previous[index]
    const b = previous[(index + 1) % previous.length]
    return [...previous.slice(0, index + 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ...previous.slice(index + 1)]
  })
  const editHint = points.length >= 3
    ? 'Kéo điểm để dời, bấm “+” giữa hai điểm để chèn, nhấp đúp vào điểm để xóa, hoặc bấm lên ảnh để thêm điểm cuối.'
    : 'Bấm lên ảnh để thêm điểm. Vẽ xong, khóa ranh giới bên dưới để cắt tiles.'

  return <>
    {fixedToApproved ? <StatusNote tone="success" title="Đang dùng ranh giới đã duyệt của vườn"
      description="Đơn khảo sát lần sau cắt tiles và chạy YOLO đúng theo ranh giới đã duyệt, không chỉnh sửa ranh giới ở bước này." /> : null}
    {missingApproved ? <Alert style={{ marginBottom: 12 }} showIcon type="warning" message="Chưa đọc được ranh giới đã duyệt của vườn" description="Tải lại trang để lấy ranh giới đã duyệt trước khi cắt tiles." /> : null}
    {savedDiffers && completed ? <Alert style={{ marginBottom: 12 }} showIcon type="warning" message="Lượt cắt tiles trước dùng vùng khác ranh giới đã duyệt"
      description="Cắt lại tiles theo ranh giới đã duyệt rồi chạy YOLO lại trước khi gửi GPS." /> : null}
    {fixedToApproved ? null : <Space wrap>
      <Button disabled={!canEdit || points.length === 0} onClick={() => setPoints(previous => previous.slice(0, -1))}>Xóa điểm cuối</Button>
      <Popconfirm title="Xóa hết điểm đã vẽ?" onConfirm={() => setPoints([])} okText="Xóa" cancelText="Hủy" disabled={!canEdit || points.length === 0}>
        <Button disabled={!canEdit || points.length === 0}>Xóa hết</Button>
      </Popconfirm>
      <span className="form-hint">{locked ? 'Đã khóa ranh giới.' : editHint}</span>
      {approvedBoundary ? <span className="form-hint">Nét đứt là ranh giới đã duyệt của nông trại.</span> : null}
    </Space>}
    <Space align="center" style={{ marginTop: 12 }}>
      <span className="form-hint">Độ mờ ảnh drone</span>
      <Slider style={{ width: 160 }} min={10} max={100} value={Math.round(opacity * 100)} onChange={value => setOpacity(value / 100)} tooltip={{ formatter: value => `${value}%` }} />
    </Space>
    <div style={{ position: 'relative', height: 560, marginTop: 8, marginBottom: 12 }}>
      <div className="map-live-banner">
        <span>📐 {points.length} điểm</span>
        <span>🟢 {points.length >= 3 ? `${area.toFixed(2)} ha` : '—'}</span>
      </div>
      <MapContainer bounds={leafletBounds} maxZoom={22} doubleClickZoom={false} style={{ height: '100%', width: '100%' }}>
        <MapBaseLayers />
        <ImageOverlay url={previewUrl} bounds={leafletBounds} opacity={opacity} />
        {approvedBoundary ? <Polygon positions={approvedBoundary.map(ring => ring.map(([lng, lat]): [number, number] => [lat, lng]))}
          pathOptions={{ color: 'var(--text)', dashArray: '6 5', fill: false }} /> : null}
        <ClickCapture enabled={canEdit} bounds={bounds} onAdd={point => setPoints(previous => [...previous, point])} onOutsideBounds={outsideWarning} />
        {points.length >= 2 && points.length < 3 ? <Polyline positions={latLngPoints} pathOptions={{ color: boundaryColor }} /> : null}
        {points.length >= 3 ? <Polygon positions={[...latLngPoints, latLngPoints[0]]} pathOptions={{ color: boundaryColor, fillOpacity: 0.15 }} /> : null}
        {canEdit
          ? points.map((point, index) => <Marker key={`v-${index}-${point[0]}-${point[1]}`} position={[point[1], point[0]]} icon={vertexIcon} draggable
              title={`Điểm #${index + 1} — kéo để dời, nhấp đúp để xóa`}
              eventHandlers={{ dragend: event => movePoint(index, event.target as LeafletMarker), dblclick: () => removePoint(index) }} />)
          : points.map((point, index) => <CircleMarker key={index} center={[point[1], point[0]]} radius={6} pathOptions={{ color: boundaryColor, fillColor: boundaryColor, fillOpacity: 0.9 }} />)}
        {canEdit && points.length >= 3 ? points.map((point, index) => {
          const next = points[(index + 1) % points.length]
          return <Marker key={`m-${index}-${point[0]}-${point[1]}`} position={[(point[1] + next[1]) / 2, (point[0] + next[0]) / 2]} icon={midpointIcon}
            title="Chèn điểm vào giữa" eventHandlers={{ click: () => insertAfter(index) }} />
        }) : null}
      </MapContainer>
    </div>
    {outside ? <Alert style={{ marginBottom: 12 }} showIcon type="warning" message={`${outside} điểm nằm ngoài phạm vi ảnh orthophoto`}
      description={fixedToApproved ? 'Ảnh bay lần này không phủ hết ranh giới đã duyệt; phần nằm ngoài ảnh sẽ không có tiles.' : 'Kéo các điểm này vào trong ảnh trước khi khóa ranh giới để cắt tiles.'} /> : null}
    {points.length === 0 ? <p className="form-hint">Chưa có điểm nào. Hãy click lên ảnh.</p> : <Collapse size="small" style={{ marginBottom: 8 }} items={[{
      key: 'points',
      label: `Danh sách tọa độ (${points.length} điểm)`,
      children: <ol style={{ maxHeight: 200, overflowY: 'auto', margin: 0 }}>{points.map((point, index) => <li key={index}>#{index + 1}: {point[1].toFixed(6)}, {point[0].toFixed(6)}</li>)}</ol>,
    }]} />}
    <p className="form-hint">{points.length} điểm{points.length >= 3 ? ` · diện tích ước tính ${area.toFixed(2)} ha` : ''}</p>
    {!loading && !active && !completed ? <p className="form-hint" role="status">{points.length < 3 ? 'Chọn ít nhất 3 điểm để tạo ranh giới.' : blockOutside ? 'Còn điểm nằm ngoài ảnh orthophoto.' : locked ? 'Ranh giới đã khóa. Bạn có thể cắt tiles.' : 'Bấm Khóa ranh giới để bật nút Cắt tiles.'}</p> : null}
    <Flex vertical gap={12}>
      {loading ? <StatusNote tone="progress" title="Đang kiểm tra trạng thái cắt tiles…" /> : null}
      {active ? <StatusNote tone="progress" title={job?.status === 'QUEUED' ? 'Đang chờ cắt tiles' : 'Đang cắt tiles'} /> : null}
      {job?.status === 'FAILED' ? <Alert type="error" showIcon message="Cắt tiles thất bại" description={job.error || 'Bạn có thể thử cắt lại.'} /> : null}
      {job?.status === 'COMPLETED' && !editing && !completed ? <Alert type="warning" showIcon message="Lượt cắt tiles thiếu dữ liệu để chạy YOLO. Hãy cắt lại." /> : null}
      {submitError ? <Alert type="error" showIcon message={missionError(submitError)} /> : null}
      {statusError ? <Alert type="error" showIcon message="Chưa đọc được trạng thái cắt tiles" description={missionError(statusError)} /> : null}
      <Space wrap>
        {fixedToApproved ? null : <Button type={locked ? 'default' : 'primary'} disabled={blocked || points.length < 3 || (!locked && blockOutside)} onClick={() => {
          if (locked) onUnlock()
          setLocked(!locked)
        }}>{locked ? 'Mở khóa chỉnh sửa' : 'Khóa ranh giới'}</Button>}
        {savedDiffers && completed
          ? <Button type="primary" disabled={blocked} loading={submitting} onClick={() => { onUnlock(); onSlice(closedBoundaryPolygon(points)) }}>Cắt lại theo ranh giới đã duyệt</Button>
          : <Button type="primary" disabled={blocked || !!completed || !locked || points.length < 3 || blockOutside} loading={submitting} onClick={() => onSlice(closedBoundaryPolygon(points))}>{job?.status === 'FAILED' ? 'Cắt lại tiles' : 'Cắt tiles'}</Button>}
        {active || !!submitError || !!statusError ? <Button loading={checking} disabled={submitting} onClick={onRefresh}>Kiểm tra lại</Button> : null}
      </Space>
    </Flex>
  </>
}
