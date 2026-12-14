import { CalculatorOutlined } from '@ant-design/icons'
import { useMutation } from '@tanstack/react-query'
import { Alert, Button, Form, Input, InputNumber, Radio, Tag } from 'antd'
import { useState } from 'react'
import { ApiError } from '../../api/client'
import { FarmLocationPicker } from './FarmLocationPicker'
import { intakeCoordinate } from './intakeNumbers'
import { adminEstimatePricing, type AdminPricingEstimate, type AdminPricingEstimateRequest, type PricingSectionResponse } from './pricingApi'
import { distanceSourceLabel, explainEstimate, pricingError, simulationRequest, type SimulationFormValues } from './pricingWorkflow'

type Props = {
  token: string
  version: number | null
  travel: PricingSectionResponse<'travel'> | undefined
  servicePricing: PricingSectionResponse<'service-pricing'> | undefined
}

type Result = { request: AdminPricingEstimateRequest; estimate: AdminPricingEstimate; version: number | null }

const vnd = (value: number | null | undefined) => value == null ? '—' : `${value.toLocaleString('vi-VN')} đ`
const vndFormatter = (value: string | number | undefined) => value == null || value === '' ? '' : String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const vndParser = (value: string | undefined) => (value ?? '').replace(/\./g, '') as unknown as number

