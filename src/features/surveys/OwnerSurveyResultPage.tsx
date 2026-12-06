import 'leaflet/dist/leaflet.css'
import './ownerSurveyPrint.css'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Select, Space, Table, Tag } from 'antd'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CircleMarker, ImageOverlay, MapContainer, Polygon, Popup } from 'react-leaflet'
import { Link, useParams } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { MapBaseLayers } from '../../components/MapBaseLayers'
import { OwnerMapViewport, ownerMapFitOptions } from '../../components/OwnerMapViewport'
import { useAuth } from '../auth/AuthContext'
import {
  comparePublishedSurveys, getPublishedSurveyHistory, getPublishedSurveyResult,
  type PublishedSurveyResult, type PublishedSurveySummary, type SurveyPole,
} from './ownerSurveyResultApi'
import { getOwnerOrder } from './ownerOrderApi'
import { DiseaseGuideSection } from './DiseaseGuideSection'
import { OwnerQualityRefundPanel } from './OwnerQualityRefundPanel'
import { ownerGuid } from './ownerOrderWorkflow'
import { OwnerPlantMapLayout, PublishedFindingEvidenceDialog, publishedFindingsByProfile, type PublishedPlantEvidence } from './PublishedPlantFindings'
import { comboFindingLabel } from './resultReviewWorkflow'
import { SurveyMutationError } from './SurveyMutationError'
import { usePublishedMapPreview, type PublishedMapPreview } from './usePublishedMapPreview'
import { StatusNote } from '../../components/StatusNote'
import { ApiError } from '../../api/client'

const dateInVietnam = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
const resultUrl = (orderId: string) => `/survey-payments/${encodeURIComponent(orderId)}/result`
const polePosition = (pole: SurveyPole): [number, number] => [pole.latitude, pole.longitude]
const poleGrid = (pole: SurveyPole) => `${pole.row ?? '—'} / ${pole.column ?? '—'}`

export function OwnerSurveyResultPage() {
  const { session } = useAuth()
  const { orderId = '' } = useParams()
  if (session?.role !== 'OWNER' || !session.tenant) return <CommonState type="forbidden" />
  if (!ownerGuid(orderId)) return <CommonState type="error" description="Liên kết đơn khảo sát không hợp lệ." />
  const scopeKey = `${session.role}:${session.tenant.id}:${session.email}`
  return <PublishedResult key={`${scopeKey}:${orderId}`} tenantId={session.tenant.id} scopeKey={scopeKey} token={session.accessToken} orderId={orderId} />
}

