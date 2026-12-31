import { EnvironmentOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, AutoComplete, Button, Input, Modal, Segmented, Spin } from 'antd'
import { divIcon, type Map as LeafletMap, type Marker as LeafletMarker } from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import { apiRequest } from '../../api/client'
import type { FarmLocation } from './FarmLocationPicker'
import { directCoordinateSuggestion, geocodeSearchPath, normalizeGeocodeResults, type AddressSuggestion } from './farmLocationSearch'
import 'leaflet/dist/leaflet.css'

const pin = divIcon({ className: 'farm-location-pin', html: '<span></span>', iconSize: [28, 36], iconAnchor: [14, 36] })

type BaseLayer = 'osm' | 'satellite'

type FocusTarget = {
  id: number
  latitude: number
  longitude: number
  zoom: number
}

function MapSelection({ location, select }: {
  location: FarmLocation | null
  select: (location: FarmLocation) => void
}) {
  useMapEvents({
    click(event) {
      const point = event.latlng.wrap()
      select({ longitude: point.lng, latitude: point.lat })
    },
  })
  return location ? <Marker position={[location.latitude, location.longitude]} icon={pin} draggable title="Vị trí nông trại: kéo ghim để điều chỉnh" eventHandlers={{ dragend(event) {
    const point = (event.target as LeafletMarker).getLatLng().wrap()
    select({ longitude: point.lng, latitude: point.lat })
  } }} /> : null
}

