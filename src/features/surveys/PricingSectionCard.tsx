import { EditOutlined } from '@ant-design/icons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Space, Tag, Tooltip } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { FarmLocationPicker } from './FarmLocationPicker'
import { intakeCoordinate } from './intakeNumbers'
import {
  pricingConfigKey, savePricingSection,
  type PricingSection, type PricingSectionFields, type PricingSectionResponse,
} from './pricingApi'
import {
  expectedVersionOf, formatPricingValue, formToSection, isPricingConflict, pricingError, pricingFieldErrors, pricingFieldMeta,
  rawRetentionDays, sectionChanges, sectionToForm, travelRateNote, type PricingChange, type PricingField,
} from './pricingWorkflow'
import { dateTime } from './workflow'

type FieldSpec = { field: PricingField; suffix: string; min: number; max: number; precision: number; hint?: string }
type SectionSpec = { title: string; description: string; fields: FieldSpec[]; audience?: ReactNode }

const vnd = (field: PricingField, min: number, max: number, hint?: string): FieldSpec => ({ field, suffix: 'đ', min, max, precision: 0, hint })
const km = (field: PricingField, max: number, hint?: string): FieldSpec => ({ field, suffix: 'km', min: 0, max, precision: 2, hint })
const percent = (field: PricingField, min: number, hint?: string): FieldSpec => ({ field, suffix: '%', min, max: 100, precision: 2, hint })
const whole = (field: PricingField, min: number, max: number, suffix: string, hint?: string): FieldSpec => ({ field, suffix, min, max, precision: 0, hint })

export const pricingSectionSpecs: Record<PricingSection, SectionSpec> = {
  'service-pricing': {
    title: 'Giá dịch vụ & cọc',
    description: 'Đơn giá mỗi trụ, phí sàn từng gói và tỷ lệ cọc tính trên phí sàn.',
    fields: [
      vnd('pricePerPole', 1, 100_000_000, 'Gói COMBO tính gấp đôi (bản đồ + sức khỏe cây).'),
      vnd('minTripFeeMap', 1, 1_000_000_000),
      vnd('minTripFeeCombo', 1, 1_000_000_000),
      percent('depositRateOnFloor', 1, 'Cọc = phí di chuyển + tỷ lệ này × phí sàn.'),
    ],
  },
  travel: {
    title: 'Trạm & phí di chuyển',
    description: 'Một trạm xuất phát duy nhất. Khoảng cách đo một chiều từ trạm tới vườn.',
    fields: [
      km('freeRadiusKm', 1000, 'Trong bán kính này phí di chuyển = 0.'),
      vnd('travelRatePerKm', 0, 10_000_000, 'Tính theo km một chiều, đã gồm chiều đi và về.'),
      km('longDistanceThresholdKm', 5000, 'Vượt ngưỡng này cộng thêm phụ phí công tác xa.'),
      vnd('longDistanceSurcharge', 0, 50_000_000),
      km('maxServiceRadiusKm', 5000, 'Xa hơn bán kính này khách không gửi được yêu cầu.'),
    ],
  },
  'operational-windows': {
    title: 'Thời hạn vận hành',
    description: 'Hạn hủy, hạn khiếu nại và hạn xếp lịch bay lại.',
    fields: [
      whole('cancellationCutoffHours', 0, 168, 'giờ', 'Hủy trước mốc này: hoàn phí di chuyển, giữ phần cọc trên phí sàn.'),
      whole('healthClaimWindowDays', 1, 365, 'ngày'),
      whole('mapClaimWindowDays', 1, 365, 'ngày'),
      whole('reflightScheduleWindowDays', 1, 90, 'ngày'),
    ],
  },
  'operating-costs': {
    title: 'Chi phí nội bộ',
    description: 'Dùng để tính chi phí và tiền công Manager.',
    audience: <Tag>Không hiển thị cho khách</Tag>,
    fields: [
      percent('managerCommissionRate', 0),
      vnd('localCarFuelAllowance', 0, 50_000_000),
      vnd('monthlyFixedCost', 0, 1_000_000_000),
      vnd('reflightReservePerFlight', 0, 50_000_000),
    ],
  },
}

// Ngăn cách hàng nghìn bằng dấu chấm cho ô tiền VNĐ (chỉ số nguyên nên không lẫn với dấu thập phân).
const vndFormatter = (value: string | number | undefined) => value == null || value === '' ? '' : String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const vndParser = (value: string | undefined) => (value ?? '').replace(/\./g, '') as unknown as number