export function PricingSimulationTab({ token, version, travel, servicePricing }: Props) {
  const [form] = Form.useForm<SimulationFormValues>()
  const [result, setResult] = useState<Result | null>(null)
  const [stale, setStale] = useState(false)
  const [formError, setFormError] = useState('')
  const mutation = useMutation({
    mutationFn: (request: AdminPricingEstimateRequest) => adminEstimatePricing(token, request),
    onSuccess: (estimate, request) => { setResult({ request, estimate, version }); setStale(false) },
  })

  function calculate(values: SimulationFormValues) {
    setFormError('')
    try { mutation.mutate(simulationRequest(values)) } catch (error) { setFormError(error instanceof Error ? error.message : String(error)) }
  }

  // Mặc định đặt điểm đến tại trạm: khi chỉ cần thử theo km chỉnh tay, Admin không phải chọn tọa độ.
  const initialValues: SimulationFormValues = {
    packageKind: 'COMBO',
    latitude: travel ? String(travel.hubLatitude) : '',
    longitude: travel ? String(travel.hubLongitude) : '',
  }

  return <div className="pricing-simulation">
    <section className="resource-panel">
      <div className="resource-panel-heading">
        <div>
          <strong>Thông số mô phỏng</strong>
          <span>Không tạo yêu cầu, không lưu dữ liệu. Dùng bảng giá đang áp dụng{version != null ? ` (v${version})` : ''}.</span>
        </div>
      </div>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={initialValues} key={travel ? 'ready' : 'loading'}
        disabled={mutation.isPending} onValuesChange={() => { if (result) setStale(true) }} onFinish={calculate}>
        <Form.Item name="packageKind" label="Gói dịch vụ">
          <Radio.Group optionType="button" options={[{ value: 'MAP', label: 'MAP (bản đồ)' }, { value: 'COMBO', label: 'COMBO (bản đồ + sức khỏe cây)' }]} />
        </Form.Item>

        <fieldset className="pricing-fieldset">
          <legend>Vị trí vườn</legend>
          <FarmLocationPicker disabled={mutation.isPending} />
          <div className="form-two-columns">
            <Form.Item name="latitude" label="Vĩ độ" rules={coordinateRules('latitude')}><Input inputMode="decimal" /></Form.Item>
            <Form.Item name="longitude" label="Kinh độ" rules={coordinateRules('longitude')}><Input inputMode="decimal" /></Form.Item>
          </div>
        </fieldset>

        <Form.Item name="estimatedPoleCount" label="Số trụ ước tính (không bắt buộc)" extra="Để trống thì phí dịch vụ tạm tính bằng phí sàn.">
          <InputNumber<number> min={1} max={1_000_000} precision={0} suffix="trụ" style={{ width: '100%' }} />
        </Form.Item>

        <fieldset className="pricing-fieldset">
          <legend>Chỉnh tay (không bắt buộc)</legend>
          <div className="form-two-columns">
            <Form.Item name="overrideDistanceKm" label="Khoảng cách" extra="Bỏ qua Geoapify, dùng đúng số km này.">
              <InputNumber<number> min={0} max={5000} precision={2} decimalSeparator="," suffix="km" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="overrideLongDistanceSurcharge" label="Phụ phí công tác xa" extra="Chỉ áp dụng khi vượt ngưỡng công tác xa.">
              <InputNumber<number> min={0} max={50_000_000} precision={0} suffix="đ" formatter={vndFormatter} parser={vndParser} style={{ width: '100%' }} />
            </Form.Item>
          </div>
        </fieldset>

        {formError ? <Alert className="workflow-notice" type="error" showIcon title={formError} /> : null}
        {mutation.isError ? <Alert className="workflow-notice" type="error" showIcon title={pricingError(mutation.error)}
          description={mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}

        <div className="pricing-editor-actions">
          <Button type="primary" htmlType="submit" icon={<CalculatorOutlined />} loading={mutation.isPending}>{result ? 'Tính lại' : 'Tính báo giá'}</Button>
        </div>
      </Form>
    </section>

    <div className="pricing-simulation-result" aria-live="polite">
      {result
        ? <SimulationResult result={result} stale={stale || (version != null && result.version !== version)} versionChanged={version != null && result.version !== version}
            travel={travel} depositRate={servicePricing?.depositRateOnFloor ?? null} />
        : <section className="resource-panel pricing-result-empty">
            <strong>Kết quả báo giá</strong>
            <p>Nhập thông số rồi bấm “Tính báo giá”. Kết quả chia hai phần: số khách nhìn thấy và số nội bộ.</p>
          </section>}
    </div>
  </div>
}

function coordinateRules(axis: 'latitude' | 'longitude') {
  return [
    { required: true, whitespace: true, message: axis === 'latitude' ? 'Nhập vĩ độ.' : 'Nhập kinh độ.' },
    { validator: async (_: unknown, value: string | number | undefined) => { if (value !== undefined && value !== '') intakeCoordinate(value, axis) } },
  ]
}

function SimulationResult({ result, stale, versionChanged, travel, depositRate }: {
  result: Result; stale: boolean; versionChanged: boolean
  travel: PricingSectionResponse<'travel'> | undefined; depositRate: number | null
}) {
  const { estimate, request } = result
  const explained = explainEstimate(estimate, travel ?? null, depositRate, request.overrideLongDistanceSurcharge)
  const duration = estimate.estimatedDriveDurationMinutes

  return <>
    {stale ? <Alert className="pricing-stale" type="warning" showIcon
      title={versionChanged ? 'Bảng giá vừa đổi phiên bản sau lần tính này. Bấm “Tính lại” để cập nhật.' : 'Thông số đã thay đổi. Bấm “Tính lại” để cập nhật kết quả.'} /> : null}

    <section className={`resource-panel pricing-result${stale ? ' is-stale' : ''}`}>
      <div className="resource-panel-heading">
        <div>
          <strong>Khách nhìn thấy</strong>
          <span>Gói {estimate.packageKind} · bảng giá {result.version != null ? `v${result.version}` : 'hiện hành'}</span>
        </div>
      </div>

      <dl className="pricing-lines">
        <div><dt>Khoảng cách (một chiều)</dt><dd>
          <strong>{estimate.distanceKm.toLocaleString('vi-VN')} km</strong>
          <small><Tag color={estimate.distanceSource === 'FALLBACK_HAVERSINE' ? 'orange' : estimate.distanceSource === 'MANUAL_OVERRIDE' ? 'blue' : 'green'}>{distanceSourceLabel(estimate.distanceSource)}</Tag>
            {duration != null ? `khoảng ${duration.toLocaleString('vi-VN')} phút lái xe` : null}</small>
        </dd></div>
      </dl>

      {!estimate.isServiceable ? <Alert type="error" showIcon title="Ngoài phạm vi phục vụ" description={estimate.outOfRangeMessage ?? 'Khoảng cách vượt bán kính phục vụ tối đa.'} /> : <>
        <div className="pricing-headline">
          <span>Tiền cọc khách cần trả</span>
          <strong>{vnd(estimate.depositAmount)}</strong>
        </div>
        <dl className="pricing-lines">
          <div><dt>Phí dịch vụ ước tính</dt><dd><strong>{vnd(estimate.estimatedServiceFee)}</strong><small>{explained.serviceFeeNote}</small></dd></div>
          <div><dt>Phí di chuyển T(d)</dt><dd><strong>{vnd(estimate.travelFee)}</strong>{explained.travelFeeNote ? <small>{explained.travelFeeNote}</small> : null}</dd></div>
          <div className="is-total"><dt>Tổng tạm tính</dt><dd><strong>{vnd(estimate.estimatedTotalInvoice)}</strong></dd></div>
        </dl>
        <dl className="pricing-lines">
          <div><dt>Cọc: phần phí sàn</dt><dd><strong>{vnd(estimate.depositServicePart)}</strong>{explained.depositNote ? <small>{explained.depositNote}</small> : null}</dd></div>
          <div><dt>Cọc: phí di chuyển T(d)</dt><dd><strong>{vnd(estimate.travelFee)}</strong></dd></div>
          <div className="is-total"><dt>Tiền cọc</dt><dd><strong>{vnd(estimate.depositAmount)}</strong></dd></div>
          <div><dt>Còn lại sau cọc</dt><dd><strong>{vnd(estimate.estimatedRemainingBalance)}</strong></dd></div>
        </dl>
      </>}
      <p className="pricing-audit">{estimate.taxAndPaymentNote} Đây là số ước tính; hóa đơn cuối tính theo số trụ thực tế.</p>
    </section>

    {estimate.isServiceable ? <section className={`resource-panel pricing-result${stale ? ' is-stale' : ''}`}>
      <div className="resource-panel-heading">
        <div><strong>Nội bộ <Tag>Không hiển thị cho khách</Tag></strong><span>Chi trả cho Manager theo đơn này</span></div>
      </div>
      <dl className="pricing-lines">
        <div><dt>Tiền công Manager</dt><dd><strong>{vnd(estimate.estimatedManagerLabor)}</strong><small>Hoa hồng trên phí dịch vụ + công lái xe</small></dd></div>
        <div><dt>Tiền hoàn ứng</dt><dd><strong>{vnd(estimate.estimatedManagerReimbursement)}</strong><small>Xăng xe (hoặc hoàn xăng nội khu) + phụ phí công tác xa</small></dd></div>
      </dl>
    </section> : null}
  </>
}