function PublishedResult({ token, tenantId, scopeKey, orderId }: { token: string; tenantId: string; scopeKey: string; orderId: string }) {
  const [evidence, setEvidence] = useState<PublishedPlantEvidence>()
  const [loadedPrintImage, setLoadedPrintImage] = useState<string>()
  const query = useQuery({ queryKey: ['owner-published-result', tenantId, orderId], queryFn: ({ signal }) => getPublishedSurveyResult(token, orderId, signal), retry: false })
  const order = useQuery({ queryKey: ['owner-survey-order', tenantId, orderId], queryFn: ({ signal }) => getOwnerOrder(token, orderId, signal), retry: false })
  const result = query.data
  const mismatchedFarm = result && order.data && result.summary.farmId !== order.data.farmId
  const preview = usePublishedMapPreview(token, scopeKey, query.isError || mismatchedFarm ? undefined : result?.summary)
  const back = <Link className="back-link" to={`/survey-payments/${encodeURIComponent(orderId)}`}>← Đơn khảo sát</Link>
  if (query.isPending) return <>{back}<CommonState type="loading" title="Đang tải kết quả đã phát hành" /></>
  if (query.error instanceof ApiError && query.error.status === 403 && query.error.code === 'SurveyResult.PaymentRequired') return <>{back}
    <StatusNote tone="waiting" title="Kết quả khảo sát đang khóa" description="Thanh toán số tiền còn lại để xem kết quả khảo sát."
      extra={<Link to={`/survey-payments/${encodeURIComponent(orderId)}`}>Đến trang thanh toán</Link>} />
  </>
  if (query.isError) return <>{back}<CommonState type="error" description={query.error.message} retry={() => query.refetch()} /></>
  if (mismatchedFarm) return <>{back}<CommonState type="error" description="Kết quả không khớp nông trại của đơn." /></>
  const polesByProfile = new Map(result?.poles.map(pole => [pole.plantProfileId, pole.plantCode]))
  const claims = order.data?.status === 'COMPLETED' && <OwnerQualityRefundPanel
    token={token} tenantId={tenantId} order={{ ...order.data, currency: 'VND' }}
    publishedResult={result} preview={preview} reloadPublication={() => { void query.refetch() }} />
  if (!result) return <>{back}<CommonState type="empty" title="Kết quả khảo sát chưa hiển thị"
    description="Kiểm tra trạng thái phát hành trên đơn khảo sát." actionLabel="Tải lại" action={() => { void query.refetch() }} />{claims}</>
  const reportOrder = order.data?.status === 'COMPLETED' ? order.data : undefined
  const printImageUrl = preview.image?.url
  return <>{back}
    <section className="resource-page-heading">
      <div><span className="page-kicker">{result.summary.serviceCode} · {order.data?.farmName ?? 'Nông trại'}</span>
        <h1>Kết quả khảo sát</h1><p>Phát hành lúc {dateInVietnam(result.summary.publishedAt)} (giờ Việt Nam)</p></div>
      <Space wrap>
        {reportOrder ? <Button disabled={preview.loading || !!printImageUrl && loadedPrintImage !== printImageUrl} onClick={() => window.print()}>In / Lưu PDF</Button> : null}
        <Button loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button>
      </Space>
    </section>
    <section className="resource-panel">
      <div className="resource-panel-heading"><div><strong>Bản đồ và vị trí trụ</strong><span>{result.verifiedPoleCount.toLocaleString('vi-VN')} trụ đã xác minh</span></div></div>
      <PublishedSurveyMap key={result.summary.publicationId} preview={preview} result={result} onViewEvidence={setEvidence} />
    </section>
    {result.summary.serviceCode === 'COMBO' ? <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>Sàng lọc sức khỏe</strong><span>{result.zones.length} vùng · {result.findings.length} phát hiện</span></div></div>
      {result.limitationNotice ? <Alert type="info" showIcon title={result.limitationNotice} /> : null}
      <Table rowKey="findingId" size="small" dataSource={result.findings} pagination={{ pageSize: 10 }} scroll={{ x: 620 }}
        locale={{ emptyText: 'Không ghi nhận phát hiện nghi bệnh trong kết quả đã phát hành.' }} columns={[
          { title: 'Trụ', render: (_, finding) => polesByProfile.get(finding.plantProfileId) ?? '—' },
          { title: 'Nhãn nghi ngờ', render: (_, finding) => comboFindingLabel(finding.suspectedClassCode) },
          { title: 'Độ tin cậy', render: (_, finding) => `${(finding.confidence * 100).toFixed(1)}%` },
          { title: 'Ghi nhận lúc', render: (_, finding) => dateInVietnam(finding.observedAt) },
          { title: 'Giới hạn', render: (_, finding) => finding.limitations.join(', ') || '—' },
          { title: 'Ảnh minh chứng', render: (_, finding) => {
            const imageIds = finding.evidenceMediaIds ?? []
            return imageIds.length ? <Button type="link" onClick={() => setEvidence({ label: comboFindingLabel(finding.suspectedClassCode), imageIds, media: finding.evidenceMedia ?? [] })}>Xem ảnh minh chứng</Button> : '—'
          } },
        ]} />
    </section> : null}
    <DiseaseGuideSection key={result.summary.publicationId} guides={result.guides} collapsible />
    {evidence ? <PublishedFindingEvidenceDialog token={token} tenantId={tenantId} summary={result.summary}
      evidence={evidence} close={() => setEvidence(undefined)} /> : null}
    <PublishedSurveyHistory key={result.summary.publicationId} token={token} tenantId={tenantId} current={result.summary} polesByProfile={polesByProfile} />
    {claims}
    {reportOrder ? createPortal(
      <SurveyPrintReport result={result} farmName={reportOrder.farmName} orderNumber={reportOrder.orderNumber}
        serviceName={reportOrder.serviceName} imageUrl={printImageUrl} onImageLoad={setLoadedPrintImage}
        onImageError={preview.onImageError} polesByProfile={polesByProfile} />,
      document.body,
    ) : null}
  </>
}