type Props<S extends PricingSection> = {
  token: string
  section: S
  data: PricingSectionResponse<S> | undefined
  loading: boolean
  error: unknown
  retry: () => void
  editing: boolean
  editLocked: boolean
  onEdit: () => void
  onDone: () => void
}

export function PricingSectionCard<S extends PricingSection>(props: Props<S>) {
  const { section, data, loading, error, retry, editing, editLocked, onEdit } = props
  const spec = pricingSectionSpecs[section]

  return <section className="resource-panel pricing-section-card" aria-labelledby={`pricing-${section}`}>
    <div className="resource-panel-heading">
      <div>
        <strong id={`pricing-${section}`}>{spec.title} {spec.audience}</strong>
        <span>{spec.description}</span>
      </div>
      {!editing && data ? (
        <Tooltip title={editLocked ? 'Lưu hoặc hủy nhóm đang chỉnh trước.' : undefined}>
          <Button icon={<EditOutlined />} disabled={editLocked} onClick={onEdit}>Chỉnh sửa</Button>
        </Tooltip>
      ) : null}
    </div>

    {error && !data ? <CommonState type="error" description={pricingError(error)} retry={retry} />
      : loading && !data ? <CommonState type="loading" />
      : data ? (editing ? <SectionEditor {...props} data={data} /> : <SectionView section={section} data={data} />)
      : null}
  </section>
}

function SectionView<S extends PricingSection>({ section, data }: { section: S; data: PricingSectionResponse<S> }) {
  const spec = pricingSectionSpecs[section]
  const values = data as unknown as Record<string, number>
  return <>
    <dl className="detail-list pricing-values">
      {section === 'travel' ? <div><dt>Tọa độ trạm</dt><dd>{values.hubLatitude.toFixed(6)}, {values.hubLongitude.toFixed(6)}</dd></div> : null}
      {spec.fields.map(({ field }) => <div key={field}>
        <dt>{pricingFieldMeta[field].label}</dt>
        <dd>{field === 'travelRatePerKm' ? travelRateNote(values[field]) : formatPricingValue(field, values[field])}</dd>
      </div>)}
      {section === 'operational-windows' ? <div>
        <dt>{pricingFieldMeta.rawImageRetentionDays.label}</dt>
        <dd>{formatPricingValue('rawImageRetentionDays', values.rawImageRetentionDays)} <span className="pricing-muted">(theo hạn khiếu nại dài nhất)</span></dd>
      </div> : null}
    </dl>
    <SectionAuditLine data={data} />
  </>
}

function SectionAuditLine({ data }: { data: { effectiveFrom: string | null; reasonCode: string | null; evidenceReference: string | null } }) {
  if (!data.effectiveFrom) return <p className="pricing-audit">Nhóm này chưa được chỉnh sửa lần nào.</p>
  return <p className="pricing-audit">
    Sửa lần cuối {dateTime(data.effectiveFrom)}
    {data.reasonCode ? <> · Lý do: <strong>{data.reasonCode}</strong></> : null}
    {data.evidenceReference ? <> · Chứng từ: {data.evidenceReference}</> : null}
  </p>
}

