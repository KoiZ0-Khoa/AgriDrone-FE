import { ReloadOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Collapse, Drawer, Space, Table, Tag, Typography } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { ActionModal } from '../../management/ActionModal'
import { text, type Action, type Field } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { changeGuidanceState, createAndActivateGuidance, getGuidanceHistory, getPlantHealth, type PlantHealthLabel, type SourcedGuidance } from './plantHealthApi'
import { comboFindingLabel } from './resultReviewWorkflow'
import { dateTime, workflowError } from './workflow'

const statusLabels = { DRAFT: 'Bản nháp', ACTIVE: 'Đã kích hoạt', RETIRED: 'Ngừng sử dụng' }
const statusColors = { DRAFT: 'warning', ACTIVE: 'success', RETIRED: 'default' }
const guidanceHistoryKey = ['plant-health-guidance-history'] as const
const validCode = /^[A-Za-z][A-Za-z0-9_-]*$/
function labelName(code: string, originalName = code) {
  if (code === 'MECHANICAL_SCAR') return 'Sẹo do va chạm'
  const translated = comboFindingLabel(code)
  return translated === code ? originalName : translated
}

export function PlantHealthPage() {
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const [action, setAction] = useState<Action | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [activationFailure, setActivationFailure] = useState<{ id: string; message: string }>()
  const catalogue = useQuery({ queryKey: ['plant-health-master-data'], queryFn: ({ signal }) => getPlantHealth(token, signal) })
  const history = useQuery({ queryKey: guidanceHistoryKey, queryFn: ({ signal }) => getGuidanceHistory(token, signal) })
  const selected = history.data?.find(item => item.id === selectedId)
  const labels = catalogue.data?.labels ?? []
  const guidanceLabels = labels.filter(label => label.canCreateGuidance ?? (label.labelKind === 'SUSPECTED_DISEASE'))
  const guidanceLabel = (item: SourcedGuidance) =>
    labelName(item.suspectedClassCode, labels.find(label => label.code === item.suspectedClassCode)?.name)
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
      {history.isError ? <CommonState type="error" description={workflowError(history.error)} retry={() => history.refetch()} /> : <Table<SourcedGuidance>
        rowKey="id" loading={history.isPending} dataSource={history.data ?? []} pagination={{ pageSize: 10, hideOnSinglePage: true }}
        locale={{ emptyText: 'Chưa có hướng dẫn. Chọn Thêm hướng dẫn để tạo bản đầu tiên.' }} scroll={{ x: 560 }} columns={[
        { title: 'Tình trạng', render: (_, item) => <><strong>{guidanceLabel(item)}</strong><div><Typography.Text type="secondary">{item.code} · Bản {item.versionNumber}</Typography.Text></div></> },
        { title: 'Nguồn tham khảo', dataIndex: 'sourceTitle' },
        { title: 'Trạng thái', render: (_, item) => <Tag color={statusColors[item.status]}>{statusLabels[item.status] ?? item.status}</Tag> },
        { title: 'Thao tác', render: (_, item) => {
          const label = catalogue.isSuccess && guidanceLabels.find(label => label.code === item.suspectedClassCode)
          return <Space wrap>
            <Button onClick={() => setSelectedId(item.id)}>{item.status === 'DRAFT' ? 'Xem bản nháp' : 'Xem hướng dẫn'}</Button>
            {item.status === 'RETIRED' ? <Button disabled={!label}
              title={label ? undefined : 'Cần có tình trạng đang sử dụng được hỗ trợ hướng dẫn'}
              onClick={() => { if (label) setAction(createAction({ guide: item, label })) }}>Tạo bản mới</Button> : null}
          </Space>
        } },
      ]} />}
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
    <Drawer open={Boolean(selectedId)} title={selected ? guidanceLabel(selected) : 'Hướng dẫn xử lý'} size={600} onClose={() => setSelectedId('')}>
      {selected ? <>
        <Space wrap><Tag color={statusColors[selected.status]}>{statusLabels[selected.status]}</Tag><span>{selected.code} · Bản {selected.versionNumber}</span></Space>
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
          {selected.status !== 'RETIRED' ? <Button disabled={!Number.isSafeInteger(selected.version) || selected.version < 1} danger={selected.status === 'ACTIVE'} type={selected.status === 'DRAFT' ? 'primary' : 'default'} onClick={() => setAction({ title: selected.status === 'DRAFT' ? 'Kích hoạt hướng dẫn' : 'Ngừng sử dụng hướng dẫn', description: `${guidanceLabel(selected)} · Bản ${selected.versionNumber}. Xác nhận đã kiểm tra nguồn và thời hạn hiệu lực?`, fields: [], danger: selected.status === 'ACTIVE', run: () => changeGuidanceState(token, selected.id, selected.status === 'DRAFT' ? 'activate' : 'retire', selected.version) })}>{selected.status === 'DRAFT' ? 'Kích hoạt hướng dẫn' : 'Ngừng sử dụng'}</Button> : null}
        </Space>
      </> : null}
    </Drawer>
    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}
  </>
}
