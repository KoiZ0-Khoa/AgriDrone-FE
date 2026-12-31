import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Space, Switch, Table, Tag } from 'antd'
import { useMemo, useState } from 'react'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { StatusNote } from '../../components/StatusNote'
import { useAuth } from '../auth/AuthContext'
import {
  getActiveManagerDeadlinePolicy,
  getManagerDeadlinePolicies,
  publishManagerDeadlinePolicy,
} from './managerDeadlineApi'
import type { ManagerFlightDeadlinePolicyItem, PublishManagerFlightDeadlinePolicyBody } from './managerDeadlineTypes'
import { validateDeadlinePolicyBody } from './managerDeadlineWorkflow'
import { dateTime, workflowError } from './workflow'

export function ManagerDeadlinePolicyPage() {
  const { message } = App.useApp()
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const [publishOpen, setPublishOpen] = useState(false)

  const activeQuery = useQuery({
    queryKey: ['manager-deadline-policy-active'],
    queryFn: ({ signal }) => getActiveManagerDeadlinePolicy(token, signal),
    retry: false,
  })
  const historyQuery = useQuery({
    queryKey: ['manager-deadline-policies'],
    queryFn: ({ signal }) => getManagerDeadlinePolicies(token, 0, 50, signal),
    retry: false,
  })

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['manager-deadline-policy-active'] }),
      client.invalidateQueries({ queryKey: ['manager-deadline-policies'] }),
    ])
  }

  const active = activeQuery.data

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Cấu hình vận hành V3</span>
        <h1>Chính sách hạn hoàn thành lịch bay</h1>
        <p>Cấu hình số ngày hạn bay mặc định và khung ghi đè theo từng đơn cho quản lý vận hành (theo phiên bản, không ảnh hưởng đơn đã giao trước đó).</p>
      </div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} loading={activeQuery.isFetching || historyQuery.isFetching} onClick={() => { void refresh() }}>Tải lại</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setPublishOpen(true)}>Ban hành phiên bản mới</Button>
      </Space>
    </section>

    {activeQuery.isError ? <CommonState type="error" description={workflowError(activeQuery.error)} retry={() => { void activeQuery.refetch() }} /> : null}

    {!activeQuery.isPending && !activeQuery.isError && !active ? (
      <Alert className="workflow-notice" type="warning" showIcon
        title="Chưa cấu hình chính sách hạn bay cho quản lý vận hành"
        description="Hệ thống áp dụng nguyên tắc an toàn mặc định: toàn bộ thao tác duyệt yêu cầu khảo sát và phân công quản lý vận hành sẽ bị tạm chặn cho tới khi quản trị viên ban hành ít nhất 1 phiên bản chính sách." />
    ) : null}

    {active ? (
      <section className="resource-panel">
        <div className="resource-panel-heading">
          <div>
            <strong>Chính sách đang hiệu lực · Phiên bản v{active.versionNumber}</strong>
            <span>Hiệu lực từ {dateTime(active.effectiveFrom)}</span>
          </div>
          <Tag color="green">Đang hiệu lực</Tag>
        </div>
        <StatusNote tone="success" title={`Mặc định ${active.defaultDeadlineDays} ngày lịch (chốt 23:59:59 theo múi giờ ${active.timeZoneId})`}
          description={active.allowPerOrderOverride
            ? `Cho phép quản trị viên ghi đè số ngày theo từng đơn trong khoảng ${active.minAllowedDeadlineDays}–${active.maxAllowedDeadlineDays} ngày.`
            : 'Không cho phép ghi đè số ngày theo từng đơn — mọi đơn mới đều dùng mức mặc định.'} />
        <dl className="detail-list">
          <div><dt>Số ngày mặc định</dt><dd><strong>{active.defaultDeadlineDays} ngày</strong></dd></div>
          <div><dt>Khoảng cho phép (tối thiểu – tối đa)</dt><dd>{active.minAllowedDeadlineDays} – {active.maxAllowedDeadlineDays} ngày</dd></div>
          <div><dt>Ghi đè theo từng đơn</dt><dd>{active.allowPerOrderOverride ? 'Cho phép' : 'Không cho phép'}</dd></div>
          <div><dt>Múi giờ tính hạn</dt><dd>{active.timeZoneId}</dd></div>
          <div><dt>Mã lý do ban hành</dt><dd>{active.reasonCode}</dd></div>
          <div><dt>Minh chứng / Tham chiếu</dt><dd>{active.evidenceReference || 'Không có'}</dd></div>
        </dl>
      </section>
    ) : null}

    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading">
        <div>
          <strong>Lịch sử phiên bản chính sách</strong>
          <span>Chỉ bổ sung phiên bản mới — thay đổi chính sách chỉ áp dụng cho đơn giao mới</span>
        </div>
      </div>
      {historyQuery.isError ? <CommonState type="error" description={workflowError(historyQuery.error)} retry={() => { void historyQuery.refetch() }} /> : (
        <Table<ManagerFlightDeadlinePolicyItem> rowKey="id" loading={historyQuery.isPending} dataSource={historyQuery.data ?? []} pagination={false} scroll={{ x: 900 }}
          locale={{ emptyText: 'Chưa có phiên bản chính sách nào được ban hành.' }}
          columns={[
            { title: 'Phiên bản', render: (_, item) => <><strong>v{item.versionNumber}</strong>{!item.effectiveTo ? <> <Tag color="green">Hiện hành</Tag></> : null}</> },
            { title: 'Mặc định', render: (_, item) => `${item.defaultDeadlineDays} ngày` },
            { title: 'Tối thiểu – tối đa', render: (_, item) => `${item.minAllowedDeadlineDays}–${item.maxAllowedDeadlineDays} ngày` },
            { title: 'Ghi đè đơn', render: (_, item) => item.allowPerOrderOverride ? 'Có' : 'Không' },
            { title: 'Múi giờ', dataIndex: 'timeZoneId' },
            { title: 'Mã lý do', dataIndex: 'reasonCode' },
            { title: 'Hiệu lực', render: (_, item) => <><div>Từ {dateTime(item.effectiveFrom)}</div>{item.effectiveTo ? <div className="form-hint">Đến {dateTime(item.effectiveTo)}</div> : null}</> },
          ]} />
      )}
    </section>

    {publishOpen ? <PublishPolicyModal
      token={token}
      current={active ?? null}
      onSuccess={async () => {
        void message.success('Đã ban hành phiên bản chính sách hạn bay mới.')
        setPublishOpen(false)
        await refresh()
      }}
      onClose={() => setPublishOpen(false)}
    /> : null}
  </>
}

