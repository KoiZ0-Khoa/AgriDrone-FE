import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = ts.transpileModule(
  readFileSync(new URL('../src/features/surveys/farmLocationSearch.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } },
).outputText
const {
  parseCoordinateInput,
  photonAutocompleteUrl,
  nominatimSearchUrl,
  parsePhotonResults,
  parseNominatimResults,
  suggestFarmAddresses,
  searchFarmAddress,
} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

test('parseCoordinateInput recognizes lat/lng pairs and Google Maps URLs while ignoring addresses', () => {
  assert.deepEqual(parseCoordinateInput('10.9287, 108.1021'), { latitude: 10.9287, longitude: 108.1021 })
  assert.deepEqual(parseCoordinateInput('10.9287 108.1021'), { latitude: 10.9287, longitude: 108.1021 })
  assert.deepEqual(parseCoordinateInput('10,9287; 108,1021'), { latitude: 10.9287, longitude: 108.1021 })
  assert.deepEqual(
    parseCoordinateInput('https://www.google.com/maps/place/Ham+Thuan+Nam/@10.9287,108.1021,15z'),
    { latitude: 10.9287, longitude: 108.1021 },
  )
  assert.equal(parseCoordinateInput('95.0, 108.1'), null)
  assert.equal(parseCoordinateInput('10.9, 185.0'), null)
  assert.equal(parseCoordinateInput('Hàm Thuận Nam, Bình Thuận'), null)
  assert.equal(parseCoordinateInput('   '), null)
})

test('photonAutocompleteUrl and nominatimSearchUrl target Vietnam with bounded limits', () => {
  const photon = new URL(photonAutocompleteUrl('  Đai hoc FPT  '))
  assert.equal(photon.origin, 'https://photon.komoot.io')
  assert.equal(photon.pathname, '/api/')
  assert.equal(photon.searchParams.get('q'), 'Đai hoc FPT')
  assert.equal(photon.searchParams.get('limit'), '5')
  assert.equal(photon.searchParams.get('bbox'), '102.14,8.17,109.47,23.40')
  assert.equal(photon.searchParams.get('lang'), null)

  const nominatim = new URL(nominatimSearchUrl('  Hàm Thuận Nam, Bình Thuận  '))
  assert.equal(nominatim.origin, 'https://nominatim.openstreetmap.org')
  assert.equal(nominatim.pathname, '/search')
  assert.equal(nominatim.searchParams.get('format'), 'jsonv2')
  assert.equal(nominatim.searchParams.get('countrycodes'), 'vn')
  assert.equal(nominatim.searchParams.get('accept-language'), 'vi')
  assert.equal(nominatim.searchParams.get('limit'), '5')
  assert.equal(nominatim.searchParams.get('q'), 'Hàm Thuận Nam, Bình Thuận')
})

test('parsePhotonResults maps GeoJSON coordinates, deduplicates labels, and normalizes extent bounds', () => {
  const parsed = parsePhotonResults({
    type: 'FeatureCollection',
    features: [
      {
        geometry: { type: 'Point', coordinates: [106.80988, 10.84113] },
        properties: {
          osm_type: 'W',
          osm_id: 555,
          name: 'Trường Đại học FPT TP.HCM',
          street: 'Đường D1',
          district: 'Phường Long Thạnh Mỹ',
          city: 'Thành phố Thủ Đức',
          state: 'Thành phố Hồ Chí Minh',
          country: 'Việt Nam',
          extent: [106.808, 10.843, 106.812, 10.839],
        },
      },
      {
        geometry: { type: 'Point', coordinates: [106.80988, 10.84113] },
        properties: {
          osm_type: 'W',
          osm_id: 555,
          name: 'Trường Đại học FPT TP.HCM',
          street: 'Đường D1',
          district: 'Phường Long Thạnh Mỹ',
          city: 'Thành phố Thủ Đức',
          state: 'Thành phố Hồ Chí Minh',
          country: 'Việt Nam',
        },
      },
      { geometry: { type: 'Point', coordinates: [999, 10] }, properties: { name: 'Invalid' } },
    ],
  })
  assert.deepEqual(parsed, [
    {
      id: 'W-555-0',
      label: 'Trường Đại học FPT TP.HCM',
      subtitle: 'Đường D1, Phường Long Thạnh Mỹ, Thành phố Thủ Đức, Thành phố Hồ Chí Minh, Việt Nam',
      latitude: 10.84113,
      longitude: 106.80988,
      bounds: [[10.839, 106.808], [10.843, 106.812]],
    },
  ])
})

test('parseNominatimResults splits label/subtitle, converts boundingbox, and skips invalid items', () => {
  const parsed = parseNominatimResults([
    {
      place_id: 12345,
      display_name: 'Hàm Thuận Nam, Tỉnh Bình Thuận, Việt Nam',
      lat: '10.9287',
      lon: '108.1021',
      boundingbox: ['10.7', '11.1', '107.8', '108.3'],
    },
    { place_id: 99, display_name: '', lat: '10.0', lon: '108.0' },
    { place_id: 100, display_name: 'Bad coord', lat: '200', lon: '108.0' },
  ])
  assert.deepEqual(parsed, [
    {
      id: '12345',
      label: 'Hàm Thuận Nam',
      subtitle: 'Tỉnh Bình Thuận, Việt Nam',
      latitude: 10.9287,
      longitude: 108.1021,
      bounds: [[10.7, 107.8], [11.1, 108.3]],
    },
  ])
})

test('suggestFarmAddresses handles short text, direct coordinates, and Photon live suggestions', async () => {
  let calls = 0
  assert.deepEqual(await suggestFarmAddresses('a', undefined, async () => { calls++; return new Response('[]') }), [])
  assert.equal(calls, 0)

  const coord = await suggestFarmAddresses('10.84113, 106.80988', undefined, async () => {
    calls++
    throw new Error('should not fetch')
  })
  assert.equal(calls, 0)
  assert.equal(coord[0].latitude, 10.84113)

  const suggestions = await suggestFarmAddresses('Đai hoc FPT', undefined, async url => {
    assert.match(String(url), /photon\.komoot\.io\/api/)
    return new Response(JSON.stringify({
      features: [{ geometry: { coordinates: [106.80988, 10.84113] }, properties: { name: 'Đại học FPT', city: 'TP.HCM' } }],
    }), { status: 200 })
  })
  assert.equal(suggestions.length, 1)
  assert.equal(suggestions[0].label, 'Đại học FPT')
  assert.equal(suggestions[0].subtitle, 'TP.HCM')

  assert.deepEqual(await suggestFarmAddresses('FPT', undefined, async () => new Response('', { status: 503 })), [])
})

test('searchFarmAddress falls back to Photon when Nominatim has no match and reports rate limit when both fail', async () => {
  const seenUrls = []
  const fallback = await searchFarmAddress('Đai hoc FPT', undefined, async url => {
    seenUrls.push(String(url))
    if (String(url).includes('nominatim')) return new Response('[]', { status: 200 })
    return new Response(JSON.stringify({
      features: [{ geometry: { coordinates: [105.525, 21.013] }, properties: { name: 'Đại học FPT Hà Nội', state: 'Hà Nội' } }],
    }), { status: 200 })
  })
  assert.equal(seenUrls.length, 2)
  assert.match(seenUrls[0], /nominatim\.openstreetmap\.org\/search/)
  assert.match(seenUrls[1], /photon\.komoot\.io\/api/)
  assert.equal(fallback[0].label, 'Đại học FPT Hà Nội')

  await assert.rejects(
    () => searchFarmAddress('Đà Lạt', undefined, async url =>
      String(url).includes('nominatim') ? new Response('', { status: 429 }) : new Response('{"features":[]}', { status: 200 })),
    /Tìm kiếm quá nhanh/,
  )
})

test('FarmLocationMap enables scroll-wheel zoom, live address autocomplete, and satellite layer toggle', () => {
  const mapSource = readFileSync(new URL('../src/features/surveys/FarmLocationMap.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(mapSource, /scrollWheelZoom=\{false\}/)
  assert.match(mapSource, /scrollWheelZoom/)
  assert.match(mapSource, /suggestFarmAddresses/)
  assert.match(mapSource, /searchFarmAddress/)
  assert.match(mapSource, /name="Vệ tinh"/)
})
