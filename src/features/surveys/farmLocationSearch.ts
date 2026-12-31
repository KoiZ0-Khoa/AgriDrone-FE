import type { FarmLocation } from './FarmLocationPicker'

export type AddressSuggestion = {
  id: string
  label: string
  latitude: number
  longitude: number
  bounds: [[number, number], [number, number]] | null
}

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

export function parseNominatimResults(payload: unknown): AddressSuggestion[] {
  if (!Array.isArray(payload)) return []
  const items: AddressSuggestion[] = []
  for (let i = 0; i < payload.length; i++) {
    const row = payload[i] as Record<string, unknown> | null
    if (!row || typeof row !== 'object') continue
    const coords = validLatLng(Number(row.lat), Number(row.lon))
    const label = typeof row.display_name === 'string' ? row.display_name.trim() : ''
    if (!coords || !label) continue

    let bounds: [[number, number], [number, number]] | null = null
    if (Array.isArray(row.boundingbox) && row.boundingbox.length === 4) {
      const [south, north, west, east] = row.boundingbox.map(Number)
      if ([south, north, west, east].every(Number.isFinite) && south <= north && west <= east) {
        bounds = [[south, west], [north, east]]
      }
    }

    items.push({
      id: row.place_id != null ? String(row.place_id) : `result-${i}`,
      label,
      latitude: coords.latitude,
      longitude: coords.longitude,
      bounds,
    })
  }
  return items
}

export async function searchFarmAddress(
  query: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<AddressSuggestion[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const direct = parseCoordinateInput(trimmed)
  if (direct) {
    return [{
      id: 'direct-coordinate',
      label: `Tọa độ ${direct.latitude.toFixed(6)}, ${direct.longitude.toFixed(6)}`,
      latitude: direct.latitude,
      longitude: direct.longitude,
      bounds: null,
    }]
  }

  const response = await fetcher(nominatimSearchUrl(trimmed), {
    signal,
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    if (response.status === 429) throw new Error('Tìm kiếm quá nhanh, vui lòng thử lại sau vài giây.')
    throw new Error('Không thể tìm địa chỉ lúc này. Bạn có thể kéo bản đồ để chọn vị trí.')
  }
  return parseNominatimResults(await response.json())
}
