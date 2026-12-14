import { ArrowRightOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Drawer, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { ActionModal } from '../../management/ActionModal'
import type { Action } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { getPriceHistory } from './api'
import {
  activationAction, bundleAction, createServiceAction, isEffective, policyActions, priceAction, revisionAction, serviceNames,
} from './commercialPolicyActions'
import { getCommercialPolicies, serviceCodes, type CommercialPolicies, type Price, type ServiceCode } from './commercialPoliciesApi'
import { dateTime, priceLabel, serviceLabels, workflowError } from './workflow'

export function ServicesPage() {
  const token = useAuth().session!.accessToken
  const [action, setAction] = useState<Action | null>(null)
  const [history, setHistory] = useState<ServiceCode | null>(null)
  const query = useQuery({
    queryKey: ['v3-commercial-policies'],
    queryFn: ({ signal }) => getCommercialPolicies(token, signal),
    retry: (count, error) => !(error instanceof ApiError && [401, 403, 404, 405].includes(error.status)) && count < 2,
  })
  const data = query.data
  const comboId = data?.services.find(service => service.code === 'COMBO')?.id
  const needsComboHistory = Boolean(comboId && data?.prices.some(price => price.surveyServiceId === comboId
    && (price.mappingPricePerPole == null || price.plantHealthPricePerPole == null)))
  const comboHistory = useQuery({
    queryKey: ['combo-price-history', comboId],
    queryFn: ({ signal }) => getPriceHistory(token, comboId!, signal),
    enabled: needsComboHistory,
    retry: false,
  })
  const comboRates = new Map(comboHistory.data?.map(price => [price.priceVersionId, price]))
  const now = Date.now()
  const active = data?.activation
  const activeBundle = data?.bundles.find(bundle => bundle.id === active?.activeBusinessPolicyVersionId)
  const rows = serviceCodes.map(code => {
    const service = data?.services.find(item => item.code === code)
    const revisions = data?.revisions.filter(item => item.surveyServiceId === service?.id) ?? []
    const prices = (data?.prices.filter(item => item.surveyServiceId === service?.id) ?? []).map(price => {
      const rates = code === 'COMBO' ? comboRates.get(price.id) : undefined
      return rates ? {
        ...price,
        mappingPricePerPole: price.mappingPricePerPole ?? rates.mappingPricePerPole,
        plantHealthPricePerPole: price.plantHealthPricePerPole ?? rates.plantHealthPricePerPole,
      } : price
    })
    return { code, service, revisions, prices }
  })

  let error = workflowError(query.error)
  if (query.error instanceof ApiError && [404, 405].includes(query.error.status)) {
    error = 'Máy chủ chưa cung cấp API đọc chính sách thương mại V3. Hãy triển khai bản BE có các API quản trị V3 rồi tải lại.'
  }

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Dịch vụ khảo sát</span>
        <h1>Dịch vụ & đơn giá</h1>
        <p>Danh mục dịch vụ, nội dung và gói chính sách (bundle) dùng cho trang Đăng ký khảo sát.</p>
      </div>
      <Space wrap>
      <Link to={pricingConfigPath}><Button icon={<ArrowRightOutlined />} iconPlacement="end">Bảng giá & phí di chuyển</Button></Link>
      <Button icon={<ReloadOutlined />} loading={query.isFetching || comboHistory.isFetching} onClick={() => {
        void query.refetch()
        if (needsComboHistory) void comboHistory.refetch()
      }}>Tải lại</Button>
      </Space>
    </section>

    <Alert className="workflow-notice" type="info" showIcon
      title={<>Số tiền thực tế lấy từ <Link to={pricingConfigPath}>Bảng giá & phí di chuyển</Link></>}
      description="Đơn giá, tiền cọc, hạn khiếu nại và quy tắc hủy ở trang này chỉ dùng để khởi tạo gói chính sách (bundle). Hệ thống vẫn cần một gói đang kích hoạt để nhận yêu cầu, nhưng báo giá, tiền cọc và hóa đơn đều tính theo Bảng giá & phí di chuyển." />

    {query.isError ? <CommonState type="error" description={error} retry={() => query.refetch()} /> : <section className="resource-panel">
      <h2>Dịch vụ MAP và COMBO</h2>
      <Table rowKey="code" loading={query.isPending} dataSource={data ? rows : []} pagination={false} scroll={{ x: 770 }} columns={[
        { title: 'Dịch vụ', render: (_, { code, service, revisions, prices }) => <>
          <strong>{revisions[0]?.name ?? service?.name ?? serviceNames[code]}</strong>
          <p className="form-hint">{code}{revisions[0] ? ` · Nội dung v${revisions[0].versionNumber}` : ' · Chưa ban hành nội dung'}
            {' · '}{prices.some(item => isEffective(item, now)) ? `Đã có đơn giá khởi tạo (v${prices.find(item => isEffective(item, now))!.versionNumber})` : 'Chưa có đơn giá khởi tạo'}</p>
        </> },
        { title: 'Trạng thái', render: (_, { service }) => service ? <Tag color={service.status === 'ACTIVE' ? 'success' : 'default'}>{serviceLabels[service.status]}</Tag> : 'Chưa tạo' },
        // Cột đơn giá đã ẩn: số đang áp dụng nằm ở Bảng giá & phí di chuyển, đơn giá ở đây chỉ để khởi tạo bundle.
        { title: 'Thao tác', render: (_, { code, service, revisions, prices }) => service ? <Space wrap>
          <Button disabled={!prices.length} onClick={() => setHistory(code)}>Lịch sử đơn giá khởi tạo</Button>
          {service.status === 'ACTIVE' ? <>
            <Button onClick={() => setAction(revisionAction(token, service, revisions[0], activeBundle?.serviceRevisionIds.includes(revisions[0]?.id)))}>Ban hành nội dung</Button>
            <Button loading={code === 'COMBO' && comboHistory.isFetching} onClick={() => setAction(priceAction(token, service, prices[0]))}>Đơn giá khởi tạo</Button>
          </> : null}
        </Space> : <Button onClick={() => setAction(createServiceAction(token, code))}>Tạo dịch vụ {code}</Button> },
      ]} />
    </section>}

    {data && !query.isError ? <CommercialPolicyPanels data={data} token={token} now={now} open={setAction} /> : null}
    {history ? <Drawer open size={680} title={`Lịch sử đơn giá khởi tạo · ${history}`} onClose={() => setHistory(null)}>
      <p className="form-hint">Đơn giá ở đây chỉ dùng để khởi tạo gói chính sách. Đơn giá đang áp dụng xem tại <Link to={pricingConfigPath}>Bảng giá & phí di chuyển</Link>.</p>
      <Table<Price> rowKey="id" dataSource={rows.find(row => row.code === history)?.prices ?? []} columns={[
        { title: 'Phiên bản', dataIndex: 'versionNumber' },
        { title: 'Đơn giá', render: (_, price) => <PriceDisplay price={price} combo={history === 'COMBO'} /> },
        { title: 'Hiệu lực từ', render: (_, price) => dateTime(price.effectiveFrom) },
        { title: 'Kết thúc', render: (_, price) => price.effectiveTo ? dateTime(price.effectiveTo) : 'Chưa kết thúc' },
      ]} />
    </Drawer> : null}
    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}
  </>
}

