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
  zoomForResultType,
  geocodeSearchPath,
  directCoordinateSuggestion,
  normalizeGeocodeResults,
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

test('zoomForResultType maps BE geocode result types to expected map zoom levels', () => {
  for (const kind of ['building', 'street', 'amenity']) assert.equal(zoomForResultType(kind), 16)
  for (const kind of ['suburb', 'village', 'postcode']) assert.equal(zoomForResultType(kind), 14)
  for (const kind of ['city', 'county', 'state']) assert.equal(zoomForResultType(kind), 12)
  assert.equal(zoomForResultType(undefined), 14)
  assert.equal(zoomForResultType('unknown'), 14)
})

test('geocodeSearchPath requires at least 2 characters and clamps limit to [1, 8]', () => {
  assert.equal(geocodeSearchPath(''), null)
  assert.equal(geocodeSearchPath(' a '), null)
  assert.equal(geocodeSearchPath('Cu Chi'), '/api/v3/catalog/geocode-search?q=Cu+Chi&limit=5')
  assert.equal(geocodeSearchPath('Ham Thuan Nam', 20), '/api/v3/catalog/geocode-search?q=Ham+Thuan+Nam&limit=8')
  assert.equal(geocodeSearchPath('Đà Lạt', 0), '/api/v3/catalog/geocode-search?q=%C4%90%C3%A0+L%E1%BA%A1t&limit=1')
})

test('normalizeGeocodeResults maps BE geocode-search items and drops invalid coordinates', () => {
  const parsed = normalizeGeocodeResults([
    {
      displayName: 'Hàm Thuận Nam, Bình Thuận, Việt Nam',
      addressLine1: 'Hàm Thuận Nam',
      addressLine2: 'Bình Thuận, Việt Nam',
      latitude: 10.9036,
      longitude: 107.9814,
      city: 'Huyện Hàm Thuận Nam',
      state: 'Tỉnh Bình Thuận',
      country: 'Việt Nam',
      resultType: 'county',
    },
    {
      displayName: 'Trường Đại học FPT',
      addressLine1: 'Trường Đại học FPT',
      addressLine2: 'Trường Đại học FPT',
      latitude: 10.84113,
      longitude: 106.80988,
      resultType: 'amenity',
    },
    { displayName: 'Invalid lat', latitude: 200, longitude: 108 },
    { displayName: '', addressLine1: '', latitude: 10.5, longitude: 107.5 },
  ])
  assert.deepEqual(parsed, [
    {
      id: '10.903600,107.981400:0',
      displayName: 'Hàm Thuận Nam, Bình Thuận, Việt Nam',
      primary: 'Hàm Thuận Nam',
      secondary: 'Bình Thuận, Việt Nam',
      latitude: 10.9036,
      longitude: 107.9814,
      zoom: 12,
    },
    {
      id: '10.841130,106.809880:1',
      displayName: 'Trường Đại học FPT',
      primary: 'Trường Đại học FPT',
      secondary: undefined,
      latitude: 10.84113,
      longitude: 106.80988,
      zoom: 16,
    },
  ])

  const direct = directCoordinateSuggestion('10.9036, 107.9814')
  assert.equal(direct?.latitude, 10.9036)
  assert.equal(direct?.longitude, 107.9814)
  assert.equal(direct?.zoom, 16)
})

test('FarmLocationMap uses BE geocode-search autocomplete, scroll zoom, and OSM/Satellite Segmented toggle', () => {
  const mapSource = readFileSync(new URL('../src/features/surveys/FarmLocationMap.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(mapSource, /scrollWheelZoom=\{false\}/)
  assert.match(mapSource, /scrollWheelZoom/)
  assert.match(mapSource, /geocodeSearchPath/)
  assert.match(mapSource, /normalizeGeocodeResults/)
  assert.match(mapSource, /AutoComplete/)
  assert.match(mapSource, /Segmented/)
  assert.match(mapSource, /World_Imagery/)
  assert.match(mapSource, /World_Boundaries_and_Places/)
})

test('SurveyIntakePage places PricingEstimateBox in a sticky right column on desktop', () => {
  const intakeSource = readFileSync(new URL('../src/features/surveys/SurveyIntakePage.tsx', import.meta.url), 'utf8')
  const pricingCss = readFileSync(new URL('../src/features/surveys/pricing-config.css', import.meta.url), 'utf8')
  assert.match(intakeSource, /className="survey-intake-layout"/)
  assert.match(intakeSource, /className="survey-intake-summary"/)
  assert.match(pricingCss, /\.survey-intake-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*380px/)
  assert.match(pricingCss, /\.survey-intake-summary\s*\{[^}]*position:\s*sticky/)
  assert.match(pricingCss, /@media\s*\(max-width:\s*1023px\)/)
})
