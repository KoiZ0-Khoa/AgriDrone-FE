import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Button, Select, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { CommonState } from '../../components/CommonState'
import { getPricingHistory, pricingConfigKey, type PricingChangedSection, type PricingConfig } from './pricingApi'
import {
  changedSectionLabels, formatPricingValue, pricingError, pricingFieldMeta, pricingHistoryWithChanges,
  type PricingChange, type PricingField,
} from './pricingWorkflow'
import { dateTime } from './workflow'

type Row = { version: PricingConfig; changes: PricingChange[] | null }

const pageSizes = [20, 50, 100] as const
const sectionColors: Record<PricingChangedSection, string> = {
  ALL: 'default', SERVICE_PRICING: 'green', TRAVEL: 'blue', OPERATIONAL_WINDOWS: 'gold', OPERATING_COSTS: 'purple',
}

export function PricingHistoryTab({ token }: { token: string }) {
  const [limit, setLimit] = useState<number>(20)
  const [section, setSection] = useState<PricingChangedSection | 'ANY'>('ANY')
  // Nằm dưới prefix pricingConfigKey: lưu nhóm nào ở tab Cấu hình thì lịch sử cũng tải lại.
  const query = useQuery({
    queryKey: [...pricingConfigKey, 'history', limit],
    queryFn: ({ signal }) => getPricingHistory(token, limit, signal),
    retry: false,
    // Giữ danh sách cũ khi bấm "Xem thêm" để bảng không bị trống trong lúc tải.
    placeholderData: keepPreviousData,
  })

  // Ghép cặp với phiên bản liền trước trên toàn bộ danh sách rồi mới lọc theo nhóm.
  const rows: Row[] = pricingHistoryWithChanges(query.data ?? [])
  const visible = section === 'ANY' ? rows : rows.filter(row => row.version.changedSection === section)
  const reachedLimit = (query.data?.length ?? 0) >= limit
  const nextLimit = pageSizes.find(size => size > limit)

  if (query.isError) return <CommonState type="error" description={pricingError(query.error)} retry={() => { void query.refetch() }} />

  return <section className="resource-panel">
    <div className="resource-panel-heading">
      <div>
        <strong>Lịch sử phiên bản</strong>
        <span>Mỗi lần lưu một nhóm tạo một phiên bản mới cho toàn bộ bảng giá. Bấm vào một dòng để xem các trường đã đổi.</span>
      </div>
      <Space wrap>
        <Select<PricingChangedSection | 'ANY'> value={section} onChange={setSection} style={{ minWidth: 200 }} aria-label="Lọc theo nhóm"
          options={[{ value: 'ANY', label: 'Tất cả nhóm' }, ...(Object.keys(changedSectionLabels) as PricingChangedSection[]).map(key => ({ value: key, label: changedSectionLabels[key] }))]} />
      </Space>
    </div>

    <Table<Row> rowKey={row => row.version.versionNumber} loading={query.isPending} dataSource={visible} pagination={false} scroll={{ x: 960 }}
      locale={{ emptyText: rows.length ? 'Không có phiên bản nào của nhóm này trong danh sách đã tải.' : 'Chưa có phiên bản nào được lưu. Hệ thống đang dùng giá mặc định.' }}
      expandable={{ expandedRowRender: row => <VersionChanges row={row} />, expandRowByClick: true }}
      columns={[
        { title: 'Phiên bản', width: 120, render: (_, { version }) => <><strong>v{version.versionNumber}</strong>{!version.effectiveTo ? <> <Tag color="green">Hiện hành</Tag></> : null}</> },
        { title: 'Nhóm đã sửa', render: (_, { version }) => <Tag color={sectionColors[version.changedSection] ?? 'default'}>{changedSectionLabels[version.changedSection] ?? version.changedSection}</Tag> },
        { title: 'Thay đổi', render: (_, row) => row.changes == null ? <span className="pricing-muted">{row.version.versionNumber === 1 ? 'Khởi tạo' : '—'}</span>
          : row.changes.length ? `${row.changes.length} trường` : <span className="pricing-muted">Không đổi giá trị</span> },
        { title: 'Người sửa', render: (_, { version }) => version.createdByName ?? <span className="pricing-muted">Không rõ</span> },
        { title: 'Hiệu lực', render: (_, { version }) => <><div>Từ {dateTime(version.effectiveFrom)}</div>{version.effectiveTo ? <div className="pricing-muted">Đến {dateTime(version.effectiveTo)}</div> : null}</> },
        { title: 'Lý do', render: (_, { version }) => version.reasonCode ?? '—' },
        { title: 'Chứng từ', render: (_, { version }) => version.evidenceReference || <span className="pricing-muted">Không có</span> },
      ]} />

    {reachedLimit ? <div className="pricing-editor-actions">
      {nextLimit
        ? <Button loading={query.isFetching} onClick={() => setLimit(nextLimit)}>Xem thêm (tối đa {nextLimit} phiên bản)</Button>
        : <span className="pricing-muted">Đang hiển thị {limit} phiên bản gần nhất (giới hạn của máy chủ).</span>}
    </div> : null}
  </section>
}

function VersionChanges({ row }: { row: Row }) {
  const { version, changes } = row
  if (changes == null && version.versionNumber === 1) {
    return <div className="pricing-history-detail">
      <p className="pricing-audit">Phiên bản đầu tiên. Giá trị khởi tạo của bảng giá:</p>
      <dl className="pricing-snapshot">
        {(Object.keys(pricingFieldMeta) as PricingField[]).map(field => <div key={field}><dt>{pricingFieldMeta[field].label}</dt><dd>{formatPricingValue(field, version[field])}</dd></div>)}
      </dl>
    </div>
  }
  if (changes == null) return <p className="pricing-audit">Chưa tải phiên bản v{version.versionNumber - 1} nên chưa so sánh được. Bấm “Xem thêm” để tải thêm phiên bản.</p>
  if (!changes.length) return <p className="pricing-audit">Phiên bản này lưu lại nhưng không đổi giá trị nào so với v{version.versionNumber - 1}.</p>
  return <table className="pricing-change-table">
    <thead><tr><th>Mục</th><th>v{version.versionNumber - 1}</th><th>v{version.versionNumber}</th></tr></thead>
    <tbody>{changes.map(change => <tr key={change.field}><td>{change.label}</td><td>{change.before}</td><td><strong>{change.after}</strong></td></tr>)}</tbody>
  </table>
}
