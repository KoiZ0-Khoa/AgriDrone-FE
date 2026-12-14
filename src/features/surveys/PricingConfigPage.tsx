import { ReloadOutlined } from '@ant-design/icons'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Space, Tabs, Tag } from 'antd'
import { useState } from 'react'
import { ApiError } from '../../api/client'
import { useAuth } from '../auth/AuthContext'
import { getPricingSection, pricingConfigKey, pricingSections, type PricingSection, type PricingSectionResponse } from './pricingApi'
import { PricingSectionCard } from './PricingSectionCard'
import { PricingHistoryTab } from './PricingHistoryTab'
import { PricingSimulationTab } from './PricingSimulationTab'
import { dateTime } from './workflow'
import './pricing-config.css'

export function PricingConfigPage() {
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const [editing, setEditing] = useState<PricingSection | null>(null)

  const queries = useQueries({
    queries: pricingSections.map(section => ({
      queryKey: [...pricingConfigKey, section],
      queryFn: ({ signal }: { signal: AbortSignal }) => getPricingSection(token, section, signal),
      retry: (count: number, error: unknown) => !(error instanceof ApiError && [401, 403, 404, 405].includes(error.status)) && count < 2,
    })),
  })
  const loaded = queries.map(query => query.data).filter(Boolean) as PricingSectionResponse<PricingSection>[]
  const version = loaded.length ? Math.max(...loaded.map(item => item.versionNumber)) : null
  const usingDefaults = loaded.length > 0 && loaded.some(item => item.source === 'DEFAULT_CONFIG')
  const lastChanged = loaded.map(item => item.effectiveFrom).filter(Boolean).sort().at(-1) ?? null
  const fetching = queries.some(query => query.isFetching)

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Kinh doanh · Bảng giá V3</span>
        <h1>Bảng giá & phí di chuyển</h1>
        <p>Giá dịch vụ, phí di chuyển từ trạm, thời hạn vận hành và chi phí nội bộ. Mỗi lần lưu tạo một phiên bản mới; yêu cầu khảo sát đã gửi giữ nguyên báo giá đã chốt.</p>
      </div>
      <Space wrap>
        {version != null ? <span className="pricing-version-meta">
          {usingDefaults ? <Tag>Giá mặc định</Tag> : <Tag color="green">Phiên bản v{version}</Tag>}
          {lastChanged ? <span>Cập nhật {dateTime(lastChanged)}</span> : null}
        </span> : null}
        <Button icon={<ReloadOutlined />} loading={fetching} onClick={() => { void client.invalidateQueries({ queryKey: pricingConfigKey }) }}>Tải lại</Button>
      </Space>
    </section>

    <Tabs defaultActiveKey="config" items={[
      { key: 'config', label: 'Cấu hình', children: <>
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
    ]} />
  </>
}