function SurveyPrintReport({ result, farmName, orderNumber, serviceName, imageUrl, onImageLoad, onImageError, polesByProfile }: {
  result: PublishedSurveyResult; farmName: string; orderNumber: string; serviceName: string
  onImageLoad: (url: string) => void; onImageError: (url: string) => void
  imageUrl?: string; polesByProfile: ReadonlyMap<string, string>
}) {
  return <article className="published-survey-print" lang="vi">
    <header>
      <p>AgriDrone</p>
      <h1>Báo cáo kết quả khảo sát</h1>
      <dl>
        <div><dt>Nông trại</dt><dd>{farmName}</dd></div>
        <div><dt>Mã đơn</dt><dd>{orderNumber}</dd></div>
        <div><dt>Dịch vụ</dt><dd>{serviceName}</dd></div>
        <div><dt>Phát hành (giờ Việt Nam)</dt><dd>{dateInVietnam(result.summary.publishedAt)}</dd></div>
        <div><dt>Trụ đã xác minh</dt><dd>{result.verifiedPoleCount.toLocaleString('vi-VN')}</dd></div>
      </dl>
    </header>
    <section>
      <h2>Ảnh trực giao</h2>
      {imageUrl ? <img src={imageUrl} alt="Ảnh trực giao của đợt khảo sát"
        onLoad={() => onImageLoad(imageUrl)} onError={() => onImageError(imageUrl)} /> : <p>Chưa có ảnh trực giao để in.</p>}
    </section>
    {result.summary.serviceCode === 'COMBO' ? <section>
      <h2>Sàng lọc sức khỏe</h2>
      <p>{result.zones.length} vùng · {result.findings.length} phát hiện</p>
      {result.limitationNotice ? <p>{result.limitationNotice}</p> : null}
      {result.findings.length ? <table>
        <thead><tr><th scope="col">Trụ</th><th scope="col">Dấu hiệu nghi ngờ</th><th scope="col">Độ tin cậy</th><th scope="col">Giờ ghi nhận</th></tr></thead>
        <tbody>{result.findings.map(finding => <tr key={finding.findingId}>
          <td>{polesByProfile.get(finding.plantProfileId) ?? '—'}</td>
          <td>{comboFindingLabel(finding.suspectedClassCode)}</td>
          <td>{(finding.confidence * 100).toFixed(1)}%</td>
          <td>{dateInVietnam(finding.observedAt)}</td>
        </tr>)}</tbody>
      </table> : null}
      <DiseaseGuideSection guides={result.guides} embedded />
    </section> : null}
  </article>
}

