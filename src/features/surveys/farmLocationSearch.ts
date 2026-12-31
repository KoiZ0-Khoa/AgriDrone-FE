import type { FarmLocation } from './FarmLocationPicker'

export type GeocodeSearchItem = {
  displayName?: string
  addressLine1?: string
  addressLine2?: string
  latitude: number
  longitude: number
  city?: string
  state?: string
  country?: string
  resultType?: string
}

export type AddressSuggestion = {
  id: string
  displayName: string
  primary: string
  secondary?: string
  latitude: number
  longitude: number
  zoom: number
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

/** Map BE Geoapify `resultType` to an appropriate Leaflet zoom level. */
export function zoomForResultType(resultType?: string | null): number {
  switch ((resultType ?? '').trim().toLowerCase()) {
    case 'building':
    case 'street':
    case 'amenity':
      return 16
    case 'suburb':
    case 'village':
    case 'postcode':
      return 14
    case 'city':
    case 'county':
    case 'state':
      return 12
    default:
      return 14
  }
}

/** Build BE geocode search path when query has at least 2 characters. */
export function geocodeSearchPath(query: string, limit = 5): string | null {
  const trimmed = query.trim()
  if (trimmed.length < 2) return null
  const clampedLimit = Math.min(8, Math.max(1, Math.trunc(limit)))
  const params = new URLSearchParams({ q: trimmed, limit: String(clampedLimit) })
  return `/api/v3/catalog/geocode-search?${params.toString()}`
}

export function directCoordinateSuggestion(raw: string): AddressSuggestion | null {
  const direct = parseCoordinateInput(raw)
  if (!direct) return null
  const text = `${direct.latitude.toFixed(6)}, ${direct.longitude.toFixed(6)}`
  return {
    id: `coord:${text}`,
    displayName: text,
    primary: `Tọa độ ${text}`,
    secondary: 'Nhảy thẳng tới tọa độ đã dán',
    latitude: direct.latitude,
    longitude: direct.longitude,
    zoom: 16,
  }
}

export function normalizeGeocodeResults(payload: unknown): AddressSuggestion[] {
  if (!Array.isArray(payload)) return []
  const items: AddressSuggestion[] = []
  for (let i = 0; i < payload.length; i++) {
    const row = payload[i] as Partial<GeocodeSearchItem> | null
    if (!row || typeof row !== 'object') continue
    const coords = validLatLng(Number(row.latitude), Number(row.longitude))
    if (!coords) continue
    const displayName = typeof row.displayName === 'string' ? row.displayName.trim() : ''
    const line1 = typeof row.addressLine1 === 'string' ? row.addressLine1.trim() : ''
    const line2 = typeof row.addressLine2 === 'string' ? row.addressLine2.trim() : ''
    const primary = line1 || displayName
    if (!primary) continue
    const secondary = line2 && line2.toLowerCase() !== primary.toLowerCase() ? line2 : undefined
    items.push({
      id: `${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}:${i}`,
      displayName: displayName || (secondary ? `${primary}, ${secondary}` : primary),
      primary,
      secondary,
      latitude: coords.latitude,
      longitude: coords.longitude,
      zoom: zoomForResultType(row.resultType),
    })
  }
  return items
}