function MapFocusController({ target }: { target: FocusTarget | null }) {
  const map = useMap()
  useEffect(() => {
    if (!target) return
    map.flyTo([target.latitude, target.longitude], target.zoom, { duration: 0.6 })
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
  const [baseLayer, setBaseLayer] = useState<BaseLayer>('osm')
  const [searching, setSearching] = useState(false)
  const [searchedOnce, setSearchedOnce] = useState(false)
  const [results, setResults] = useState<AddressSuggestion[]>([])
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  const [tileError, setTileError] = useState(false)
  const [tileAttempt, setTileAttempt] = useState(0)
  const map = useRef<LeafletMap | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const focusSeq = useRef(0)
  const skipNextSearchRef = useRef(Boolean(initialAddress))

  function focusSuggestion(item: AddressSuggestion, dropPin: boolean) {
    setFocusTarget({ id: ++focusSeq.current, latitude: item.latitude, longitude: item.longitude, zoom: item.zoom })
    if (dropPin) setLocation({ latitude: item.latitude, longitude: item.longitude })
  }

  function selectSuggestion(item: AddressSuggestion) {
    skipNextSearchRef.current = true
    setQuery(item.displayName)
    focusSuggestion(item, true)
  }

  async function fetchSuggestions(raw: string, autoFocusFirst: boolean) {
    const trimmed = raw.trim()
    const direct = directCoordinateSuggestion(trimmed)
    if (direct) {
      setResults([direct])
      setSearchedOnce(true)
      setSearching(false)
      if (autoFocusFirst) focusSuggestion(direct, false)
      return
    }
    if (trimmed.length < 2) {
      abortRef.current?.abort()
      setResults([])
      setSearchedOnce(false)
      setSearching(false)
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setSearching(true)
    try {
      const path = geocodeSearchPath(trimmed, 5)
      const items = path ? normalizeGeocodeResults(await apiRequest<unknown>(path, { signal: controller.signal })) : []
      if (controller.signal.aborted) return
      setResults(items)
      setSearchedOnce(true)
      if (autoFocusFirst && items[0]) focusSuggestion(items[0], false)
    } catch {
      if (controller.signal.aborted) return
      setResults([])
      setSearchedOnce(true)
    } finally {
      if (!controller.signal.aborted) setSearching(false)
    }
  }

  // Khi mở bản đồ mà chưa chọn tọa độ nhưng form đã nhập địa chỉ, tự đưa khung nhìn tới khu vực đó.
  useEffect(() => {
    if (!initial && initialAddress.trim().length >= 2) {
      void fetchSuggestions(initialAddress, true)
    }
    return () => { abortRef.current?.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Autocomplete debounce 350ms gọi GET /api/v3/catalog/geocode-search.
  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false
      return
    }
    const trimmed = query.trim()
    const direct = directCoordinateSuggestion(trimmed)
    if (direct) {
      setResults([direct])
      setSearchedOnce(true)
      setSearching(false)
      return
    }
    if (trimmed.length < 2) {
      abortRef.current?.abort()
      setResults([])
      setSearchedOnce(false)
      setSearching(false)
      return
    }
    const timer = window.setTimeout(() => { void fetchSuggestions(trimmed, false) }, 350)
    return () => { window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const options = useMemo(() => results.map(item => ({
    value: item.id,
    label: (
      <div className="farm-location-option">
        <EnvironmentOutlined className="farm-location-result-icon" />
        <span className="farm-location-result-text">
          <strong>{item.primary}</strong>
          {item.secondary ? <small>{item.secondary}</small> : null}
        </span>
      </div>
    ),
  })), [results])

  const trimmedQuery = query.trim()
  const notFoundContent = searching
    ? <div className="farm-location-search-empty"><Spin size="small" /> Đang tìm địa chỉ…</div>
    : searchedOnce && trimmedQuery.length >= 2
      ? <div className="farm-location-search-empty">Không tìm thấy địa chỉ phù hợp. Thử nhập ngắn gọn hơn (xã, huyện, tỉnh).</div>
      : null

  return <Modal open title="Chọn vị trí nông trại" width={780} okText="Dùng vị trí này" cancelText="Hủy" okButtonProps={{ disabled: !location }} onCancel={close} onOk={() => { if (location) select(location) }}>
    <p>Tìm địa chỉ, bấm vào bản đồ hoặc kéo ghim đến nông trại. Có thể lăn chuột hoặc dùng nút + / − để phóng to, thu nhỏ.</p>
    <div className="farm-location-toolbar">
      <AutoComplete
        className="farm-location-autocomplete"
        value={query}
        options={options}
        notFoundContent={notFoundContent}
        onChange={value => { setQuery(value) }}
        onSelect={selectedId => {
          const picked = results.find(item => item.id === selectedId)
          if (picked) selectSuggestion(picked)
        }}
      >
        <Input
          allowClear
          prefix={<SearchOutlined />}
          suffix={searching ? <Spin size="small" /> : undefined}
          placeholder="Nhập địa chỉ, xã/huyện hoặc tên địa điểm để tìm nhanh (vd: Hàm Thuận Nam, Bình Thuận)"
          aria-label="Tìm địa chỉ hoặc tọa độ trên bản đồ"
        />
      </AutoComplete>
      <Segmented<BaseLayer>
        aria-label="Chọn lớp nền bản đồ"
        value={baseLayer}
        onChange={value => { setBaseLayer(value); setTileError(false) }}
        options={[
          { value: 'osm', label: 'Bản đồ' },
          { value: 'satellite', label: 'Vệ tinh' },
        ]}
      />
    </div>
    {tileError ? <Alert type="warning" showIcon title="Một số ảnh nền chưa tải được. Thử tải lại bản đồ." description="Tọa độ và ghim vẫn được giữ lại. Nếu nền còn trống, đóng bản đồ và dùng vị trí hiện tại hoặc nhập tọa độ." action={<Button htmlType="button" onClick={() => { setTileError(false); setTileAttempt(attempt => attempt + 1) }}>Tải lại bản đồ</Button>} /> : null}
    <div className="farm-location-map" role="region" aria-label="Bản đồ chọn vị trí nông trại">
      <MapContainer ref={map} center={initial ? [initial.latitude, initial.longitude] : [14, 108]} zoom={initial ? 16 : 5} maxZoom={19} scrollWheelZoom zoomControl={false}>
        <ZoomControl zoomInTitle="Phóng to" zoomOutTitle="Thu nhỏ" />
        {baseLayer === 'osm' ? (
          <TileLayer
            key={`osm-${tileAttempt}`}
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; Người đóng góp cho <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
            maxZoom={19}
            maxNativeZoom={19}
            eventHandlers={{ tileerror() { setTileError(true) }, tileload() { setTileError(false) } }}
          />
        ) : (
          <>
            <TileLayer
              key={`sat-${tileAttempt}`}
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              attribution="Esri, Maxar, Earthstar Geographics"
              maxZoom={19}
              maxNativeZoom={17}
              eventHandlers={{ tileerror() { setTileError(true) }, tileload() { setTileError(false) } }}
            />
            <TileLayer
              key={`sat-labels-${tileAttempt}`}
              url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
              maxNativeZoom={17}
            />
          </>
        )}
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