const FALLBACK_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  'UTC',
]

function formatUtcOffset(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(new Date())
    const raw = parts.find(part => part.type === 'timeZoneName')?.value ?? ''
    if (!raw || raw === 'GMT' || raw === 'UTC') return 'UTC+00:00'
    const match = raw.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/)
    if (!match) return raw.replace('GMT', 'UTC')
    return `UTC${match[1]}${match[2].padStart(2, '0')}:${(match[3] ?? '00').padStart(2, '0')}`
  } catch {
    return ''
  }
}

function buildTimeZoneOptions(currentTimeZone?: string | null) {
  const supported = typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl
    ? (Intl as typeof Intl & { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('timeZone')
    : FALLBACK_TIMEZONES
  const ordered = new Set<string>(['Asia/Ho_Chi_Minh'])
  if (currentTimeZone?.trim()) ordered.add(currentTimeZone.trim())
  for (const tz of supported) ordered.add(tz)
  ordered.add('UTC')
  return Array.from(ordered).map(tz => {
    const offset = formatUtcOffset(tz)
    const suffix = tz === 'Asia/Ho_Chi_Minh'
      ? `${offset || 'UTC+07:00'} · Việt Nam`
      : offset
    return {
      value: tz,
      label: suffix ? `${tz} (${suffix})` : tz,
    }
  })
}

function PublishPolicyModal({
  token, current, onSuccess, onClose,
}: {
  token: string
  current: ManagerFlightDeadlinePolicyItem | null
  onSuccess: () => Promise<void>
  onClose: () => void
}) {
  const [form] = Form.useForm<PublishManagerFlightDeadlinePolicyBody>()
  const timeZoneOptions = useMemo(() => buildTimeZoneOptions(current?.timeZoneId), [current?.timeZoneId])
  const mutation = useMutation({
    mutationFn: async (values: PublishManagerFlightDeadlinePolicyBody) => {
      const body: PublishManagerFlightDeadlinePolicyBody = {
        defaultDeadlineDays: Number(values.defaultDeadlineDays),
        minAllowedDeadlineDays: Number(values.minAllowedDeadlineDays),
        maxAllowedDeadlineDays: Number(values.maxAllowedDeadlineDays),
        allowPerOrderOverride: Boolean(values.allowPerOrderOverride),
        timeZoneId: (values.timeZoneId ?? 'Asia/Ho_Chi_Minh').trim(),
        expectedLatestVersion: current ? current.versionNumber : 0,
        reasonCode: values.reasonCode.trim(),
        evidenceReference: values.evidenceReference?.trim() || null,
      }
      const err = validateDeadlinePolicyBody(body)
      if (err) throw new Error(err)
      return publishManagerDeadlinePolicy(token, body)
    },
    onSuccess,
  })

  return <Modal open width={600} title="Ban hành chính sách hạn bay" okText="Ban hành" cancelText="Hủy"
    confirmLoading={mutation.isPending} onOk={() => form.submit()}
    onCancel={() => { if (!mutation.isPending) onClose() }}
    closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
    <p>Phiên bản mới sẽ tự đóng phiên bản cũ ({current ? `v${current.versionNumber}` : 'chưa có'}) và áp dụng ngay cho các đơn duyệt/gán mới.</p>
    <Form form={form} layout="vertical" disabled={mutation.isPending}
      initialValues={{
        defaultDeadlineDays: current?.defaultDeadlineDays ?? 7,
        minAllowedDeadlineDays: current?.minAllowedDeadlineDays ?? 2,
        maxAllowedDeadlineDays: current?.maxAllowedDeadlineDays ?? 30,
        allowPerOrderOverride: current?.allowPerOrderOverride ?? true,
        timeZoneId: current?.timeZoneId ?? 'Asia/Ho_Chi_Minh',
        reasonCode: current ? 'POLICY_UPDATE' : 'INITIAL_DEADLINE_POLICY',
        evidenceReference: '',
      }}
      onFinish={values => mutation.mutate(values)}>
      <div className="form-two-columns">
        <Form.Item name="defaultDeadlineDays" label="Số ngày mặc định (1–90)" rules={[{ required: true }, { type: 'integer', min: 1, max: 90 }]}>
          <InputNumber min={1} max={90} precision={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="timeZoneId" label="Múi giờ tính hạn" rules={[{ required: true, whitespace: true, message: 'Vui lòng chọn múi giờ tính hạn.' }, { max: 100 }]}>
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Chọn múi giờ (vd: Asia/Ho_Chi_Minh)"
            options={timeZoneOptions}
          />
        </Form.Item>
      </div>
      <div className="form-two-columns">
        <Form.Item name="minAllowedDeadlineDays" label="Số ngày tối thiểu (1–90)" rules={[{ required: true }, { type: 'integer', min: 1, max: 90 }]}>
          <InputNumber min={1} max={90} precision={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="maxAllowedDeadlineDays" label="Số ngày tối đa (1–180)" rules={[{ required: true }, { type: 'integer', min: 1, max: 180 }]}>
          <InputNumber min={1} max={180} precision={0} style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <div className="policy-switch-row">
        <div className="policy-switch-copy">
          <label htmlFor="allowPerOrderOverride">Ghi đè số ngày theo từng đơn</label>
          <span>Cho phép quản trị viên điều chỉnh số ngày hạn bay khi duyệt hoặc phân công từng đơn.</span>
        </div>
        <Form.Item name="allowPerOrderOverride" valuePropName="checked" noStyle>
          <Switch id="allowPerOrderOverride" />
        </Form.Item>
      </div>
      <Form.Item name="reasonCode" label="Mã lý do ban hành" rules={[{ required: true, whitespace: true }, { max: 100 }]}>
        <Input maxLength={100} placeholder="Ví dụ: INITIAL_DEADLINE_POLICY" />
      </Form.Item>
      <Form.Item name="evidenceReference" label="Tham chiếu / Tài liệu đính kèm (không bắt buộc)" rules={[{ max: 500 }]}>
        <Input maxLength={500} placeholder="Ví dụ: Quyết định vận hành Q4/2026" />
      </Form.Item>
    </Form>
    {mutation.isError ? <Alert showIcon type="error" title={workflowError(mutation.error)}
      description={mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}
  </Modal>
}