function SectionEditor<S extends PricingSection>({ token, section, data, onDone }: Props<S> & { data: PricingSectionResponse<S> }) {
  const { message, modal } = App.useApp()
  const spec = pricingSectionSpecs[section]
  const [form] = Form.useForm<Record<string, number | string>>()
  // Bản dữ liệu lúc bắt đầu sửa, dùng để cho biết người khác vừa đổi gì khi gặp 409.
  const [baseline] = useState(data)
  const [initialValues] = useState(() => sectionToForm(section, data))
  const [pending, setPending] = useState<{ next: PricingSectionFields[S]; changes: PricingChange[]; expectedVersion: number } | null>(null)
  const [formError, setFormError] = useState('')
  const [conflict, setConflict] = useState('')
  const dirty = useRef(false)

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const healthDays = Form.useWatch('healthClaimWindowDays', form)
  const mapDays = Form.useWatch('mapClaimWindowDays', form)
  const travelRate = Form.useWatch('travelRatePerKm', form)

  const serverChanged = baseline.versionNumber !== data.versionNumber
  const changedByOthers = serverChanged ? sectionChanges(section, baseline, data) : []

  async function review() {
    setFormError('')
    try {
      const values = await form.validateFields()
      const next = formToSection(section, values)
      const changes = sectionChanges(section, data, next)
      if (!changes.length) { void message.info('Chưa có thay đổi nào so với giá trị đang áp dụng.'); return }
      // Chốt version tại lúc xem lại: dữ liệu có thể được tải lại trong lúc modal đang mở.
      setPending({ next, changes, expectedVersion: expectedVersionOf(data) })
    } catch (error) {
      if (error instanceof Error) setFormError(error.message)
      // Lỗi từng ô (antd validateFields) đã hiện ngay dưới ô.
    }
  }

  function cancel() {
    if (!dirty.current) { onDone(); return }
    modal.confirm({
      title: 'Bỏ các thay đổi chưa lưu?',
      content: `Giá trị đã nhập trong nhóm "${spec.title}" sẽ bị xóa.`,
      okText: 'Bỏ thay đổi', okButtonProps: { danger: true }, cancelText: 'Tiếp tục sửa',
      onOk: onDone,
    })
  }

  return <Form form={form} layout="vertical" initialValues={initialValues} requiredMark={false}
    onValuesChange={() => { dirty.current = true }} onFinish={() => { void review() }}>
    {serverChanged ? <Alert className="workflow-notice" type="warning" showIcon
      title={conflict || `Cấu hình vừa được cập nhật lên phiên bản v${data.versionNumber}.`}
      description={changedByOthers.length
        ? <>Giá trị mới trên máy chủ của nhóm này: {changedByOthers.map(change => `${change.label}: ${change.before} → ${change.after}`).join('; ')}. Giá trị bạn đang nhập được giữ nguyên, hãy kiểm tra trước khi lưu lại.</>
        : 'Thay đổi nằm ở nhóm khác, giá trị nhóm này không đổi. Bạn có thể lưu lại.'} /> : null}

    {section === 'travel' ? <>
      <FarmLocationPicker disabled={false} />
      <div className="form-two-columns">
        <Form.Item name="latitude" label="Vĩ độ trạm" rules={coordinateRules('latitude')}><Input inputMode="decimal" /></Form.Item>
        <Form.Item name="longitude" label="Kinh độ trạm" rules={coordinateRules('longitude')}><Input inputMode="decimal" /></Form.Item>
      </div>
    </> : null}

    <div className="pricing-field-grid">
      {spec.fields.map(({ field, suffix, min, max, precision, hint }) => {
        const isVnd = pricingFieldMeta[field].kind === 'vnd'
        const extra = field === 'travelRatePerKm' && typeof travelRate === 'number' ? travelRateNote(travelRate) : hint
        return <Form.Item key={field} name={field} label={pricingFieldMeta[field].label} extra={extra}
          rules={[{ required: true, message: `Nhập ${pricingFieldMeta[field].label.toLowerCase()}.` }]}>
          <InputNumber<number> min={min} max={max} precision={precision} suffix={suffix} style={{ width: '100%' }}
            {...(isVnd ? { formatter: vndFormatter, parser: vndParser } : { decimalSeparator: ',' })} />
        </Form.Item>
      })}
      {section === 'operational-windows' ? <Form.Item label={pricingFieldMeta.rawImageRetentionDays.label} extra="Tự tính theo hạn khiếu nại dài nhất. Chỉ xóa ảnh/video RAW, giữ ảnh đã ghép và lịch sử bệnh.">
        <InputNumber value={Number.isInteger(healthDays) && Number.isInteger(mapDays) ? rawRetentionDays({ healthClaimWindowDays: Number(healthDays), mapClaimWindowDays: Number(mapDays) }) : undefined}
          suffix="ngày" disabled style={{ width: '100%' }} />
      </Form.Item> : null}
    </div>

    {formError ? <Alert className="workflow-notice" type="error" showIcon title={formError} /> : null}

    <div className="pricing-editor-actions">
      <Space>
        <Button onClick={cancel}>Hủy</Button>
        <Button type="primary" htmlType="submit">Lưu</Button>
      </Space>
    </div>

    {pending ? <ConfirmSaveModal token={token} section={section} expectedVersion={pending.expectedVersion} next={pending.next} changes={pending.changes}
      onClose={() => setPending(null)}
      onSaved={version => {
        dirty.current = false
        void message.success(`Đã lưu "${spec.title}" · phiên bản v${version}.`)
        onDone()
      }}
      onConflict={text => {
        setPending(null)
        setConflict(text)
      }}
      onFieldErrors={errors => {
        setPending(null)
        form.setFields(errors)
      }} /> : null}
  </Form>
}