function PriceDisplay({ price, combo }: { price: Price; combo: boolean }) {
  const { pricePerPole, currency, mappingPricePerPole, plantHealthPricePerPole } = price
  return <>
    <strong>{combo ? 'Tổng ' : ''}{priceLabel(pricePerPole, currency)}</strong>
    {combo && mappingPricePerPole != null && plantHealthPricePerPole != null ? <div className="form-hint">
      <div>Bản đồ · {priceLabel(mappingPricePerPole, currency)}</div>
      <div>Sàng lọc bệnh · {priceLabel(plantHealthPricePerPole, currency)}</div>
    </div> : null}
  </>
}

const onOff = (value: boolean) => value ? 'Bật' : 'Tắt'
const pricingConfigPath = '/system/pricing-config'

function CommercialPolicyPanels({ data, token, now, open }: { data: CommercialPolicies; token: string; now: number; open: (action: Action) => void }) {
  const { deposits: [deposit], claims: [claim], cancellations: [cancellation], bundles, activation } = data
  const actions = policyActions(token, data)
  const publishBundle = bundleAction(token, data, now)
  const latestBundle = bundles[0]
  const activeBundle = bundles.find(item => item.id === activation?.activeBusinessPolicyVersionId)
  const bundleServices = (bundle: typeof latestBundle) => bundle.serviceRevisionIds.flatMap(id => {
    const revision = data.revisions.find(item => item.id === id && isEffective(item, now))
    const service = data.services.find(item => item.id === revision?.surveyServiceId && item.status === 'ACTIVE')
    const price = data.prices.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    return service && price ? [service.code] : []
  })
  const usable = activeBundle != null && isEffective(activeBundle, now)
    && bundleServices(activeBundle).length > 0
    && isEffective(data.deposits.find(item => item.id === activeBundle.surveyDepositPolicyId), now)
    && isEffective(data.claims.find(item => item.id === activeBundle.claimPolicyId), now)
    && isEffective(data.cancellations.find(item => item.id === activeBundle.cancellationPolicyId), now)
  const bookingOpen = usable && activation?.publicIntakeEnabled && activation.captureEnabled && activation.releaseEnabled
  const policyRows = [
    // Không hiện số tiền/thời hạn: giá trị thực tế nằm ở Bảng giá & phí di chuyển.
    { name: 'Tiền cọc', version: deposit, action: actions.deposit },
    { name: 'Khiếu nại', version: claim, action: actions.claim },
    { name: 'Hủy đơn', version: cancellation, action: actions.cancellation },
  ]

  return <>
    <section className="resource-panel">
      <h2>Chính sách dùng chung <Tag>Chỉ dùng khởi tạo bundle</Tag></h2>
      <p className="form-hint">Cần đủ 3 chính sách để ban hành gói. Số tiền cọc, hạn khiếu nại và quy tắc hoàn cọc khi hủy đang áp dụng xem tại <Link to={pricingConfigPath}>Bảng giá & phí di chuyển</Link>.</p>
      <Table rowKey="name" dataSource={policyRows} pagination={false} scroll={{ x: 650 }} columns={[
        { title: 'Chính sách', dataIndex: 'name' },
        { title: 'Phiên bản mới nhất', render: (_, row) => row.version ? <>v{row.version.versionNumber} · Đã thiết lập</> : 'Chưa thiết lập' },
        { title: 'Thao tác', render: (_, row) => <Button onClick={() => open(row.action)}>Ban hành phiên bản</Button> },
      ]} />
    </section>
    <section className="resource-panel">
      <h2>Gói chính sách và mở đăng ký</h2>
      <p>{latestBundle ? `Phiên bản mới nhất: v${latestBundle.versionNumber}` : 'Chưa ban hành gói chính sách.'}</p>
      {activeBundle ? <p>Đang áp dụng: v{activeBundle.versionNumber}{usable ? ` · ${bundleServices(activeBundle).join(', ')}` : ''}</p> : null}
      <Space wrap>
        <Tag color={bookingOpen ? 'success' : 'default'}>{bookingOpen ? 'Đăng ký công khai đang mở' : 'Đăng ký công khai đang đóng'}</Tag>
        {activation ? <>
          <Tag>Tiếp nhận: {onOff(activation.publicIntakeEnabled)}</Tag>
          <Tag>Thu thập: {onOff(activation.captureEnabled)}</Tag>
          <Tag>Phát hành: {onOff(activation.releaseEnabled)}</Tag>
        </> : null}
      </Space>
      {activation && !usable ? <Alert type="warning" showIcon title="Gói đang áp dụng thiếu cấu hình còn hiệu lực. Hãy kiểm tra các phiên bản và kích hoạt gói hợp lệ." /> : null}
      {!publishBundle ? <p className="form-hint">Cần ít nhất một dịch vụ đã có nội dung và giá cùng đủ ba chính sách dùng chung để ban hành gói.</p> : <p className="form-hint">Sau khi ban hành, kích hoạt gói mới để áp dụng. Ban hành gói mới kết thúc hiệu lực của gói trước.</p>}
      <Space wrap>
        <Button disabled={!publishBundle} onClick={() => { if (publishBundle) open(publishBundle) }}>Ban hành gói chính sách</Button>
        {latestBundle && isEffective(latestBundle, now) ?
          <Button type="primary" onClick={() => open(activationAction(token, latestBundle, activation))}>
            {latestBundle.id === activeBundle?.id ? 'Cập nhật trạng thái hoạt động' : `Kích hoạt gói v${latestBundle.versionNumber}`}
          </Button> : null}
      </Space>
    </section>
  </>
}
