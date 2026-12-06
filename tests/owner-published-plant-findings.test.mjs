import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

const farmId = '10000000-0000-4000-8000-000000000001'
const orderId = '10000000-0000-4000-8000-000000000002'
const versionId = '10000000-0000-4000-8000-000000000003'
const profileId = '10000000-0000-4000-8000-00000000000a'
const healthyProfileId = '10000000-0000-4000-8000-00000000000b'
const tenantId = 'tenant'
const scopeKey = 'OWNER:tenant:owner@example.test'
const summary = { farmId, orderId, mapVersionId: versionId, baselineMapVersionId: versionId, serviceCode: 'COMBO',
  publicationId: 'publication', publishedAt: '2026-11-28T14:00:00Z' }
const poles = [
  { plantProfileId: profileId, plantCode: 'P01', latitude: 10.4, longitude: 106.4, row: 1, column: 1 },
  { plantProfileId: healthyProfileId, plantCode: 'P02', latitude: 10.401, longitude: 106.4, row: 1, column: 2 },
]
const finding = { findingId: 'finding-1', plantProfileId: profileId.toUpperCase(), suspectedClassCode: 'DISEASE_SOFT_ROT',
  confidence: 0.82, observedAt: summary.publishedAt, limitations: [], evidenceMediaIds: ['finding-crop', 'finding-source'] }
const healthy = { ...finding, findingId: 'finding-2', plantProfileId: healthyProfileId, suspectedClassCode: 'HEALTHY_FRUIT_GREEN' }
const result = { summary, verifiedPoleCount: 2, boundaryGeoJson: null, poles, findings: [finding, healthy], zones: [],
  imageIds: ['other-survey-image', ...finding.evidenceMediaIds] }
const map = { farmId, versionId, versionNumber: 1, sourceSurveyOrderId: orderId, status: 'PUBLISHED', totalPoles: 2,
  bounds: { minLat: 10, minLon: 106, maxLat: 11, maxLon: 107 }, boundaryGeoJson: null, previewUrl: null,
  plants: poles.map(pole => ({ plantId: `plant-${pole.plantCode}`, plantCode: pole.plantCode, plantProfileId: pole.plantProfileId,
    lat: pole.latitude, lon: pole.longitude, row: pole.row, col: pole.column, lifecycleStatus: 'ACTIVE' })) }

