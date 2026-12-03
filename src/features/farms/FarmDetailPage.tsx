import { ArrowLeftOutlined, ArrowRightOutlined, CopyOutlined, EnvironmentOutlined, ExportOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { App, Button, Tag } from 'antd'
import { lazy, Suspense, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { LatLngTuple } from 'leaflet'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { readableCode } from '../../components/RecordReference'
import { StatusNote, type StatusTone } from '../../components/StatusNote'
import { useAuth } from '../auth/AuthContext'
import { getMapVersion, getMapVersions } from '../baseMaps/api'
import { mapBoundary } from '../baseMaps/workflow'
import { getOwnerOrders } from '../surveys/ownerOrderApi'
import { canConfirmOwnerAppointment } from '../surveys/ownerOrderWorkflow'
import { getPublishedSurveyHistory } from '../surveys/ownerSurveyResultApi'
import { orderStatusLabels } from '../surveys/orderWorkflow'
import { v3ServiceKind, v3ServiceLabels } from '../surveys/v3Workflow'
import { getFarm, getZones } from './farmsApi'
import type { GeneralStatus } from './types'

// Leaflet chỉ nạp khi thật sự vẽ bản đồ (trang vẫn render được phía server trong test).
const FarmOverviewMap = lazy(() => import('./FarmOverviewMap'))

const isActiveStatus = (status: GeneralStatus) => status === 0 || status === 'Active' || status === 'ACTIVE'
const dateOnly = (value: string) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(value))
const dateShort = (value: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value))
const serviceName = (code: string) => { const kind = v3ServiceKind(code); return kind ? v3ServiceLabels[kind] : code }
const finishedOrder = (status: string) => status === 'COMPLETED' || status === 'CANCELLED'
const orderTone = (status: string): StatusTone =>
  ['AWAITING_APPOINTMENT', 'AWAITING_DEPOSIT', 'AWAITING_SETTLEMENT', 'AWAITING_REFLIGHT_DECISION'].includes(status) ? 'waiting'
    : ['CAPTURING', 'PROCESSING', 'AWAITING_PROCESSING'].includes(status) ? 'progress' : 'neutral'

function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="farm-overview-metric"><span>{label}</span><strong>{value}</strong>{hint ? <small>{hint}</small> : null}</div>
}