function coordinateRules(axis: 'latitude' | 'longitude') {
  return [
    { required: true, whitespace: true, message: axis === 'latitude' ? 'Nhập vĩ độ trạm.' : 'Nhập kinh độ trạm.' },
    { validator: async (_: unknown, value: string | number | undefined) => { if (value !== undefined && value !== '') intakeCoordinate(value, axis) } },
  ]
}

function ConfirmSaveModal<S extends PricingSection>({ token, section, expectedVersion, next, changes, onClose, onSaved, onConflict, onFieldErrors }: {
  token: string
  section: S
  expectedVersion: number
  next: PricingSectionFields[S]
  changes: PricingChange[]
  onClose: () => void
  onSaved: (version: number) => void
  onConflict: (message: string) => void
  onFieldErrors: (errors: { name: string; errors: string[] }[]) => void
}) {
  const client = useQueryClient()
  const spec = pricingSectionSpecs[section]
  const [form] = Form.useForm<{ reasonCode: string; evidenceReference?: string }>()
  const mutation = useMutation({
    mutationFn: (audit: { reasonCode: string; evidenceReference?: string }) => savePricingSection(token, section, {
      ...next, reasonCode: audit.reasonCode, evidenceReference: audit.evidenceReference, expectedLatestVersion: expectedVersion,
    }),
    onSuccess: async saved => {
      // versionNumber dùng chung cho cả 4 nhóm: tải lại toàn bộ.
      await client.invalidateQueries({ queryKey: pricingConfigKey })
      onSaved(saved.versionNumber)
    },
    onError: async error => {
      if (isPricingConflict(error)) {
        await client.invalidateQueries({ queryKey: pricingConfigKey })
        onConflict(pricingError(error))
        return
      }
      const fieldErrors = pricingFieldErrors(section, error)
      if (fieldErrors.length) onFieldErrors(fieldErrors)
    },
  })
  const showError = mutation.isError && !isPricingConflict(mutation.error) && !pricingFieldErrors(section, mutation.error).length

  return <Modal open width={620} title={`Lưu thay đổi · ${spec.title}`} okText="Lưu" cancelText="Quay lại"
    confirmLoading={mutation.isPending} onOk={() => form.submit()}
    onCancel={() => { if (!mutation.isPending) onClose() }}
    closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
    <table className="pricing-change-table">
      <thead><tr><th>Mục</th><th>Đang áp dụng</th><th>Giá trị mới</th></tr></thead>
      <tbody>{changes.map(change => <tr key={change.field}><td>{change.label}</td><td>{change.before}</td><td><strong>{change.after}</strong></td></tr>)}</tbody>
    </table>
    <p className="form-hint">
      Lưu sẽ tạo phiên bản v{expectedVersion + 1} cho toàn bộ bảng giá.
      {section === 'operating-costs' ? ' Các khoản này chỉ dùng nội bộ.' : ' Chỉ áp dụng cho yêu cầu khảo sát gửi sau khi lưu; yêu cầu đã gửi giữ nguyên báo giá đã chốt.'}
    </p>
    <Form form={form} layout="vertical" disabled={mutation.isPending} className="pricing-audit-form"
      onFinish={values => mutation.mutate({ reasonCode: values.reasonCode.trim(), evidenceReference: values.evidenceReference?.trim() || undefined })}>
      <Form.Item name="reasonCode" label="Lý do thay đổi" rules={[{ required: true, whitespace: true, message: 'Nhập lý do thay đổi.' }, { max: 100 }]}>
        <Input maxLength={100} showCount placeholder="Ví dụ: Điều chỉnh giá xăng tháng 12" autoFocus />
      </Form.Item>
      <Form.Item name="evidenceReference" label="Chứng từ / tham chiếu (không bắt buộc)" rules={[{ max: 500 }]}>
        <Input maxLength={500} placeholder="Ví dụ: Quyết định số 12/2026/QĐ-AGD" />
      </Form.Item>
    </Form>
    {showError ? <Alert showIcon type="error" title={pricingError(mutation.error)}
      description={mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}
  </Modal>
}
