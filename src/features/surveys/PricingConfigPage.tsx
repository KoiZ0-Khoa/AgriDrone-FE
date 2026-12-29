import { ReloadOutlined } from '@ant-design/icons'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Space, Tabs, Tag } from 'antd'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { useAuth } from '../auth/AuthContext'
import { commercialPoliciesKey, getCommercialPolicies } from './commercialPoliciesApi'
import { evaluateCommercialState } from './commercialPolicyActions'
import { getPricingSection, pricingConfigKey, pricingSections, type PricingSection, type PricingSectionResponse } from './pricingApi'
import { PricingHistoryTab } from './PricingHistoryTab'
import { PricingSectionCard } from './PricingSectionCard'
import { PricingSimulationTab } from './PricingSimulationTab'
import { ServicesOperationsTab } from './ServicesOperationsTab'
import { dateTime } from './workflow'
import './pricing-config.css'

const validTabs = ['config', 'simulate', 'history', 'services'] as const
type PricingTab = typeof validTabs[number]

function parseTab(raw: string | null): PricingTab {
  return validTabs.includes(raw as PricingTab) ? (raw as PricingTab) : 'config'
}

export function PricingConfigPage() {
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const activeTab = parseTab(params.get('tab'))
  const [editing, setEditing] = useState<PricingSection | null>(null)

  const queries = useQueries({
    queries: pricingSections.map(section => ({
      queryKey: [...pricingConfigKey, section],
      queryFn: ({ signal }: { signal: AbortSignal }) => getPricingSection(token, section, signal),
      retry: (count: number, error: unknown) => !(error instanceof ApiError && [401, 403, 404, 405].includes(error.status)) && count < 2,
    })),
  })
  const commercialQuery = useQuery({
    queryKey: commercialPoliciesKey,
    queryFn: ({ signal }) => getCommercialPolicies(token, signal),
    retry: (count, error) => !(error instanceof ApiError && [401, 403, 404, 405].includes(error.status)) && count < 2,
  })

  const loaded = queries.map(query => query.data).filter(Boolean) as PricingSectionResponse<PricingSection>[]
  const version = loaded.length ? Math.max(...loaded.map(item => item.versionNumber)) : null
  const usingDefaults = loaded.length > 0 && loaded.some(item => item.source === 'DEFAULT_CONFIG')
  const lastChanged = loaded.map(item => item.effectiveFrom).filter(Boolean).sort().at(-1) ?? null
  const fetching = queries.some(query => query.isFetching) || commercialQuery.isFetching

  const commercialState = evaluateCommercialState(commercialQuery.data, Date.now())
  const servicesBadge = commercialQuery.data
    ? !commercialState.usable
      ? <Tag color="warning">Cần thiết lập</Tag>
      : commercialState.pendingSync
        ? <Tag color="warning">Chờ kích hoạt</Tag>
        : null
    : null

  const setTab = (next: PricingTab) => {
    setParams(next === 'config' ? {} : { tab: next }, { replace: true })
  }

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Kinh doanh · Quản trị dịch vụ & bảng giá</span>
        <h1>Dịch vụ & bảng giá</h1>
        <p>Cấu hình bảng giá thực tế, phí di chuyển, nội dung dịch vụ MAP / COMBO và trạng thái mở đăng ký khảo sát tại một nơi duy nhất.</p>
      </div>
      <Space wrap>
        {version != null ? <span className="pricing-version-meta">
          {usingDefaults ? <Tag>Giá mặc định</Tag> : <Tag color="green">Phiên bản v{version}</Tag>}
          {lastChanged ? <span>Cập nhật {dateTime(lastChanged)}</span> : null}
        </span> : null}
        {commercialQuery.data ? (
          commercialState.bookingOpen
            ? <Tag color="green">Đăng ký công khai: Đang mở</Tag>
            : <Tag color="warning">Đăng ký công khai: Đang đóng</Tag>
        ) : null}
        <Button icon={<ReloadOutlined />} loading={fetching} onClick={() => {
          void client.invalidateQueries({ queryKey: pricingConfigKey })
          void client.invalidateQueries({ queryKey: commercialPoliciesKey })
        }}>Tải lại</Button>
      </Space>
    </section>

    <Tabs activeKey={activeTab} onChange={key => setTab(parseTab(key))} items={[
      { key: 'config', label: 'Bảng giá & phí di chuyển', children: <>
        {usingDefaults ? <Alert className="workflow-notice" type="info" showIcon
          title="Đang dùng giá mặc định của hệ thống, chưa có phiên bản nào được lưu."
          description="Lần lưu đầu tiên ở bất kỳ nhóm nào sẽ tạo phiên bản v1 cho toàn bộ bảng giá (các nhóm còn lại giữ giá trị mặc định đang hiển thị)." /> : null}
        <div className="pricing-section-grid">
          {pricingSections.map((section, index) => {
            const query = queries[index]
            return <PricingSectionCard key={section} token={token} section={section}
              data={query.data as PricingSectionResponse<typeof section> | undefined}
              loading={query.isPending} error={query.error} retry={() => { void query.refetch() }}
              editing={editing === section} editLocked={editing !== null && editing !== section}
              onEdit={() => setEditing(section)} onDone={() => setEditing(null)} />
          })}
        </div>
      </> },
      { key: 'simulate', label: 'Mô phỏng', children: <PricingSimulationTab token={token} version={usingDefaults ? null : version}
        servicePricing={queries[0].data as PricingSectionResponse<'service-pricing'> | undefined}
        travel={queries[1].data as PricingSectionResponse<'travel'> | undefined} /> },
      { key: 'history', label: 'Lịch sử', children: <PricingHistoryTab token={token} /> },
      {
        key: 'services',
        label: <span className="pricing-tab-label">Dịch vụ & vận hành{servicesBadge}</span>,
        children: <ServicesOperationsTab
          token={token}
          query={commercialQuery}
          servicePricing={queries[0].data as PricingSectionResponse<'service-pricing'> | undefined}
          operationalWindows={queries[2].data as PricingSectionResponse<'operational-windows'> | undefined}
          onGoToPricing={() => setTab('config')}
        />,
      },
    ]} />
  </>
}
