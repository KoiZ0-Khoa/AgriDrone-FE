import { SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Modal, Space } from 'antd'
import { divIcon, type Map as LeafletMap, type Marker as LeafletMarker } from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { LayersControl, MapContainer, Marker, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import type { FarmLocation } from './FarmLocationPicker'
import { searchFarmAddress, type AddressSuggestion } from './farmLocationSearch'
import 'leaflet/dist/leaflet.css'

const pin = divIcon({ className: 'farm-location-pin', html: '<span></span>', iconSize: [28, 36], iconAnchor: [14, 36] })

type FocusTarget = {
  id: number
  latitude: number
  longitude: number
  bounds: [[number, number], [number, number]] | null
}

function MapSelection({ location, select }: { location: FarmLocation | null; select: (location: FarmLocation) => void }) {
  useMapEvents({ click(event) { const point = event.latlng.wrap(); select({ longitude: point.lng, latitude: point.lat }) } })
  return location ? <Marker position={[location.latitude, location.longitude]} icon={pin} draggable title="Vị trí nông trại: kéo ghim để điều chỉnh" eventHandlers={{ dragend(event) {
    const point = (event.target as LeafletMarker).getLatLng().wrap()
    select({ longitude: point.lng, latitude: point.lat })
  } }} /> : null
}

function MapFocusController({ target }: { target: FocusTarget | null }) {
  const map = useMap()
  useEffect(() => {
    if (!target) return
    if (target.bounds) {
      const [[south, west], [north, east]] = target.bounds
      const span = Math.max(Math.abs(north - south), Math.abs(east - west))
      if (span >= 0.005) {
        map.fitBounds(target.bounds, { padding: [24, 24], maxZoom: 16, animate: true })
        return
      }
    }
    map.flyTo([target.latitude, target.longitude], 16, { duration: 0.6 })
  }, [map, target])
  return null
}

export default function FarmLocationMap({ initial, initialAddress = '', close, select }: {
  initial: FarmLocation | null
  initialAddress?: string
  close: () => void
  select: (location: FarmLocation) => void
}) {
  const [location, setLocation] = useState(initial)
  const [query, setQuery] = useState(initialAddress)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [results, setResults] = useState<AddressSuggestion[]>([])
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  const [tileError, setTileError] = useState(false)
  const [tileAttempt, setTileAttempt] = useState(0)
  const map = useRef<LeafletMap | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const focusSeq = useRef(0)

  function moveToSuggestion(item: AddressSuggestion, dropPin: boolean) {
    setFocusTarget({ id: ++focusSeq.current, latitude: item.latitude, longitude: item.longitude, bounds: item.bounds })
    if (dropPin) setLocation({ latitude: item.latitude, longitude: item.longitude })
  }

  async function runSearch(rawQuery: string, dropPinOnFirst: boolean) {
    const trimmed = rawQuery.trim()
    if (!trimmed) {
      setResults([])
      setSearchError('Nhập địa chỉ (xã, huyện, tỉnh) hoặc dán tọa độ để tìm.')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setSearching(true)
    setSearchError('')
    try {
      const items = await searchFarmAddress(trimmed, controller.signal)
      if (controller.signal.aborted) return
      if (items.length === 0) {
        setResults([])
        setSearchError('Không tìm thấy địa chỉ này. Thử nhập ngắn gọn hơn theo xã, huyện, tỉnh.')
        return
      }
      moveToSuggestion(items[0], dropPinOnFirst)
      setResults(items.length > 1 || !dropPinOnFirst ? items : [])
    } catch (error) {
      if (controller.signal.aborted) return
      setResults([])
      setSearchError(error instanceof Error ? error.message : 'Không thể tìm địa chỉ lúc này.')
    } finally {
      if (!controller.signal.aborted) setSearching(false)
    }
  }

  // Khi mở bản đồ mà chưa chọn tọa độ nhưng đã có địa chỉ nông trại, tự đưa bản đồ tới khu vực đó để khỏi phải kéo tìm.
  useEffect(() => {
    if (!initial && initialAddress) {
      void runSearch(initialAddress, false)
    }
    return () => { abortRef.current?.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <Modal open title="Chọn vị trí nông trại" width={760} okText="Dùng vị trí này" cancelText="Hủy" okButtonProps={{ disabled: !location }} onCancel={close} onOk={() => { if (location) select(location) }}>
    <p>Tìm địa chỉ hoặc bấm vào bản đồ, kéo ghim đến nông trại. Lăn chuột hoặc dùng nút + / − để phóng to, thu nhỏ.</p>
    <div className="farm-location-search">
      <Space.Compact style={{ width: '100%' }}>
        <Input
          value={query}
          allowClear
          placeholder="Nhập xã, huyện, tỉnh hoặc dán tọa độ (vd: 10.928, 108.102)"
          aria-label="Tìm địa chỉ hoặc tọa độ trên bản đồ"
          onChange={event => {
            setQuery(event.target.value)
            if (searchError) setSearchError('')
          }}
          onPressEnter={event => {
            event.preventDefault()
            void runSearch(query, true)
          }}
        />
        <Button htmlType="button" type="primary" icon={<SearchOutlined />} loading={searching} onClick={() => { void runSearch(query, true) }}>Tìm</Button>
      </Space.Compact>
      {searchError ? <p className="farm-location-search-status is-error" role="status">{searchError}</p> : null}
      {results.length > 0 ? <ul className="farm-location-results" aria-label="Kết quả tìm địa chỉ">
        {results.map(item => <li key={item.id}>
          <button type="button" onClick={() => { moveToSuggestion(item, true); setResults([]) }}>
            <span>{item.label}</span>
            <small>{item.latitude.toFixed(5)}, {item.longitude.toFixed(5)}</small>
          </button>
        </li>)}
      </ul> : null}
    </div>
    {tileError ? <Alert type="warning" showIcon title="Một số ảnh nền chưa tải được. Thử tải lại bản đồ." description="Tọa độ và ghim vẫn được giữ lại. Nếu nền còn trống, đóng bản đồ và dùng vị trí hiện tại hoặc nhập tọa độ." action={<Button htmlType="button" onClick={() => { setTileError(false); setTileAttempt(attempt => attempt + 1) }}>Tải lại bản đồ</Button>} /> : null}
    <div className="farm-location-map" role="region" aria-label="Bản đồ chọn vị trí nông trại">
      <MapContainer ref={map} center={initial ? [initial.latitude, initial.longitude] : [14, 108]} zoom={initial ? 16 : 5} maxZoom={19} scrollWheelZoom zoomControl={false}>
        <ZoomControl zoomInTitle="Phóng to" zoomOutTitle="Thu nhỏ" />
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked name="Bản đồ">
            <TileLayer
              key={`osm-${tileAttempt}`}
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; Người đóng góp cho <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
              maxZoom={19}
              maxNativeZoom={19}
              eventHandlers={{ tileerror() { setTileError(true) }, tileload() { setTileError(false) } }}
            />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name="Vệ tinh">
            <TileLayer
              key={`sat-${tileAttempt}`}
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              attribution="Esri, Maxar, Earthstar Geographics"
              maxZoom={19}
              maxNativeZoom={17}
              eventHandlers={{ tileerror() { setTileError(true) }, tileload() { setTileError(false) } }}
            />
          </LayersControl.BaseLayer>
        </LayersControl>
        <MapFocusController target={focusTarget} />
        <MapSelection location={location} select={setLocation} />
      </MapContainer>
    </div>
    <div className="farm-location-map-summary" aria-live="polite">
      {location ? <span>Kinh độ: <strong>{location.longitude.toFixed(7)}</strong> · Vĩ độ: <strong>{location.latitude.toFixed(7)}</strong></span> : <span>Chưa chọn vị trí nông trại.</span>}
      <Button htmlType="button" onClick={() => { const point = map.current?.getCenter().wrap(); if (point) setLocation({ longitude: point.lng, latitude: point.lat }) }}>Chọn tâm bản đồ</Button>
    </div>
    <p className="form-hint">Đây là vị trí tham khảo. Quản lý phụ trách sẽ xác minh ranh giới nông trại.</p>
  </Modal>
}