export function FarmDetailPage() {
  const { farmId = '' } = useParams()
  const { session } = useAuth()
  const { message } = App.useApp()
  const token = session?.accessToken ?? ''
  const owner = session?.role === 'OWNER'
  const ready = Boolean(token && session?.tenant && farmId)
  const farmQuery = useQuery({ queryKey: ['farm', session?.tenant?.id, farmId], queryFn: ({ signal }) => getFarm(token, farmId, signal), enabled: ready, retry: false })
  const farmLoaded = farmQuery.isSuccess
  // Các khối phụ: lỗi thì ẩn đi / hiện "—", không chặn cả trang.
  const mapsQuery = useQuery({ queryKey: ['farm-overview-maps', farmId], queryFn: ({ signal }) => getMapVersions(token, farmId, false, signal), enabled: farmLoaded, retry: false })
  const latestMap = (mapsQuery.data ?? []).filter(map => map.status.toUpperCase() === 'PUBLISHED').sort((a, b) => b.versionNumber - a.versionNumber)[0]
  const mapDetailQuery = useQuery({ queryKey: ['farm-overview-map', farmId, latestMap?.versionId], queryFn: ({ signal }) => getMapVersion(token, farmId, latestMap!.versionId, signal), enabled: farmLoaded && !!latestMap, retry: false })
  const historyQuery = useQuery({ queryKey: ['farm-overview-surveys', farmId], queryFn: ({ signal }) => getPublishedSurveyHistory(token, farmId, signal), enabled: farmLoaded, retry: false })
  const ordersQuery = useQuery({ queryKey: ['farm-overview-orders', session?.tenant?.id], queryFn: ({ signal }) => getOwnerOrders(token, 1, '', signal), enabled: farmLoaded && owner, retry: false })
  const zonesQuery = useQuery({ queryKey: ['farm-overview-zones', farmId], queryFn: () => getZones(token, farmId), enabled: farmLoaded, retry: false })

  if (farmQuery.isPending) return <CommonState type="loading" title="Đang tải nông trại" />
  if (farmQuery.isError) {
    return farmQuery.error instanceof ApiError && farmQuery.error.status === 403
      ? <CommonState type="forbidden" />
      : <CommonState type="error" description={farmQuery.error.message} retry={() => farmQuery.refetch()} />
  }

  const farm = farmQuery.data
  const code = readableCode(farm.code)
  const coordinates = farm.centerPoint?.coordinates
  const center: LatLngTuple | null = coordinates ? [coordinates[1], coordinates[0]] : null
  const surveys = [...(historyQuery.data ?? [])].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  // API đơn của Owner chưa lọc theo nông trại: lọc phía FE trên 20 đơn mới nhất.
  const activeOrder = (ordersQuery.data?.items ?? []).find(order => order.farmId.toLowerCase() === farm.id.toLowerCase() && !finishedOrder(order.status))
  const boundary = mapDetailQuery.data ? mapBoundary(mapDetailQuery.data.boundaryGeoJson) : null
  const plants = mapDetailQuery.data?.plants.filter(plant => plant.lifecycleStatus.toUpperCase() === 'ACTIVE' && Number.isFinite(plant.lat) && Number.isFinite(plant.lon)) ?? []
  const mapsLoading = mapsQuery.isLoading || mapDetailQuery.isLoading
  const registerLink = `/survey-requests/new?farmId=${farm.id}`
  const baseMapsLink = `/farms/${encodeURIComponent(farm.id)}/base-maps`

  async function copyCoordinates() {
    if (!center) return
    try { await navigator.clipboard.writeText(`${center[0].toFixed(7)}, ${center[1].toFixed(7)}`); void message.success('Đã sao chép tọa độ.') }
    catch { void message.error('Không sao chép được. Hãy chọn và sao chép thủ công.') }
  }

  const mapCaption = latestMap
    ? { title: `Ranh giới đã duyệt · bản đồ v${latestMap.versionNumber}`, text: latestMap.publishedAt ? `Công bố ${dateShort(latestMap.publishedAt)}` : null, link: <Link className="workflow-detail-link" to={baseMapsLink}>Mở bản đồ <ArrowRightOutlined /></Link> }
    : activeOrder
      ? { title: 'Bản đồ đang được xử lý', text: `Từ đơn ${activeOrder.orderNumber}. Trụ cây hiện sau khi kết quả được công bố.`, link: <Link className="workflow-detail-link" to={`/survey-payments/${encodeURIComponent(activeOrder.surveyOrderId)}`}>Xem đơn <ArrowRightOutlined /></Link> }
      : center
        ? { title: 'Chưa có bản đồ nền', text: 'Bản đồ trụ cây và ranh giới sẽ có sau lần khảo sát đầu tiên.', link: owner ? <Link className="workflow-detail-link" to={registerLink}>Đăng ký khảo sát <ArrowRightOutlined /></Link> : null }
        : { title: 'Chưa có vị trí vườn', text: 'Cập nhật tọa độ tâm của nông trại để xem vườn trên bản đồ.', link: null }
  const showMap = !mapsLoading && (plants.length > 0 || !!boundary || !!center)

  return (
    <>
      <Link className="back-link" to="/farms"><ArrowLeftOutlined /> Danh sách nông trại</Link>
      <section className="resource-page-heading detail-heading farm-overview-heading">
        <div>
          <div className="farm-overview-title"><h1>{farm.name}</h1><Tag color={isActiveStatus(farm.status) ? 'success' : 'default'} bordered={false}>{isActiveStatus(farm.status) ? 'Đang hoạt động' : 'Ngừng hoạt động'}</Tag></div>
          <p>{[code, farm.address ?? 'Chưa cập nhật địa chỉ'].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="farm-overview-actions">
          <Link className="workflow-detail-link" to={baseMapsLink}>Bản đồ và trụ cây</Link>
          <Link className="workflow-detail-link" to={`/zones?farmId=${farm.id}`}>Khu vực</Link>
          {owner ? <Link className="workflow-detail-link" to="/survey-payments">Đơn và thanh toán</Link> : null}
          {owner ? <Link className="primary-action-link" to={registerLink}>Đăng ký khảo sát</Link> : null}
        </div>
      </section>

      <div className="farm-overview-metrics">
        <Metric label="Diện tích" value={farm.areaHectares == null ? '—' : `${farm.areaHectares.toLocaleString('vi-VN')} ha`} hint={farm.areaHectares == null ? 'Chưa cập nhật' : undefined} />
        <Metric label="Số trụ cây" value={latestMap ? latestMap.totalPoles.toLocaleString('vi-VN') : mapsQuery.isLoading ? '…' : '—'} hint={latestMap || mapsQuery.isLoading ? undefined : 'Sau khảo sát đầu tiên'} />
        <Metric label="Lần khảo sát" value={historyQuery.isLoading ? '…' : historyQuery.isError ? '—' : surveys.length} />
        <Metric label="Khảo sát gần nhất" value={surveys[0] ? dateShort(surveys[0].publishedAt) : historyQuery.isLoading ? '…' : '—'} />
      </div>

      <div className="farm-overview-grid">
        <section className="resource-panel farm-overview-map-card">
          <div className="farm-overview-map">
            {mapsLoading ? <div className="farm-overview-map-empty"><span>Đang tải bản đồ…</span></div>
              : showMap ? <Suspense fallback={<div className="farm-overview-map-empty"><span>Đang tải bản đồ…</span></div>}><FarmOverviewMap center={center} boundary={boundary} plants={plants} pending={!latestMap && !!activeOrder} /></Suspense>
                : <div className="farm-overview-map-empty"><EnvironmentOutlined aria-hidden="true" /></div>}
          </div>
          <div className="farm-overview-map-caption">
            <div><strong>{mapCaption.title}</strong>{mapCaption.text ? <span>{mapCaption.text}</span> : null}</div>
            {mapCaption.link}
          </div>
        </section>

        <section className="resource-panel farm-overview-info">
          <strong className="farm-overview-section-title">Thông tin</strong>
          <dl>
            {code ? <div><dt>Mã vườn</dt><dd>{code}</dd></div> : null}
            <div><dt>Ngày tạo</dt><dd>{dateOnly(farm.createdAt)}</dd></div>
            <div><dt>Khu vực</dt><dd>{zonesQuery.data ? <Link to={`/zones?farmId=${farm.id}`}>{zonesQuery.data.length ? `${zonesQuery.data.length} khu` : 'Chưa có khu'}</Link> : zonesQuery.isLoading ? '…' : '—'}</dd></div>
            <div><dt>Tọa độ tâm</dt><dd>{center ? `${center[0].toFixed(7)}, ${center[1].toFixed(7)}` : 'Chưa cập nhật'}</dd></div>
          </dl>
          {center ? <div className="farm-overview-coordinate-actions">
            <Button size="small" icon={<CopyOutlined />} onClick={() => { void copyCoordinates() }}>Sao chép</Button>
            <a className="workflow-detail-link" href={`https://www.google.com/maps?q=${center[0]},${center[1]}`} target="_blank" rel="noopener noreferrer"><ExportOutlined /> Google Maps</a>
          </div> : null}
        </section>
      </div>

      <section className="resource-panel farm-overview-surveys">
        <div className="farm-overview-surveys-head">
          <strong className="farm-overview-section-title">Khảo sát</strong>
          {owner ? <Link className="workflow-detail-link" to="/survey-payments">Tất cả đơn</Link> : null}
        </div>
        {activeOrder ? <StatusNote tone={orderTone(activeOrder.status)}
          title={`Đơn ${activeOrder.orderNumber} · ${orderStatusLabels[activeOrder.status] ?? activeOrder.status}`}
          description={canConfirmOwnerAppointment(activeOrder) ? `Manager đề xuất bay lúc ${new Date(activeOrder.currentAppointment!.startAt).toLocaleString('vi-VN')}. Xác nhận lịch trong trang đơn.` : serviceName(activeOrder.serviceCode)}
          extra={<Link className="workflow-detail-link" to={`/survey-payments/${encodeURIComponent(activeOrder.surveyOrderId)}`}>{canConfirmOwnerAppointment(activeOrder) ? 'Xác nhận lịch' : 'Xem đơn'}</Link>} /> : null}
        {historyQuery.isLoading ? <p className="form-hint">Đang tải lịch sử khảo sát…</p>
          : surveys.length ? <ul className="farm-overview-survey-list">
            {surveys.map(survey => <li key={survey.publicationId}>
              <span>{dateShort(survey.publishedAt)} · {serviceName(survey.serviceCode)}</span>
              {owner ? <Link className="workflow-detail-link" to={`/survey-payments/${encodeURIComponent(survey.orderId)}/result`}>Xem kết quả</Link> : null}
            </li>)}
          </ul>
          : !activeOrder ? <div className="farm-overview-surveys-empty">
            <strong>Chưa có khảo sát nào</strong>
            <span>Khảo sát bằng drone lập bản đồ trụ cây, ranh giới vườn và (tùy gói) sàng lọc bệnh.</span>
            {owner ? <Link className="primary-action-link" to={registerLink}>Đăng ký khảo sát đầu tiên</Link> : null}
          </div> : null}
      </section>
    </>
  )
}
