import type { FarmLocation } from './FarmLocationPicker'

export type AddressSuggestion = {
  id: string
  label: string
  subtitle?: string
  latitude: number
  longitude: number
  bounds: [[number, number], [number, number]] | null
}

// Bounding box phủ trọn Việt Nam (minLon, minLat, maxLon, maxLat) cho Photon autocomplete.
const VIETNAM_BBOX = '102.14,8.17,109.47,23.40'

function validLatLng(latitude: number, longitude: number): FarmLocation | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

/** Parse pasted coordinates (e.g. "10.9287, 108.1021", "10,9287; 108,1021", or a Google Maps URL with "@lat,lng"). */
export function parseCoordinateInput(raw: string): FarmLocation | null {
  const text = raw.trim()
  if (!text) return null

  const atMatch = text.match(/@([+-]?\d+(?:\.\d+)?),([+-]?\d+(?:\.\d+)?)/)
  if (atMatch) return validLatLng(Number(atMatch[1]), Number(atMatch[2]))

  const dotPair = text.match(/^([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)$/)
  if (dotPair) return validLatLng(Number(dotPair[1]), Number(dotPair[2]))

  const commaPair = text.match(/^([+-]?\d+(?:,\d+)?)\s*;\s*([+-]?\d+(?:,\d+)?)$/)
  if (commaPair) return validLatLng(Number(commaPair[1].replace(',', '.')), Number(commaPair[2].replace(',', '.')))

  return null
}

export function photonAutocompleteUrl(query: string): string {
  const params = new URLSearchParams({
    q: query.trim(),
    limit: '5',
    bbox: VIETNAM_BBOX,
  })
  return `https://photon.komoot.io/api/?${params.toString()}`
}

export function nominatimSearchUrl(query: string): string {
  const params = new URLSearchParams({
    format: 'jsonv2',
    countrycodes: 'vn',
    'accept-language': 'vi',
    limit: '5',
    q: query.trim(),
  })
  return `https://nominatim.openstreetmap.org/search?${params.toString()}`
}

function splitDisplayName(full: string): { label: string; subtitle?: string } {
  const comma = full.indexOf(',')
  if (comma <= 0) return { label: full }
  const label = full.slice(0, comma).trim()
  const subtitle = full.slice(comma + 1).trim()
  return subtitle ? { label, subtitle } : { label }
}

export function parsePhotonResults(payload: unknown): AddressSuggestion[] {
  const features = payload && typeof payload === 'object' ? (payload as { features?: unknown }).features : null
  if (!Array.isArray(features)) return []
  const items: AddressSuggestion[] = []
  const seen = new Set<string>()

  for (let i = 0; i < features.length; i++) {
    const feature = features[i] as { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> } | null
    const rawCoords = feature?.geometry?.coordinates
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue
    const coords = validLatLng(Number(rawCoords[1]), Number(rawCoords[0]))
    if (!coords) continue

    const props = feature?.properties ?? {}
    const str = (key: string) => (typeof props[key] === 'string' ? (props[key] as string).trim() : '')
    const streetLine = [str('housenumber'), str('street')].filter(Boolean).join(' ')
    const rawParts = [str('name'), streetLine, str('district'), str('locality'), str('city'), str('county'), str('state'), str('country')]
    const parts: string[] = []
    for (const part of rawParts) {
      if (part && !parts.some(existing => existing.toLowerCase() === part.toLowerCase())) parts.push(part)
    }
    if (parts.length === 0) continue

    const label = parts[0]
    const subtitle = parts.slice(1).join(', ') || undefined
    const dedupeKey = `${label.toLowerCase()}|${(subtitle ?? '').toLowerCase()}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    let bounds: [[number, number], [number, number]] | null = null
    if (Array.isArray(props.extent) && props.extent.length === 4) {
      const [lon1, lat1, lon2, lat2] = props.extent.map(Number)
      if ([lon1, lat1, lon2, lat2].every(Number.isFinite)) {
        bounds = [[Math.min(lat1, lat2), Math.min(lon1, lon2)], [Math.max(lat1, lat2), Math.max(lon1, lon2)]]
      }
    }

    const osmKey = props.osm_id != null ? `${str('osm_type') || 'P'}-${String(props.osm_id)}` : `photon-${i}`
    items.push({
      id: `${osmKey}-${i}`,
      label,
      subtitle,
      latitude: coords.latitude,
      longitude: coords.longitude,
      bounds,
    })
  }
  return items
}

export function parseNominatimResults(payload: unknown): AddressSuggestion[] {
  if (!Array.isArray(payload)) return []
  const items: AddressSuggestion[] = []
  for (let i = 0; i < payload.length; i++) {
    const row = payload[i] as Record<string, unknown> | null
    if (!row || typeof row !== 'object') continue
    const coords = validLatLng(Number(row.lat), Number(row.lon))
    const displayName = typeof row.display_name === 'string' ? row.display_name.trim() : ''
    if (!coords || !displayName) continue

    let bounds: [[number, number], [number, number]] | null = null
    if (Array.isArray(row.boundingbox) && row.boundingbox.length === 4) {
      const [south, north, west, east] = row.boundingbox.map(Number)
      if ([south, north, west, east].every(Number.isFinite) && south <= north && west <= east) {
        bounds = [[south, west], [north, east]]
      }
    }

    const { label, subtitle } = splitDisplayName(displayName)
    items.push({
      id: row.place_id != null ? String(row.place_id) : `result-${i}`,
      label,
      subtitle,
      latitude: coords.latitude,
      longitude: coords.longitude,
      bounds,
    })
  }
  return items
}

function directCoordinateSuggestion(raw: string): AddressSuggestion[] | null {
  const direct = parseCoordinateInput(raw)
  if (!direct) return null
  return [{
    id: 'direct-coordinate',
    label: `Tọa độ ${direct.latitude.toFixed(6)}, ${direct.longitude.toFixed(6)}`,
    subtitle: 'Nhảy thẳng tới tọa độ đã dán',
    latitude: direct.latitude,
    longitude: direct.longitude,
    bounds: null,
  }]
}

/** Gợi ý nhanh khi đang gõ (dùng Photon - hỗ trợ search-as-you-type trên dữ liệu OSM). */
export async function suggestFarmAddresses(
  query: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<AddressSuggestion[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const direct = directCoordinateSuggestion(trimmed)
  if (direct) return direct
  if (trimmed.length < 2) return []

  const response = await fetcher(photonAutocompleteUrl(trimmed), {
    signal,
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) return []
  return parsePhotonResults(await response.json())
}

/** Tìm chính xác khi bấm Tìm / Enter: ưu tiên Nominatim (địa giới hành chính VN), tự dự phòng Photon cho địa điểm / gõ không dấu. */
export async function searchFarmAddress(
  query: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<AddressSuggestion[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const direct = directCoordinateSuggestion(trimmed)
  if (direct) return direct

  let nominatimRateLimited = false
  try {
    const response = await fetcher(nominatimSearchUrl(trimmed), {
      signal,
      headers: { Accept: 'application/json' },
    })
    if (response.ok) {
      const results = parseNominatimResults(await response.json())
      if (results.length > 0) return results
    } else if (response.status === 429) {
      nominatimRateLimited = true
    }
  } catch (error) {
    if (signal?.aborted) throw error
  }

  const fallback = await suggestFarmAddresses(trimmed, signal, fetcher)
  if (fallback.length > 0) return fallback
  if (nominatimRateLimited) throw new Error('Tìm kiếm quá nhanh, vui lòng thử lại sau vài giây.')
  return []
}
