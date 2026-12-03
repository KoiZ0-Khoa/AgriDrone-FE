import 'leaflet/dist/leaflet.css'
import { CircleMarker, MapContainer, Polygon } from 'react-leaflet'
import type { LatLngBoundsExpression, LatLngTuple } from 'leaflet'
import { MapBaseLayers } from '../../components/MapBaseLayers'
import type { MapPlant } from '../baseMaps/types'
import type { GeoJsonPolygon } from './types'

// Bản đồ xem nhanh ở trang chi tiết nông trại: ranh giới đã duyệt + trụ cây của bản đồ nền mới nhất, hoặc chỉ ghim tâm
// khi vườn chưa có bản đồ. Tách file riêng và lazy-load để trang không kéo Leaflet khi render phía server (test SSR).
export default function FarmOverviewMap({ center, boundary, plants, pending }: {
  center: LatLngTuple | null; boundary: GeoJsonPolygon | null; plants: MapPlant[]; pending?: boolean
}) {
  const ring: LatLngTuple[] = boundary?.coordinates[0]?.map(([lon, lat]) => [lat, lon] as LatLngTuple) ?? []
  const points: LatLngTuple[] = ring.length ? ring : plants.map(plant => [plant.lat, plant.lon] as LatLngTuple)
  const bounds: LatLngBoundsExpression | undefined = points.length > 1 ? points : undefined
  const view = bounds ? { bounds, boundsOptions: { padding: [24, 24] as [number, number] } } : { center: center ?? points[0] ?? [10.8, 106.7], zoom: 17 }
  return (
    <MapContainer {...view} className="farm-overview-leaflet" scrollWheelZoom={false} maxZoom={22} preferCanvas attributionControl>
      <MapBaseLayers />
      {ring.length ? <Polygon positions={ring} pathOptions={{ color: '#ffffff', weight: 2, dashArray: '6 4', fillColor: '#0c8c5e', fillOpacity: 0.12 }} /> : null}
      {plants.map(plant => <CircleMarker key={plant.plantId} center={[plant.lat, plant.lon]} radius={3.5} pathOptions={{ color: '#ffffff', weight: 1, fillColor: '#0c8c5e', fillOpacity: 0.95 }} />)}
      {pending && center ? <CircleMarker center={center} radius={34} pathOptions={{ color: '#ffffff', weight: 2, dashArray: '4 4', fillColor: '#0c8c5e', fillOpacity: 0.15 }} /> : null}
      {center && !plants.length ? <CircleMarker center={center} radius={8} pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#c2410c', fillOpacity: 1 }} /> : null}
    </MapContainer>
  )
}
