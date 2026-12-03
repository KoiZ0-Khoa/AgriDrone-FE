import 'leaflet/dist/leaflet.css'
import '../baseMaps/baseMaps.css'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Segmented } from 'antd'
import { divIcon, type LatLng, type Marker as LeafletMarker } from 'leaflet'
import { useState } from 'react'
import { CircleMarker, ImageOverlay, MapContainer, Marker, Polygon, Tooltip, useMapEvents } from 'react-leaflet'
import { MapBaseLayers } from '../../components/MapBaseLayers'
import { readableCode } from '../../components/RecordReference'
import { getMapVersion, getMapVersions } from '../baseMaps/api'
import { isReleasedMap, previewUrl, viewerBounds } from '../baseMaps/workflow'
import { getOrthophotoStatus } from '../missions/missionApi'
import { isWithinOrthophotoBounds } from '../missions/missionWorkflow'
import { getFarmContext } from './farmOperationsApi'
import type { BaseMapDraft, MappingCandidate } from './baseMapTypes'
import { reviewMapPosition, stateToken, validGuid, type ReviewMapPosition } from './baseMapWorkflow'
import { StatusNote } from '../../components/StatusNote'

// Số phiên bản cũ đã phát hành hiện thành tab ảnh để so sánh với ảnh đợt bay đang duyệt.
const OLDER_VERSION_TABS = 3
const shortDate = (value: string | null) => value ? new Date(value).toLocaleDateString('vi-VN') : null

const positionIcon = divIcon({
  className: 'base-map-edit-marker', html: '<span aria-hidden="true">+</span>', iconSize: [32, 32], iconAnchor: [16, 16],
})

function PickPosition({ pick }: { pick: (position: LatLng) => boolean }) {
  useMapEvents({ click: event => { pick(event.latlng) } })
  return null
}

type Props = {
  token: string
  draft: BaseMapDraft
  candidate: MappingCandidate
  selected: ReviewMapPosition | null
  disabled: boolean
  onPick: (position: ReviewMapPosition) => void
  onReset: () => void
}