function PublishedSurveyMap({ preview, result, onViewEvidence }: {
  preview: PublishedMapPreview; result: PublishedSurveyResult; onViewEvidence: (evidence: PublishedPlantEvidence) => void
}) {
  const [selectedId, setSelectedId] = useState<string>()
  const [selectedZoneId, setSelectedZoneId] = useState('')
  const { image } = preview
  const boundary = useMemo((): [number, number][][] => {
    try {
      const polygon = result.boundaryGeoJson ? JSON.parse(result.boundaryGeoJson) : null
      if (polygon?.type === 'Polygon' && Array.isArray(polygon.coordinates)) {
        return polygon.coordinates.map((ring: [number, number][]) => ring.map(([lng, lat]) => [lat, lng]))
      }
    } catch { /* Các vị trí trụ vẫn hiển thị nếu không đọc được ranh giới. */ }
    return []
  }, [result.boundaryGeoJson])
  const zones = useMemo(() => result.zones.map((zone, index) => {
    const positions = zone.geometry.coordinates.map(ring => ring.map(([lng, lat]): [number, number] => [lat, lng]))
    return { ...zone, label: `Vùng ${index + 1} · ${comboFindingLabel(zone.suspectedClassCode)}`, positions, points: positions.flat() }
  }), [result.zones])
  const points = useMemo(() => {
    if (boundary.length) return boundary.flat()
    return [...result.poles.map(polePosition), ...zones.flatMap(zone => zone.points)]
  }, [boundary, result.poles, zones])
  if (!points.length) return <p>Chưa có tọa độ bản đồ cho đợt khảo sát này.</p>
  const selectedZone = zones.find(zone => zone.sourceProposalId === selectedZoneId)
  const findingsByProfile = publishedFindingsByProfile(result, selectedZone?.findingIds)
  const visiblePoles = selectedZone ? result.poles.filter(pole => findingsByProfile.has(pole.plantProfileId.toLowerCase())) : result.poles
  const selected = visiblePoles.find(pole => pole.plantProfileId === selectedId)
  const plants = visiblePoles.map(pole => ({
    id: pole.plantProfileId, label: `${pole.plantCode} · Hàng ${pole.row ?? '—'}, cột ${pole.column ?? '—'}`,
    suspected: findingsByProfile.has(pole.plantProfileId.toLowerCase()),
  }))
  function selectZone(zoneId: string) {
    setSelectedZoneId(zoneId)
    setSelectedId(undefined)
  }
  return <>
    {preview.unavailable ? <Alert className="workflow-notice" type="warning" showIcon title="Chưa tải được ảnh trực giao"
      action={<Button size="small" loading={preview.loading} onClick={preview.retry}>Tải lại ảnh</Button>} /> : null}
    {zones.length ? <div className="workflow-toolbar">
      <label htmlFor="owner-survey-zone">Vùng nghi bệnh</label>
      <Select id="owner-survey-zone" value={selectedZone?.sourceProposalId ?? ''} onChange={selectZone}
        options={[{ value: '', label: `Tất cả vùng (${zones.length})` }, ...zones.map(zone => ({ value: zone.sourceProposalId, label: zone.label }))]} />
    </div> : null}
    <OwnerPlantMapLayout plants={plants} selectedId={selectedId} onSelect={setSelectedId}
      emptyDescription={selectedZone ? 'Vùng này chưa có trụ được liên kết trong kết quả đã phát hành.' : undefined}
      findings={selected ? findingsByProfile.get(selected.plantProfileId.toLowerCase()) ?? [] : []} onViewEvidence={onViewEvidence}>
      <MapContainer bounds={points} boundsOptions={ownerMapFitOptions} maxZoom={22} className="owner-plant-map__survey-canvas">
        <MapBaseLayers />
        {image ? <ImageOverlay key={image.url} url={image.url} bounds={image.bounds}
          eventHandlers={{ error: () => preview.onImageError(image.url) }} /> : null}
        {boundary.length ? <Polygon positions={boundary} pathOptions={{ color: '#147658', fillOpacity: 0.08 }} /> : null}
        {(selectedZone ? [selectedZone] : zones).map(zone => <Polygon key={zone.sourceProposalId} positions={zone.positions}
          pathOptions={{ color: '#ae620e', fillOpacity: 0.22 }}><Popup>{zone.label}</Popup></Polygon>)}
        {visiblePoles.map(pole => {
          const suspected = findingsByProfile.has(pole.plantProfileId.toLowerCase())
          const active = pole.plantProfileId === selectedId
          const color = suspected ? '#b42318' : '#147658'
          return <CircleMarker key={pole.plantProfileId} center={polePosition(pole)} radius={active ? 9 : suspected ? 7 : 5}
            bubblingMouseEvents={false} pathOptions={{ color: active ? '#24476a' : color, fillColor: color, fillOpacity: 0.85 }}
            eventHandlers={{ click: () => setSelectedId(pole.plantProfileId) }} />
        })}
        <OwnerMapViewport bounds={points} position={selected ? polePosition(selected) : undefined}
          focusBounds={zones.length ? selectedZone?.points ?? points : undefined}
          onReset={selectedZone ? () => selectZone('') : undefined} />
      </MapContainer>
    </OwnerPlantMapLayout>
  </>
}

