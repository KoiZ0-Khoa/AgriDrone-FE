import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = ts.transpileModule(
  readFileSync(new URL('../src/features/surveys/farmLocationSearch.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } },
).outputText
const { parseCoordinateInput, nominatimSearchUrl, parseNominatimResults, searchFarmAddress } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
)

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

test('nominatimSearchUrl targets Vietnam with Vietnamese labels and bounded limit', () => {
  const url = new URL(nominatimSearchUrl('  Hàm Thuận Nam, Bình Thuận  '))
  assert.equal(url.origin, 'https://nominatim.openstreetmap.org')
  assert.equal(url.pathname, '/search')
  assert.equal(url.searchParams.get('format'), 'jsonv2')
  assert.equal(url.searchParams.get('countrycodes'), 'vn')
  assert.equal(url.searchParams.get('accept-language'), 'vi')
  assert.equal(url.searchParams.get('limit'), '5')
  assert.equal(url.searchParams.get('q'), 'Hàm Thuận Nam, Bình Thuận')
})

test('parseNominatimResults converts boundingbox to Leaflet bounds and skips invalid items', () => {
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
      label: 'Hàm Thuận Nam, Tỉnh Bình Thuận, Việt Nam',
      latitude: 10.9287,
      longitude: 108.1021,
      bounds: [[10.7, 107.8], [11.1, 108.3]],
    },
  ])
})

test('searchFarmAddress resolves pasted coordinates locally and queries Nominatim for addresses', async () => {
  let called = 0
  const direct = await searchFarmAddress('10.9287, 108.1021', undefined, async () => {
    called++
    throw new Error('should not fetch')
  })
  assert.equal(called, 0)
  assert.equal(direct.length, 1)
  assert.equal(direct[0].latitude, 10.9287)
  assert.equal(direct[0].longitude, 108.1021)

  const okResults = await searchFarmAddress('Hàm Thuận Nam', undefined, async url => {
    assert.match(String(url), /nominatim\.openstreetmap\.org\/search/)
    return new Response(JSON.stringify([
      { place_id: 1, display_name: 'Hàm Thuận Nam, Bình Thuận', lat: '10.92', lon: '108.10', boundingbox: ['10.8', '11.0', '108.0', '108.2'] },
    ]), { status: 200 })
  })
  assert.equal(okResults.length, 1)
  assert.equal(okResults[0].label, 'Hàm Thuận Nam, Bình Thuận')

  await assert.rejects(
    () => searchFarmAddress('Đà Lạt', undefined, async () => new Response('', { status: 429 })),
    /Tìm kiếm quá nhanh/,
  )
})

test('FarmLocationMap enables scroll-wheel zoom, address search, and satellite layer toggle', () => {
  const mapSource = readFileSync(new URL('../src/features/surveys/FarmLocationMap.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(mapSource, /scrollWheelZoom=\{false\}/)
  assert.match(mapSource, /scrollWheelZoom/)
  assert.match(mapSource, /searchFarmAddress/)
  assert.match(mapSource, /name="Vệ tinh"/)
})
