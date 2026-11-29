import { Button } from 'antd'
import type { FitBoundsOptions, LatLngBoundsExpression } from 'leaflet'
import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

export const ownerMapFitOptions: FitBoundsOptions = { padding: [24, 24], maxZoom: 21 }

export function OwnerMapViewport({ bounds, position }: { bounds: LatLngBoundsExpression; position?: [number, number] }) {
  const map = useMap()
  const [latitude, longitude] = position ?? []
  useEffect(() => {
    if (latitude !== undefined && longitude !== undefined) {
      map.panInside([latitude, longitude], { padding: [30, 30] })
    }
  }, [map, latitude, longitude])

  return <Button size="small" className="owner-plant-map__reset" onClick={event => {
    event.stopPropagation()
    map.fitBounds(bounds, ownerMapFitOptions)
  }}>Về khu vườn</Button>
}