test('Owner maps keep the plant inspection off the map and highlight only matching released findings', async () => {
  const server = await createServer({
    configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [
      { find: /^leaflet$/, replacement: 'virtual:test-leaflet' },
      { find: 'react-leaflet', replacement: 'virtual:test-map' },
    ] },
    plugins: [{
      name: 'stub-client-only-map',
      resolveId: id => ['virtual:test-map', 'virtual:test-leaflet'].includes(id) ? '\0' + id : null,
      load: id => id === '\0virtual:test-leaflet' ? 'export const divIcon = () => ({})'
        : id === '\0virtual:test-map' ? `
          import { createElement } from 'react'
          export const MapContainer = ({ children, bounds }) => createElement('div', { 'data-bounds': JSON.stringify(bounds) }, children)
          export const CircleMarker = ({ children, pathOptions }) => createElement('div', { 'data-marker': pathOptions.color }, children)
          export const Popup = ({ children }) => children
          export const ImageOverlay = ({ url, bounds }) => createElement('div', { 'data-orthophoto': url, 'data-photo-bounds': JSON.stringify(bounds) })
          export const GeoJSON = () => null, Marker = () => null, useMapEvents = () => null
          export const Polygon = ({ children }) => children ?? null, LayersControl = () => null, TileLayer = () => null
          export const useMap = () => ({})
          LayersControl.BaseLayer = () => null
        ` : null,
    }],
  })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } })
  try {
    const { AuthProvider } = await server.ssrLoadModule('/src/features/auth/AuthContext.tsx')
    const { MapVersionPanel } = await server.ssrLoadModule('/src/features/baseMaps/MapVersionPanel.tsx')
    const { OwnerSurveyResultPage } = await server.ssrLoadModule('/src/features/surveys/OwnerSurveyResultPage.tsx')
    const { OwnerPlantMapLayout, groupPublishedFindings, publishedFindingsByProfile } = await server.ssrLoadModule('/src/features/surveys/PublishedPlantFindings.tsx')
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => JSON.stringify({
      role: 'OWNER', fullName: 'Owner', email: 'owner@example.test', accessToken: 'fixture',
      expiresAt: '2099-01-01T00:00:00Z', tenant: { id: tenantId, name: 'Tam Vu' },
    }) } })

    const resultKey = ['owner-published-result', tenantId, orderId]
    const historyKey = ['owner-published-history', tenantId, farmId]
    client.setQueryData(['farm-map-version', scopeKey, farmId, versionId], map)
    client.setQueryData(historyKey, [summary])
    client.setQueryData(resultKey, result)

    function render(element, path = '/', route = '/') {
      return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [path] },
        h(AuthProvider, null, h(Routes, null, h(Route, { path: route, element }))))))
    }

    const byProfile = publishedFindingsByProfile(result)
    assert.deepEqual([...byProfile.keys()], [profileId])
    const repeatedFinding = { ...finding, findingId: 'finding-3', confidence: 0.91, evidenceMediaIds: ['finding-crop', 'other-crop'] }
    const findings = [finding, repeatedFinding]
    assert.deepEqual(groupPublishedFindings(findings), [{
      label: 'Thối mềm', count: 2, confidence: 0.91, imageIds: ['finding-crop', 'finding-source', 'other-crop'], media: [],
    }])
    // BE trả kèm loại ảnh: gom theo nhóm bệnh để cửa sổ ảnh đặt tên "Ảnh cắt vùng bệnh", "Ảnh gốc"...
    const withRoles = [{ ...finding, evidenceMedia: [{ mediaAssetId: 'finding-crop', role: 'crop_image' }, { mediaAssetId: 'finding-source', role: 'source_image' }] }]
    assert.deepEqual(groupPublishedFindings(withRoles)[0].media.map(item => item.role), ['crop_image', 'source_image'])
    const details = { plants: [{ id: profileId, label: 'P01', suspected: true }], selectedId: profileId,
      findings, onSelect() {}, onViewEvidence() {} }
    const inspection = render(h(OwnerPlantMapLayout, details))
    assert.match(inspection, /2 phát hiện · Cao nhất 91%/)
    assert.equal(inspection.match(/Xem ảnh minh chứng/g)?.length, 1)
    const noEvidence = render(h(OwnerPlantMapLayout, { ...details, findings: [{ ...finding, evidenceMediaIds: undefined }] }))
    assert.match(noEvidence, /Chưa có ảnh minh chứng được phát hành/)
    assert.doesNotMatch(noEvidence, /Xem ảnh minh chứng/)

    const farmMap = h(MapVersionPanel, { token: 'fixture', scopeKey, farmId, versionId, farmName: 'Tam Vu', path: '/farms', manager: false })
    const resultPath = `/survey-payments/${orderId}/result`
    const renderResult = () => render(h(OwnerSurveyResultPage), resultPath, '/survey-payments/:orderId/result')
    assert.doesNotMatch(renderResult(), /Hướng dẫn tham khảo/)
    assert.doesNotMatch(renderResult(), /id="owner-survey-zone"/)

    const nearbyFinding = { ...finding, findingId: 'finding-4', plantProfileId: healthyProfileId }
    const geometry = { type: 'Polygon', coordinates: [[[106.39, 10.39], [106.41, 10.39], [106.41, 10.41], [106.39, 10.39]]] }
    const zones = [finding, nearbyFinding].map(({ findingId, suspectedClassCode }, index) => ({
      sourceProposalId: `zone-${index + 1}`, suspectedClassCode, geometry, findingIds: [findingId.toUpperCase()],
    }))
    const zonedResult = { ...result, zones, findings: [finding, healthy, repeatedFinding, nearbyFinding] }
    client.setQueryData(resultKey, zonedResult)
    const zonesHtml = renderResult()
    assert.match(zonesHtml, /Tất cả vùng \(2\)/)
    assert.match(zonesHtml, /Vùng 1 · Thối mềm/)
    assert.match(zonesHtml, /Vùng 2 · Thối mềm/)
    assert.deepEqual([...publishedFindingsByProfile(zonedResult, zones[0].findingIds)], [[profileId, [finding]]])
    assert.deepEqual([...publishedFindingsByProfile(zonedResult, zones[1].findingIds)], [[healthyProfileId, [nearbyFinding]]])
    assert.equal(publishedFindingsByProfile(zonedResult, []).size, 0)

    client.setQueryData(resultKey, { ...result, guides: [] })
    assert.doesNotMatch(renderResult(), /Hướng dẫn tham khảo/)
    assert.match(render(farmMap), /Kết quả khảo sát này chưa có hướng dẫn tham khảo/)
    const guide = { guidanceId: 'owner-guide', code: 'OWNER_GUIDE', versionNumber: 1, suspectedClassCode: 'ANTHRACNOSE',
      sourceTitle: 'Nguồn hướng dẫn đã phát hành', sourceReference: 'https://guide.example.test/released', guidanceText: 'Nội dung hướng dẫn của kết quả đã phát hành.' }
    client.setQueryData(resultKey, { ...result, guides: [guide, { ...guide, guidanceId: 'additional-guide', suspectedClassCode: 'DISEASE_ANTHRACNOSE',
      guidanceText: 'Hướng dẫn bổ sung cho cùng loại bệnh.', sourceReference: 'Trích dẫn mẫu, trang 2' }] })
    const resultWithGuides = renderResult()
    const guideSection = resultWithGuides.match(/<section[^>]+aria-label="Hướng dẫn tham khảo"[^>]*>(.*?)<\/section>/s)?.[1] ?? ''
    const guideContentId = guideSection.match(/aria-expanded="false" aria-controls="([^"]+)"/)?.[1]
    assert.ok(guideContentId)
    assert.ok(guideSection.includes(`<div id="${guideContentId}" hidden="">`))
    assert.match(guideSection, /Xem hướng dẫn/)
    assert.equal(guideSection.match(/Thán thư/g)?.length, 1)
    assert.match(guideSection, /không thay thế chẩn đoán/)
    assert.match(guideSection, /Nội dung hướng dẫn của kết quả đã phát hành/)
    assert.match(guideSection, /Hướng dẫn bổ sung cho cùng loại bệnh/)
    assert.match(guideSection, /Nguồn hướng dẫn đã phát hành/)
    assert.match(guideSection, /href="https:\/\/guide\.example\.test\/released"/)
    assert.match(guideSection, /Trích dẫn mẫu, trang 2/)
    assert.doesNotMatch(resultWithGuides, /Ảnh khảo sát/)
    assert.match(resultWithGuides, /Xem ảnh minh chứng/)
    const farmWithGuides = render(farmMap)
    assert.match(farmWithGuides, /aria-label="Hướng dẫn tham khảo".*Nội dung hướng dẫn của kết quả đã phát hành.*Trụ trên bản đồ/s)
    assert.match(farmWithGuides, /Nguồn hướng dẫn đã phát hành/)
    assert.doesNotMatch(farmWithGuides, /Kết quả khảo sát này chưa có hướng dẫn tham khảo/)
    client.setQueryData(resultKey, result)
    const farmHtml = render(farmMap)
    assert.doesNotMatch(farmHtml, /data-bounds="\[\[10,106\],\[11,107\]\]"/)
    for (const html of [farmHtml, renderResult()]) {
      assert.match(html, /1 trụ nghi bệnh/)
      assert.equal(html.match(/data-marker="#b42318"/g)?.length, 1)
      assert.doesNotMatch(html, /data-marker="[^"]+"><strong>/)
      assert.match(html, /Chi tiết trụ/)
      assert.match(html, /Về khu vườn/)
    }

    client.setQueryData(resultKey, { ...result, findings: [finding, healthy, nearbyFinding,
      { ...repeatedFinding, suspectedClassCode: 'SOFT_ROT' },
      { ...finding, findingId: 'sunburn-1', suspectedClassCode: 'SUNBURN' },
      { ...finding, findingId: 'off-map', plantProfileId: 'not-in-map', suspectedClassCode: 'BROWN_SPOT' },
    ] })
    const healthSummary = render(farmMap).match(/aria-label="Thống kê sàng lọc sức khỏe"(.*?)<small[^>]*>(.*?)<\/small>/s)?.[0] ?? ''
    assert.match(healthSummary, /<b>2<\/b> trụ có dấu hiệu/)
    assert.match(healthSummary, /Thối mềm · 2 trụ/)
    assert.match(healthSummary, /Cháy nắng · 1 trụ/)
    assert.match(healthSummary, /Một trụ có thể xuất hiện ở nhiều nhãn/)
    assert.doesNotMatch(healthSummary, /Trái xanh khỏe|Đốm nâu/)
    client.setQueryData(resultKey, result)

    assert.match(renderResult(), /Chưa tải được ảnh trực giao/)
    const versionKey = ['farm-map-version', scopeKey, farmId, versionId]
    const mapWithPreview = { ...map, previewUrl: 'https://media.example.test/released-map.jpg' }
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'https://agridrone.example.test' } } })
    client.setQueryData(versionKey, mapWithPreview)
    const resultHtml = renderResult()
    assert.match(resultHtml, /data-orthophoto="https:\/\/media\.example\.test\/released-map\.jpg"/)
    assert.match(resultHtml, /data-photo-bounds="\[\[10,106\],\[11,107\]\]"/)
    assert.doesNotMatch(resultHtml, /data-bounds="\[\[10,106\],\[11,107\]\]"/)
    client.setQueryData(versionKey, { ...mapWithPreview, status: 'INTERNAL_APPROVED' })
    const unavailable = renderResult()
    assert.doesNotMatch(unavailable, /data-orthophoto/)
    assert.match(unavailable, /data-marker="#b42318"/)
    client.setQueryData(versionKey, map)

    client.setQueryData(resultKey, { ...result, findings: [healthy] })
    const healthyMap = render(farmMap)
    assert.doesNotMatch(healthyMap, /data-marker="#b42318"|aria-label="Hướng dẫn tham khảo"/)
    assert.match(healthyMap, /<b>0<\/b> trụ có dấu hiệu/)
    client.setQueryData(resultKey, { ...result, guides: [guide], summary: { ...summary, mapVersionId: 'different-map' } })
    assert.doesNotMatch(render(farmMap), /data-marker="#b42318"|Thống kê sàng lọc sức khỏe|aria-label="Hướng dẫn tham khảo"/)
    client.setQueryData(resultKey, result)
    client.setQueryData(historyKey, [{ ...summary, mapVersionId: 'different-map' }])
    assert.doesNotMatch(render(farmMap), /data-marker="#b42318"/)
    assert.equal(publishedFindingsByProfile({ ...result, summary: { ...summary, serviceCode: 'MAP' } }).size, 0)
  } finally {
    client.clear()
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage)
    else delete globalThis.sessionStorage
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete globalThis.window
    await server.close()
  }
})