export default function DraftCandidatePositionMap({ token, draft, candidate, selected, disabled, onPick, onReset }: Props) {
  const { farmId, sourceMissionId, farmBoundaryVersionId } = draft
  const canReadImage = !!sourceMissionId && validGuid(sourceMissionId)
  const image = useQuery({
    queryKey: ['draft-review-orthophoto', farmId, sourceMissionId],
    queryFn: ({ signal }) => getOrthophotoStatus(token, farmId, sourceMissionId!, signal),
    enabled: canReadImage, retry: false, refetchOnWindowFocus: false,
  })
  const farmContext = useQuery({
    queryKey: ['manager-farm-context', farmId],
    queryFn: ({ signal }) => getFarmContext(token, farmId, signal),
    enabled: !!farmBoundaryVersionId, retry: false, refetchOnWindowFocus: false,
  })
  // Ảnh các phiên bản cũ đã phát hành: chỉ để xem đối chiếu, không chọn vị trí trên ảnh cũ.
  const versions = useQuery({
    queryKey: ['existing-plant-picker-versions', farmId],
    queryFn: ({ signal }) => getMapVersions(token, farmId, false, signal),
    retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  })
  const olderVersions = (versions.data ?? [])
    .filter(item => isReleasedMap(item.status) && item.versionId.toLowerCase() !== draft.draftId.toLowerCase() && item.versionNumber < draft.versionNumber)
    .sort((a, b) => b.versionNumber - a.versionNumber)
    .slice(0, OLDER_VERSION_TABS)
  const [view, setView] = useState<string>('current')
  const viewing = olderVersions.find(item => item.versionId === view) ?? null
  const oldMap = useQuery({
    queryKey: ['existing-plant-picker-map', farmId, viewing?.versionId],
    queryFn: ({ signal }) => getMapVersion(token, farmId, viewing!.versionId, signal),
    enabled: !!viewing, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  })
  const oldMissionId = oldMap.data?.sourceMissionId ?? viewing?.sourceMissionId ?? null
  const oldImage = useQuery({
    queryKey: ['draft-review-orthophoto', farmId, oldMissionId],
    queryFn: ({ signal }) => getOrthophotoStatus(token, farmId, oldMissionId!, signal),
    enabled: !!viewing && !!oldMissionId && validGuid(oldMissionId), retry: false, refetchOnWindowFocus: false,
  })
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [outsideImage, setOutsideImage] = useState(false)
  const photo = image.data?.status === 'COMPLETED' ? image.data : null
  const photoBounds = photo?.bounds ?? null
  const imageBounds = viewerBounds({ bounds: photoBounds, plants: [], boundaryGeoJson: null })
  const url = imageBounds ? previewUrl(photo?.previewUrl ?? null) : null
  const ready = !!url && loadedUrl === url && failedUrl !== url
  const oldPhoto = oldImage.data?.status === 'COMPLETED' ? oldImage.data : null
  const oldBounds = viewing ? viewerBounds({ bounds: oldPhoto?.bounds ?? oldMap.data?.bounds ?? null, plants: [], boundaryGeoJson: null }) : null
  const oldUrl = oldBounds ? previewUrl(oldPhoto?.previewUrl ?? oldMap.data?.previewUrl ?? null) : null
  const oldLoading = !!viewing && (oldMap.isPending || (!!oldMissionId && oldImage.isPending))
  const oldReady = !!oldUrl && loadedUrl === oldUrl && failedUrl !== oldUrl
  const oldPlants = viewing ? (oldMap.data?.plants ?? []).filter(plant => stateToken(plant.lifecycleStatus) === 'ACTIVE' && reviewMapPosition(plant.lat, plant.lon)) : []
  const shownUrl = viewing ? oldUrl : url
  const shownBounds = viewing ? oldBounds : imageBounds
  // Chỉ chọn vị trí trên ảnh của đợt bay đang duyệt; tọa độ chọn được kiểm tra theo phạm vi ảnh đó.
  const editing = ready && !disabled && !viewing
  const saved = reviewMapPosition(candidate.correctedLatitude ?? candidate.latitude, candidate.correctedLongitude ?? candidate.longitude)
  const point = selected ?? saved
  const changed = !!selected && (selected[0] !== saved?.[0] || selected[1] !== saved?.[1])
  const boundary = farmContext.data?.approvedBoundary
  const rings = boundary && boundary.id.toLowerCase() === farmBoundaryVersionId?.toLowerCase()
    ? boundary.geometry?.coordinates.map(ring => ring.map(([lon, lat]): ReviewMapPosition => [lat, lon]))
    : undefined

  function pick(position: LatLng) {
    if (!editing || !photoBounds) return false
    if (!isWithinOrthophotoBounds(position.lat, position.lng, photoBounds)) {
      setOutsideImage(true)
      return false
    }
    const coordinates = reviewMapPosition(position.lat, position.lng)
    if (!coordinates) return false
    setOutsideImage(false)
    onPick(coordinates)
    return true
  }

  if (!point && !imageBounds) return <StatusNote tone={image.isFetching ? 'progress' : 'neutral'} title={image.isFetching ? 'Đang tải ảnh trực giao…' : 'Chưa có tọa độ để mở bản đồ.'} />

  return <section className="draft-position-section" aria-label="Bản đồ chỉnh vị trí trụ">
    <div className="draft-position-toolbar">
      <p className="form-hint">{viewing
        ? oldLoading ? `Đang tải ảnh phiên bản ${viewing.versionNumber}…`
          : oldReady ? `Đang xem ảnh phiên bản ${viewing.versionNumber}${shortDate(viewing.flightDate) ? ` (bay ${shortDate(viewing.flightDate)})` : ''}. Chấm vàng là cây của phiên bản này, chấm xanh là điểm của đợt đang duyệt. Chuyển về ảnh đợt này để chỉnh vị trí.`
          : `Phiên bản ${viewing.versionNumber} chưa có ảnh trực giao hiển thị được. Vẫn xem được vị trí cây của phiên bản này (chấm vàng).`
        : ready
        ? 'Bấm trên ảnh hoặc kéo ghim cam để đặt vị trí mới. Vòng xanh rỗng là vị trí đã lưu. Rê chuột lên trụ cạnh bên để xem hàng và cột.'
        : image.isFetching || (url && failedUrl !== url)
          ? 'Đang tải ảnh trực giao…'
          : 'Chưa tải được ảnh trực giao. Bạn có thể xem các điểm trụ trên bản đồ.'}</p>
      {ready || changed ? <Button disabled={disabled || !changed} onClick={() => { setOutsideImage(false); onReset() }}>Về vị trí đã lưu</Button> : null}
      {canReadImage && !ready && !image.isFetching && (!url || failedUrl === url) ? <Button onClick={() => {
        setLoadedUrl(null)
        setFailedUrl(null)
        void image.refetch()
      }}>Tải lại ảnh</Button> : null}
    </div>
    {olderVersions.length ? <Segmented className="workflow-toolbar" block value={viewing ? viewing.versionId : 'current'} onChange={value => { setOutsideImage(false); setView(String(value)) }}
      options={[{ value: 'current', label: `Ảnh đợt này (V${draft.versionNumber})` }, ...olderVersions.map(item => ({
        value: item.versionId, label: `Ảnh V${item.versionNumber}${shortDate(item.flightDate) ? ` · ${shortDate(item.flightDate)}` : ''}`,
      }))]} /> : null}
    {outsideImage ? <Alert className="workflow-notice" type="warning" showIcon title="Chọn vị trí nằm trong ảnh trực giao." /> : null}
    <div className={`base-map-canvas draft-position-canvas${editing ? ' is-selecting-position' : ''}`}>
      <MapContainer {...(point ? { center: point, zoom: 21 } : { bounds: imageBounds! })} maxZoom={22} scrollWheelZoom={false} style={{ width: '100%', height: '100%' }}>
        <MapBaseLayers />
        {shownUrl && shownBounds && failedUrl !== shownUrl ? <ImageOverlay key={shownUrl} url={shownUrl} bounds={shownBounds} eventHandlers={{
          load: () => setLoadedUrl(shownUrl), error: () => setFailedUrl(shownUrl),
        }} /> : null}
        {oldPlants.map(plant => <CircleMarker key={`old:${plant.plantId}`} center={[plant.lat, plant.lon]} radius={6} bubblingMouseEvents={false}
          pathOptions={{ color: '#b7791f', fillColor: '#f6c344', fillOpacity: 0.9, weight: 2 }}>
          <Tooltip direction="top">{readableCode(plant.plantCode) ?? plant.plantCode} · Hàng {plant.row}, cột {plant.col} (V{viewing?.versionNumber})</Tooltip>
        </CircleMarker>)}
        {rings?.length ? <Polygon positions={rings} pathOptions={{ color: '#067454', fillOpacity: 0, weight: 2, dashArray: '5 5' }} interactive={false} /> : null}
        {draft.candidates.filter(item => item.candidateId !== candidate.candidateId && stateToken(item.reviewDecision) !== 'REJECT').map(item => {
          const center = reviewMapPosition(item.correctedLatitude ?? item.latitude, item.correctedLongitude ?? item.longitude)
          if (!center) return null
          return <CircleMarker key={item.candidateId} center={center} radius={5} bubblingMouseEvents={false}
            pathOptions={{ color: '#fff', fillColor: '#08775b', fillOpacity: 1, weight: 1 }}>
            <Tooltip direction="top">{readableCode(item.treeId) ?? 'Trụ nhận diện'} · Hàng {item.correctedRowIndex ?? item.proposedRowIndex ?? '—'}, cột {item.correctedColumnIndex ?? item.proposedColumnIndex ?? '—'}</Tooltip>
          </CircleMarker>
        })}
        {saved ? <CircleMarker center={saved} radius={18} pathOptions={{ color: '#067454', fill: false, weight: 3 }} interactive={false} /> : null}
        {point ? <Marker position={point} icon={positionIcon} draggable={editing} title="Vị trí đang chọn"
          eventHandlers={{ dragend: event => {
            const marker = event.target as LeafletMarker
            if (!pick(marker.getLatLng())) marker.setLatLng(point)
          } }} /> : null}
        {editing ? <PickPosition pick={pick} /> : null}
      </MapContainer>
    </div>
  </section>
}
