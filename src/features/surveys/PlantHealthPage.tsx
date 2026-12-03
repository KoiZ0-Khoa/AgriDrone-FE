import { ReloadOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Collapse, Drawer, Input, Select, Space, Table, Tag, Typography } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { ActionModal } from '../../management/ActionModal'
import { text, type Action, type Field } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { changeGuidanceState, createAndActivateGuidance, getGuidanceHistory, getPlantHealth, type PlantHealthLabel, type SourcedGuidance } from './plantHealthApi'
import { comboFindingLabel, normalizeComboClassCode } from './resultReviewWorkflow'
import { dateTime, workflowError } from './workflow'

const statusLabels = { EFFECTIVE: 'Có hiệu lực', SCHEDULED: 'Lên lịch', DRAFT: 'Bản nháp', EXPIRED: 'Hết hiệu lực', RETIRED: 'Ngừng sử dụng' }
const statusColors = { EFFECTIVE: 'success', SCHEDULED: 'blue', DRAFT: 'warning', EXPIRED: 'default', RETIRED: 'default' }
const statusPriority = { EFFECTIVE: 0, DRAFT: 1, SCHEDULED: 2, EXPIRED: 3, RETIRED: 4 }
type GuidanceStatus = keyof typeof statusLabels
type GuidanceFilter = 'CURRENT' | 'ALL' | GuidanceStatus
type GuidanceVersion = { guide: SourcedGuidance; status: GuidanceStatus }
type GuidanceRow = { code: string; name: string; current: GuidanceVersion; versions: GuidanceVersion[] }
const statusFilters = [
  { value: 'CURRENT', label: 'Có hiệu lực, lên lịch và bản nháp' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
  ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
]
const guidanceHistoryKey = ['plant-health-guidance-history'] as const
const validCode = /^[A-Za-z][A-Za-z0-9_-]*$/
function labelName(code: string, originalName = code) {
  if (code === 'MECHANICAL_SCAR') return 'Sẹo do va chạm'
  const translated = comboFindingLabel(code)
  return translated === code ? originalName : translated
}

function guidanceStatus(guide: SourcedGuidance, now: number): GuidanceStatus {
  if (guide.status !== 'ACTIVE') return guide.status
  if (Date.parse(guide.effectiveFrom) > now) return 'SCHEDULED'
  if (guide.effectiveTo && Date.parse(guide.effectiveTo) <= now) return 'EXPIRED'
  return 'EFFECTIVE'
}

function normalizeSearch(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim()
}

export function PlantHealthPage() {
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const [action, setAction] = useState<Action | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<GuidanceFilter>('CURRENT')
  const [historyCode, setHistoryCode] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [activationFailure, setActivationFailure] = useState<{ id: string; message: string }>()
  const catalogue = useQuery({ queryKey: ['plant-health-master-data'], queryFn: ({ signal }) => getPlantHealth(token, signal) })
  const history = useQuery({ queryKey: guidanceHistoryKey, queryFn: ({ signal }) => getGuidanceHistory(token, signal) })
  const selected = history.data?.find(item => item.id === selectedId)
  const labels = catalogue.data?.labels ?? []
  const guidanceLabels = labels.filter(label => label.canCreateGuidance ?? (label.labelKind === 'SUSPECTED_DISEASE'))
  const className = (code: string) => labelName(code, labels.find(label => normalizeComboClassCode(label.code) === code)?.name)
  const guidanceLabel = (item: SourcedGuidance) => className(normalizeComboClassCode(item.suspectedClassCode))
  const now = Date.now()
  const groups = new Map<string, GuidanceVersion[]>()
  for (const guide of history.data ?? []) {
    const code = normalizeComboClassCode(guide.suspectedClassCode)
    const version = { guide, status: guidanceStatus(guide, now) }
    const versions = groups.get(code)
    if (versions) versions.push(version)
    else groups.set(code, [version])
  }
  for (const versions of groups.values()) {
    versions.sort((a, b) => a.guide.code === b.guide.code
      ? b.guide.versionNumber - a.guide.versionNumber
      : a.guide.code.localeCompare(b.guide.code))
  }

  const query = normalizeSearch(search)
  const rows = Array.from(groups).flatMap(([code, versions]): GuidanceRow[] => {
    const name = className(code)
    const searchText = normalizeSearch([code, name, ...versions.map(({ guide }) => guide.code)].join(' '))
    if (!searchText.includes(query)) return []
    const matching = versions.filter(({ status }) => statusFilter === 'ALL' || status === statusFilter ||
      (statusFilter === 'CURRENT' && statusPriority[status] <= statusPriority.SCHEDULED))
    const current = matching.sort((a, b) => statusPriority[a.status] - statusPriority[b.status])[0]
    return current ? [{ code, name, current, versions }] : []
  }).sort((a, b) => statusPriority[a.current.status] - statusPriority[b.current.status] || a.name.localeCompare(b.name, 'vi'))

  const historyVersions = groups.get(historyCode) ?? []
  const selectedStatus = selected ? guidanceStatus(selected, now) : null

  function newVersionButton(item: SourcedGuidance) {
    const code = normalizeComboClassCode(item.suspectedClassCode)
    const label = catalogue.isSuccess && (guidanceLabels.find(label => label.code === item.suspectedClassCode) ??
      guidanceLabels.find(label => label.code === code))
    return <Button disabled={!label} title={label ? undefined : 'Cần có tình trạng đang sử dụng được hỗ trợ hướng dẫn'}
      onClick={() => { if (label) setAction(createAction({ guide: item, label })) }}>Tạo bản mới</Button>
  }
  function createAction(source?: { guide: SourcedGuidance; label: PlantHealthLabel }): Action {
    const fields: Field[] = []
    if (!source) fields.push({ key: 'conditionId', label: 'Tình trạng cần hướng dẫn', kind: 'select',
      options: guidanceLabels.map(label => ({ value: label.id, label: labelName(label.code, label.name) })) })
    fields.push(
      { key: 'guidanceText', label: 'Cách phòng tránh và xử lý', kind: 'multiline', max: 4000, value: source?.guide.guidanceText },
      { key: 'sourceTitle', label: 'Tên tài liệu tham khảo', max: 300, value: source?.guide.sourceTitle },
      { key: 'sourceReference', label: 'Đường dẫn hoặc mã tài liệu', max: 1000, value: source?.guide.sourceReference },
    )
    if (!source) fields.push({ key: 'code', label: 'Mã hướng dẫn (để trống sẽ dùng mã bệnh)', max: 80, optional: true })
    fields.push(
      { key: 'from', label: 'Bắt đầu hiệu lực', kind: 'datetime-local', optional: true },
      { key: 'to', label: 'Kết thúc hiệu lực', kind: 'datetime-local', optional: true },
    )

    return {
      title: source ? `Tạo bản mới · ${guidanceLabel(source.guide)}` : 'Thêm hướng dẫn',
      description: source
        ? `Nội dung lấy từ ${source.guide.code} · Bản ${source.guide.versionNumber}. Kiểm tra nguồn và chọn thời gian hiệu lực cho bản mới.`
        : 'Hướng dẫn được kích hoạt khi lưu và áp dụng theo thời gian hiệu lực đã chọn.',
      submitLabel: 'Lưu và kích hoạt',
      fields,
      run: async values => {
        const label = source?.label ?? guidanceLabels.find(item => item.id === values.conditionId)
        if (!label) throw new Error('Chọn tình trạng đang sử dụng và được hỗ trợ hướng dẫn.')
        const defaultCode = validCode.test(label.code) && label.code.length <= 80 ? label.code : `HD_${label.id}`
        const code = source?.guide.code ?? (text(values, 'code') || defaultCode)
        if (!validCode.test(code)) throw new Error('Mã hướng dẫn phải bắt đầu bằng chữ, chỉ gồm chữ, số, gạch dưới hoặc gạch ngang.')
        const effectiveFrom = values.from ? new Date(values.from).toISOString() : null
        const effectiveTo = values.to ? new Date(values.to).toISOString() : null
        if (effectiveTo && Date.parse(effectiveTo) <= (effectiveFrom ? Date.parse(effectiveFrom) : Date.now())) throw new Error('Thời điểm hết hiệu lực phải sau thời điểm bắt đầu.')
        const result = await createAndActivateGuidance(token, { code, plantConditionId: label.id, sourceTitle: text(values, 'sourceTitle'), sourceReference: text(values, 'sourceReference'), guidanceText: text(values, 'guidanceText'), effectiveFrom, effectiveTo })
        const { guidance } = result
        client.setQueryData<SourcedGuidance[]>(guidanceHistoryKey, current => [guidance, ...(current ?? []).filter(item => item.id !== guidance.id)])
        setSelectedId(guidance.id)
        if ('activationError' in result) {
          setActivationFailure({ id: guidance.id, message: workflowError(result.activationError) })
          setAction(null)
          void client.invalidateQueries({ queryKey: guidanceHistoryKey })
          throw result.activationError
        }
      },
      success: 'Đã lưu và kích hoạt hướng dẫn',
    }
  }
  return <>
    <section className="resource-page-heading">
      <div><h1>Hướng dẫn chăm sóc và xử lý</h1><p>Thêm hướng dẫn và nguồn tham khảo cho các tình trạng cây được hỗ trợ.</p></div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} loading={catalogue.isFetching || history.isFetching} onClick={() => { void catalogue.refetch(); void history.refetch() }}>Tải lại</Button>
        <Button type="primary" disabled={!catalogue.isSuccess || !guidanceLabels.length} onClick={() => setAction(createAction())}>Thêm hướng dẫn</Button>
      </Space>
    </section>
    {catalogue.isError ? <Alert className="workflow-notice" showIcon type="error" title="Chưa tải được danh mục tình trạng cây" description={workflowError(catalogue.error)} /> : null}
    {catalogue.isSuccess && !guidanceLabels.length ? <Alert className="workflow-notice" showIcon type="info" title="Cần có tình trạng đang sử dụng được hỗ trợ hướng dẫn"
      action={<Link to="/system/plant-ai/conditions">Quản lý tình trạng cây</Link>} /> : null}
    <section className="resource-panel" aria-label="Danh sách hướng dẫn">
      {history.isError ? <CommonState type="error" description={workflowError(history.error)} retry={() => history.refetch()} /> : <>
        <Space wrap className="workflow-toolbar">
          <Input allowClear aria-label="Tìm hướng dẫn" placeholder="Tìm theo tên hoặc mã" value={search} onChange={event => setSearch(event.target.value)} />
          <Select<GuidanceFilter> aria-label="Lọc trạng thái hướng dẫn" value={statusFilter} onChange={setStatusFilter} options={statusFilters} style={{ minWidth: 250 }} />
        </Space>
        <Table<GuidanceRow> key={JSON.stringify([search, statusFilter])} rowKey="code" loading={history.isPending} dataSource={rows} pagination={{ pageSize: 10, hideOnSinglePage: true }}
          locale={{ emptyText: groups.size ? <>Không có hướng dẫn khớp bộ lọc. <Button type="link" onClick={() => { setSearch(''); setStatusFilter('ALL') }}>Xem tất cả</Button></>
            : 'Chưa có hướng dẫn. Chọn Thêm hướng dẫn để tạo bản đầu tiên.' }} scroll={{ x: 680 }} columns={[
          { title: 'Tình trạng', render: (_, row) => <>
            <strong>{row.name}</strong><div><Typography.Text type="secondary">{row.current.guide.code} · Bản {row.current.guide.versionNumber}</Typography.Text></div>
          </> },
          { title: 'Nguồn tham khảo', render: (_, row) => row.current.guide.sourceTitle },
          { title: 'Trạng thái', render: (_, { current, versions }) => {
            const drafts = versions.filter(version => version.status === 'DRAFT').length
            return <Space orientation="vertical" size={2}>
              <Tag color={statusColors[current.status]}>{statusLabels[current.status]}</Tag>
              {drafts > (current.status === 'DRAFT' ? 1 : 0) ? <Typography.Text type="secondary">{drafts} bản nháp</Typography.Text> : null}
            </Space>
          } },
          { title: 'Thao tác', render: (_, row) => <Space wrap>
            <Button onClick={() => { setHistoryCode(''); setSelectedId(row.current.guide.id) }}>{row.current.status === 'DRAFT' ? 'Xem bản nháp' : 'Xem hướng dẫn'}</Button>
            <Button onClick={() => { setSelectedId(''); setHistoryCode(row.code) }}>Lịch sử phiên bản ({row.versions.length})</Button>
          </Space> },
        ]} />
      </>}
    </section>
    <Collapse className="workflow-section" items={[{
      key: 'labels', label: 'Chi tiết nhãn và bộ dữ liệu', children: <>
        <Alert className="workflow-notice" showIcon type="info" title="Các nhãn hỗ trợ nhận định sơ bộ"
          description="Kiểm tra thực tế tại vườn để xác nhận tình trạng cây." />
        <p><Link className="workflow-detail-link" to="/system/plant-ai/conditions">Quản lý tình trạng cây →</Link></p>
        <Table<PlantHealthLabel> rowKey="id" loading={catalogue.isPending} dataSource={labels} pagination={false} scroll={{ x: 720 }} columns={[
          { title: 'Nhãn', render: (_, label) => <><strong>{labelName(label.code, label.name)}</strong><div><Typography.Text type="secondary">{label.code}</Typography.Text></div></> },
          { title: 'Phân loại', render: (_, label) => <Tag>{label.labelKind === 'SUSPECTED_DISEASE' ? 'Nghi ngờ bệnh' : 'Dễ nhầm'}</Tag> },
          { title: 'Phiên bản dữ liệu', render: (_, label) => <>{label.datasetVersion}<div className="form-hint">Quy tắc {label.annotationRuleVersion}</div></> },
          { title: 'Giới hạn nhãn', dataIndex: 'teamLabelLimitation' },
        ]} />
      </>,
    }]} />
    <Drawer open={Boolean(selectedId || historyCode)} title={selected ? guidanceLabel(selected) : `Lịch sử phiên bản · ${className(historyCode)}`} size={600}
      onClose={() => { setSelectedId(''); setHistoryCode('') }}>
      {selected && selectedStatus ? <>
        {historyCode ? <Button type="link" className="workflow-toolbar" onClick={() => setSelectedId('')}>← Về lịch sử phiên bản</Button> : null}
        <Space wrap><Tag color={statusColors[selectedStatus]}>{statusLabels[selectedStatus]}</Tag><span>{selected.code} · Bản {selected.versionNumber}</span></Space>
        {selected.status === 'DRAFT' && activationFailure?.id === selected.id ? <Alert className="workflow-notice" showIcon type="warning"
          title="Đã lưu bản nháp, chưa kích hoạt được hướng dẫn" description={activationFailure.message} /> : null}
        <h2>Cách phòng tránh và xử lý</h2>
        <p className="workflow-prewrap">{selected.guidanceText}</p>
        <dl className="detail-list">
          <div><dt>Tài liệu tham khảo</dt><dd>{selected.sourceTitle}</dd></div>
          <div><dt>Tham chiếu</dt><dd>{selected.sourceReference}</dd></div>
          <div><dt>Hiệu lực</dt><dd>{dateTime(selected.effectiveFrom)}{selected.effectiveTo ? ' – ' + dateTime(selected.effectiveTo) : ''}</dd></div>
        </dl>
        <Space wrap className="workflow-section">
          {selected.status !== 'RETIRED' ? <Button disabled={!Number.isSafeInteger(selected.version) || selected.version < 1} danger={selected.status === 'ACTIVE'} type={selected.status === 'DRAFT' ? 'primary' : 'default'} onClick={() => setAction({ title: selected.status === 'DRAFT' ? 'Kích hoạt hướng dẫn' : 'Ngừng sử dụng hướng dẫn', description: `${guidanceLabel(selected)} · Bản ${selected.versionNumber}. Xác nhận đã kiểm tra nguồn và thời hạn hiệu lực?`, fields: [], danger: selected.status === 'ACTIVE', run: () => changeGuidanceState(token, selected.id, selected.status === 'DRAFT' ? 'activate' : 'retire', selected.version) })}>{selected.status === 'DRAFT' ? 'Kích hoạt hướng dẫn' : 'Ngừng sử dụng'}</Button> : newVersionButton(selected)}
        </Space>
      </> : historyCode ? <Table<GuidanceVersion> rowKey={({ guide }) => guide.id} dataSource={historyVersions} size="small" scroll={{ x: 450 }}
        pagination={{ pageSize: 6, hideOnSinglePage: true }} columns={[
          { title: 'Phiên bản', render: (_, { guide }) => <><strong>Bản {guide.versionNumber}</strong><div>{guide.code}</div></> },
          { title: 'Trạng thái', render: (_, { status }) => <Tag color={statusColors[status]}>{statusLabels[status]}</Tag> },
          { title: 'Thao tác', render: (_, { guide }) => <Space wrap>
            <Button onClick={() => setSelectedId(guide.id)}>Xem</Button>
            {guide.status === 'RETIRED' ? newVersionButton(guide) : null}
          </Space> },
        ]} /> : null}
    </Drawer>
    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}
  </>
}
