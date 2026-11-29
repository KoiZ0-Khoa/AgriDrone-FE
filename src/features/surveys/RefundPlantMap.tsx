import { Alert, Button } from 'antd'
import { CircleMarker, GeoJSON, ImageOverlay, MapContainer, Marker, Tooltip } from 'react-leaflet'
import { divIcon, type LatLngTuple } from 'leaflet'
import { MapBaseLayers } from '../../components/MapBaseLayers'
import { ownerMapFitOptions } from '../../components/OwnerMapViewport'
import { mapBoundary } from '../baseMaps/workflow'
import type { RefundFarmPlant } from './qualityRefundApi'
import type { PublishedMapPreview } from './usePublishedMapPreview'
import 'leaflet/dist/leaflet.css'
import './farm-location.css'
import './ownerPlantMap.css'

const warningIcon = divIcon({ className: 'refund-map-warning', html: '<span aria-hidden="true">!</span>', iconSize: [16, 16], iconAnchor: [8, 8] })
const selectedWarningIcon = divIcon({ ...warningIcon.options, className: 'refund-map-warning is-selected' })

export default function RefundPlantMap({ plants, selected, disabled, suspectedIds, preview, boundaryGeoJson, toggle }: {
  plants: RefundFarmPlant[]; selected: string[]; disabled: boolean; suspectedIds: ReadonlySet<string>
  preview?: PublishedMapPreview; boundaryGeoJson?: string | null; toggle: (id: string) => void
}) {
  const points = plants.flatMap(plant => plant.lat != null && plant.lon != null && Math.abs(plant.lat) <= 90 && Math.abs(plant.lon) <= 180
    ? [{ plant, position: [plant.lat, plant.lon] as LatLngTuple }] : [])
  const selectedIds = new Set(selected)
  const image = preview?.image
  const boundary = mapBoundary(boundaryGeoJson ?? null)
  if (!points.length) return <p className="form-hint">Chưa có tọa độ hợp lệ. Bạn có thể chọn trụ từ danh sách.</p>
  return <>
    {preview?.unavailable ? <Alert type="warning" showIcon title="Chưa tải được ảnh trực giao"
      action={<Button size="small" loading={preview.loading} onClick={preview.retry}>Tải lại ảnh</Button>} /> : null}
    <div className="farm-location-map owner-plant-map__canvas" role="region" aria-label="Bản đồ vị trí trụ">
      <MapContainer bounds={points.map(point => point.position)} boundsOptions={ownerMapFitOptions} maxZoom={22} preferCanvas>
        <MapBaseLayers />
        {preview && image ? <ImageOverlay key={image.url} url={image.url} bounds={image.bounds}
          eventHandlers={{ error: () => preview.onImageError(image.url) }} /> : null}
        {boundary ? <GeoJSON data={boundary} interactive={false} style={{ color: '#0c8c5e', fillOpacity: 0.03, weight: 2 }} /> : null}
        {points.map(({ plant, position }) => {
          const checked = selectedIds.has(plant.id)
          const suspected = suspectedIds.has(plant.id.toLowerCase())
          const grid = plant.row != null && plant.col != null ? ` · Hàng ${plant.row}, cột ${plant.col}` : ''
          const label = `${plant.plantCode}${grid}${suspected ? ' · Nghi bệnh' : ''}`
          const eventHandlers = { click: () => { if (!disabled) toggle(plant.id) } }
          return suspected
            ? <Marker key={plant.id} position={position} icon={checked ? selectedWarningIcon : warningIcon} title={label} eventHandlers={eventHandlers}>
              <Tooltip>{label}</Tooltip>
            </Marker>
            : <CircleMarker key={plant.id} center={position} radius={checked ? 8 : 5} pathOptions={{ color: checked ? '#1b54b8' : '#146d4c', fillOpacity: 0.8 }} eventHandlers={eventHandlers}>
              <Tooltip>{label}</Tooltip>
            </CircleMarker>
        })}
      </MapContainer>
    </div>
    {suspectedIds.size > 0 ? <p className="refund-map-legend">
      <span className="refund-map-warning" aria-hidden="true"><span>!</span></span> Trụ có dấu hiệu nghi bệnh trong kết quả đã phát hành
    </p> : null}
  </>
}