function PublishedSurveyHistory({ token, tenantId, current, polesByProfile }: {
  token: string; tenantId: string; current: PublishedSurveySummary; polesByProfile: Map<string, string>
}) {
  const [previousId, setPreviousId] = useState<string | undefined>()
  const history = useQuery({ queryKey: ['owner-published-history', tenantId, current.farmId],
    queryFn: ({ signal }) => getPublishedSurveyHistory(token, current.farmId, signal), retry: false })
  const historyItems = history.data?.filter(item => item.orderId !== current.orderId) ?? []
  const comparable = historyItems.filter(item => item.baselineMapVersionId === current.baselineMapVersionId && Date.parse(item.publishedAt) < Date.parse(current.publishedAt))
  const compare = useQuery({ queryKey: ['owner-compare-surveys', tenantId, current.farmId, previousId, current.orderId],
    queryFn: ({ signal }) => comparePublishedSurveys(token, current.farmId, previousId!, current.orderId, signal),
    enabled: comparable.some(item => item.orderId === previousId), retry: false })
  // Không tương thích (khác bản đồ gốc): BE trả danh sách rỗng, chỉ báo lý do. Không so sánh bệnh khi có đơn MAP.
  const incompatible = compare.data?.isCompatible === false
  const changes = incompatible ? undefined : compare.data
  const diseaseSupported = changes?.isDiseaseComparisonSupported !== false
  return <section className="resource-panel workflow-section">
    <div className="resource-panel-heading"><strong>Lịch sử kết quả nông trại</strong></div>
    <SurveyMutationError error={history.error} />
    {history.isPending ? <p>Đang tải lịch sử…</p> : null}
    {history.isSuccess && !historyItems.length ? <p>Chưa có đợt khảo sát nào khác đã phát hành.</p> : null}
    {historyItems.length ? <Table rowKey="orderId" size="small" dataSource={historyItems} pagination={{ pageSize: 10 }} columns={[
      { title: 'Dịch vụ', dataIndex: 'serviceCode' },
      { title: 'Thời điểm phát hành', render: (_, item) => dateInVietnam(item.publishedAt) },
      { title: 'Kết quả', render: (_, item) => <Link to={resultUrl(item.orderId)}>Xem kết quả →</Link> },
    ]} /> : null}
    {comparable.length ? <Select aria-label="So sánh với đợt khảo sát trước" placeholder="So sánh với đợt khảo sát trước"
      value={previousId} onChange={setPreviousId} style={{ minWidth: 245 }} allowClear
      options={comparable.map(item => ({ value: item.orderId, label: `${item.serviceCode} · ${dateInVietnam(item.publishedAt)}` }))} /> : null}
    {compare.isFetching ? <p>Đang so sánh…</p> : null}
    <SurveyMutationError error={compare.error} />
    {incompatible ? <Alert className="workflow-notice" showIcon type="warning" title="Hai đợt khảo sát không cùng bản đồ gốc nên không so sánh được" /> : null}
    {changes ? <div className="workflow-notice">
      {!diseaseSupported ? <StatusNote tone="neutral" title="Không so sánh nghi bệnh giữa hai đợt này" description="So sánh nghi bệnh chỉ áp dụng khi cả hai đợt đều là dịch vụ khảo sát bệnh (COMBO). Đơn chỉ lập bản đồ không có dữ liệu bệnh." /> : null}
      <Space wrap><Tag>Trụ mới {changes.addedPoles.length}</Tag><Tag>Trụ không còn {changes.missingPoles.length}</Tag><Tag>Trụ thay đổi {changes.changedPoles.length}</Tag>{diseaseSupported ? <Tag>Thay đổi ghi nhận sức khỏe {changes.healthChanges.length}</Tag> : null}</Space>
      <Table rowKey="id" size="small" pagination={{ pageSize: 10 }} dataSource={[
        ...changes.addedPoles.map(pole => ({ id: pole.plantProfileId, code: pole.plantCode, label: 'Trụ mới', before: '—', after: poleGrid(pole) })),
        ...changes.missingPoles.map(pole => ({ id: pole.plantProfileId, code: pole.plantCode, label: 'Trụ không còn', before: poleGrid(pole), after: '—' })),
        ...changes.changedPoles.map(({ from, to }) => ({ id: to.plantProfileId, code: to.plantCode, label: 'Vị trí hoặc mã trụ thay đổi',
          before: `${poleGrid(from)} · ${from.latitude}, ${from.longitude}`, after: `${poleGrid(to)} · ${to.latitude}, ${to.longitude}` })),
        ...(diseaseSupported ? changes.healthChanges : []).map(item => ({ id: 'health-' + item.plantProfileId, code: polesByProfile.get(item.plantProfileId) ?? '—',
          label: 'Thay đổi ghi nhận sức khỏe', before: item.fromSuspectedClasses.join(', ') || '—', after: item.toSuspectedClasses.join(', ') || '—' })),
      ]} locale={{ emptyText: 'Không có thay đổi giữa hai đợt khảo sát.' }} columns={[
        { title: 'Mã trụ', dataIndex: 'code' }, { title: 'Thay đổi', dataIndex: 'label' },
        { title: 'Trước', dataIndex: 'before' }, { title: 'Sau', dataIndex: 'after' },
      ]} />
    </div> : null}
  </section>
}
