import { CopyReference, readableCode } from '../../components/RecordReference'
import { ArrowLeftOutlined, ArrowRightOutlined } from '@ant-design/icons'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Form, Input, InputNumber, Pagination, Radio, Select, Tag } from 'antd'
import { useCallback, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BrandMark } from '../../components/BrandMark'
import { CommonState } from '../../components/CommonState'
import { IsoDateInput } from '../../components/IsoDateInput'
import { useAuth } from '../auth/AuthContext'
import { getFarms } from '../farms/farmsApi'
import { ApiError } from '../../api/client'
import * as api from './api'
import type { PublicIntake, SurveyIntakeReceipt } from './types'
import { isValidVietnamesePhone, operationFor, preferredWindowForDate, priceLabel, validateIntake, validatePublicTenant, validateRequestWindow, VN_PHONE_ERROR, VN_PHONE_MAX_RAW_LENGTH, workflowError } from './workflow'
import { intakeArea, intakeCoordinate } from './intakeNumbers'
import { FarmLocationPicker } from './FarmLocationPicker'
import { StatusNote } from '../../components/StatusNote'
import { PricingEstimateBox } from './PricingEstimateBox'
import { vnd } from './PricingQuoteLines'
import { SurveyReceiptQuote } from './SurveyReceiptQuote'
import { coordinateOrNull, farmCenter, isOutOfServiceRange, pricingError } from './pricingWorkflow'

type IntakeValues = Omit<PublicIntake, 'approximateAreaHa' | 'longitude' | 'latitude' | 'preferredStartAt' | 'preferredEndAt'> & { farmId?: string; approximateAreaHa: string | number; longitude: string | number; latitude: string | number; preferredDate?: string }
export function SurveyIntakePage({ owner = false }: { owner?: boolean }) {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<'new' | 'existing'>(params.get('farmId') ? 'existing' : 'new')
  const [farmPage, setFarmPage] = useState(1)
  const [form] = Form.useForm<IntakeValues>()
  const operation = useRef<ReturnType<typeof operationFor> | null>(null)
  const catalogue = useQuery({ queryKey: ['survey-intake-catalogue'], queryFn: ({ signal }) => api.getSurveyIntakeCatalogue(signal) })
  const farms = useQuery({ queryKey: ['farms', session?.tenant?.id, farmPage], queryFn: () => getFarms(session!.accessToken, farmPage), enabled: owner && session?.role === 'OWNER' && mode === 'existing' })
  const serviceId = Form.useWatch('surveyServiceId', form)
  const selectedService = catalogue.data?.services.find(service => service.surveyServiceId === serviceId)
  const watchedLatitude = Form.useWatch('latitude', form)
  const watchedLongitude = Form.useWatch('longitude', form)
  const watchedFarmId = Form.useWatch('farmId', form)
  const watchedPoles = Form.useWatch('estimatedPoleCount', form)
  // Ngoài phạm vi phục vụ: BE chặn gửi (422 SurveyRequest.OutOfServiceRange), nên khóa nút ngay theo dự toán.
  const [estimateBlocked, setEstimateBlocked] = useState(false)
  const onBlockedChange = useCallback((blocked: boolean) => setEstimateBlocked(blocked), [])
  // Giới hạn theo SubmitNewCustomerSurveyRequestV3ApiRequest / SubmitTenantOwnerSurveyRequestV3ApiRequest.
  const maxFarmAddress = 500
  const maxPoleCount = 1_000_000
  const maxNotes = 2000
  const mutation = useMutation({ mutationFn: async (values: IntakeValues): Promise<SurveyIntakeReceipt> => {
    if (!catalogue.data?.services.some(service => service.surveyServiceId === values.surveyServiceId)) throw new Error('Hãy chọn lại dịch vụ khảo sát đang được cung cấp.')
    const [preferredStartAt, preferredEndAt] = preferredWindowForDate(values.preferredDate ?? '')
    const common = { surveyServiceId: values.surveyServiceId, estimatedPoleCount: values.estimatedPoleCount ?? null, preferredStartAt, preferredEndAt, notes: values.notes?.trim() || null }
    validateRequestWindow(common)
    if (owner && mode === 'existing') {
      if (!values.farmId) throw new Error('Hãy chọn nông trại.')
      const existing = { farmId: values.farmId, ...common }
      operation.current = operationFor(operation.current, existing)
      return api.submitOwnerRequestV3(session!.accessToken, existing, operation.current.key)
    }
    const newFarm = { ...common, farmName: values.farmName.trim(), farmAddress: values.farmAddress.trim(), approximateAreaHa: intakeArea(values.approximateAreaHa), longitude: intakeCoordinate(values.longitude, 'longitude'), latitude: intakeCoordinate(values.latitude, 'latitude') }
    validateIntake(newFarm)
    const body = owner ? newFarm : { ...newFarm, tenantName: values.tenantName.trim(), applicantName: values.applicantName.trim(), applicantEmail: values.applicantEmail.trim(), applicantPhone: values.applicantPhone.trim() }
    if (!owner) validatePublicTenant(body as PublicIntake)
    operation.current = operationFor(operation.current, body)
    return owner
      ? api.submitOwnerRequestV3(session!.accessToken, { ...newFarm, farmId: null }, operation.current.key)
      : api.submitPublicRequestV3(body as PublicIntake, operation.current.key)
  } })
  const conflictCode = mutation.error instanceof ApiError ? mutation.error.code : undefined
  const outOfRange = isOutOfServiceRange(mutation.error)
  if (owner && session?.role !== 'OWNER') return <CommonState type="forbidden" description="Chủ đơn vị gửi yêu cầu khảo sát cho nông trại." />
  const newFarm = !owner || mode === 'new'
  const selectedFarm = farms.data?.items.find(farm => farm.id === watchedFarmId)
  const estimateLocation = newFarm
    ? { latitude: coordinateOrNull(watchedLatitude, 'latitude'), longitude: coordinateOrNull(watchedLongitude, 'longitude') }
    : farmCenter(selectedFarm?.centerPoint) ?? { latitude: null, longitude: null }
  const estimateHint = !newFarm && selectedFarm && !farmCenter(selectedFarm.centerPoint)
    ? 'Nông trại này chưa có tọa độ nên chưa xem trước được dự toán. Tiền cọc sẽ được tính khi gửi yêu cầu.' : undefined
  const content = <>
    <section className="resource-page-heading is-form-page"><div><span className="page-kicker">Dịch vụ AgriDrone</span><h1>Đăng ký khảo sát</h1><p>{owner ? 'Yêu cầu khảo sát cho nông trại mới hoặc nông trại đang quản lý.' : 'Gửi thông tin nông trại. Chúng tôi sẽ xét duyệt và gửi lời mời tham gia qua email khi yêu cầu được chấp nhận.'}</p></div></section>
    {mutation.isSuccess ? <section className="resource-panel" aria-live="polite">
      <StatusNote tone="success" title="Đã tiếp nhận yêu cầu khảo sát" description="Yêu cầu đang chờ xét duyệt. Đây chưa phải xác nhận lịch bay hay thanh toán." />
      {mutation.data.indicativeQuote ? <SurveyReceiptQuote quote={mutation.data.indicativeQuote} /> : null}
      <div className="workflow-toolbar survey-receipt-actions">
        <CopyReference value={mutation.data.requestNumber} label="Sao chép mã yêu cầu" />
        <CopyReference value={mutation.data.trackingToken} label="Sao chép mã theo dõi" />
        <Button onClick={() => { mutation.reset(); operation.current = null; form.resetFields() }}>Gửi yêu cầu khác</Button>
        <Link className="workflow-detail-link" to={owner ? '/farms' : '/login'}>{owner ? 'Về nông trại' : 'Đến trang đăng nhập'} <ArrowRightOutlined /></Link>
      </div>
    </section> : catalogue.isPending ? <section className="resource-panel"><CommonState type="loading" title="Đang tải dịch vụ" /></section>
      : catalogue.isError ? <section className="resource-panel"><CommonState type="error" description={workflowError(catalogue.error)} retry={() => catalogue.refetch()} /></section>
      : catalogue.data.services.length === 0 ? <section className="resource-panel"><CommonState type="empty" title="Chưa có dịch vụ nhận yêu cầu" description="Vui lòng quay lại khi dịch vụ được mở đăng ký." /></section>
      : <div className="survey-intake-layout">
        <section className="resource-panel survey-intake-main">
          {owner ? <Radio.Group className="workflow-mode" value={mode} disabled={mutation.isPending} onChange={event => { setMode(event.target.value); mutation.reset() }} options={[{ value: 'new', label: 'Nông trại mới' }, { value: 'existing', label: 'Nông trại hiện có' }]} /> : null}
        <Form form={form} layout="vertical" initialValues={{ farmId: params.get('farmId') ?? undefined }} disabled={mutation.isPending} onFinish={values => { if (!mutation.isPending && !estimateBlocked) mutation.mutate(values) }}
          onValuesChange={changed => { if (outOfRange && ('latitude' in changed || 'longitude' in changed || 'farmId' in changed)) mutation.reset() }}>
          {!owner ? <><h2 className="workflow-form-heading">Đơn vị đăng ký</h2><Form.Item name="tenantName" label="Tên đơn vị / Doanh nghiệp" extra="Mã đơn vị (TEN-...) sẽ được hệ thống tự động sinh sau khi yêu cầu được phê duyệt." rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập tên đơn vị.' }, { max: 150, message: 'Tên đơn vị tối đa 150 ký tự.' }]}><Input maxLength={150} autoComplete="organization" placeholder="Ví dụ: HTX Thanh Long Hàm Thuận Nam" /></Form.Item></> : null}
          <Form.Item name="surveyServiceId" label="Dịch vụ khảo sát" rules={[{ required: true, message: 'Chọn dịch vụ khảo sát' }]}><Select placeholder="Chọn dịch vụ" options={catalogue.data.services.map(service => ({ value: service.surveyServiceId, label: `${service.name}${service.isExperimental ? ' · Thử nghiệm' : ''}` }))} /></Form.Item>
          {selectedService ? <div className="workflow-service-summary">
            <strong>{priceLabel(selectedService.pricePerPole, selectedService.currency)}</strong>{selectedService.isExperimental ? <Tag>Thử nghiệm</Tag> : null}
            {selectedService.mappingPricePerPole != null && selectedService.plantHealthPricePerPole != null
              ? <p>Gồm bản đồ {priceLabel(selectedService.mappingPricePerPole, selectedService.currency)} + sàng lọc bệnh {priceLabel(selectedService.plantHealthPricePerPole, selectedService.currency)}</p> : null}
            <p>{selectedService.description}</p>
            {selectedService.minimumTripFee != null ? <p>Phí sàn mỗi lượt khảo sát {vnd(selectedService.minimumTripFee)}</p> : null}
            {selectedService.preliminaryLimitations?.length ? <ul>{selectedService.preliminaryLimitations.map(limitation => <li key={limitation}>{limitation}</li>)}</ul> : null}
            <small>Phí dịch vụ = max(phí sàn, số trụ × đơn giá). Tổng giá được xác nhận sau khi xác minh số trụ chính thức.</small>
          </div> : null}
          {!owner ? <><h2 className="workflow-form-heading">Thông tin liên hệ</h2><div className="form-two-columns"><Form.Item name="applicantName" label="Họ và tên" rules={[{ required: true, whitespace: true }, { max: 150 }]}><Input autoComplete="name" maxLength={150} /></Form.Item><Form.Item name="applicantPhone" label="Số điện thoại" extra="Số Việt Nam 10–11 chữ số (0..., +84... hoặc 84..., tối đa 15 ký tự)." rules={[{ required: true, message: 'Vui lòng nhập số điện thoại.' }, { min: 10, max: VN_PHONE_MAX_RAW_LENGTH, message: 'Nhập từ 10 đến 15 ký tự.' }, { validator: (_, value: string) => !value || isValidVietnamesePhone(value) ? Promise.resolve() : Promise.reject(new Error(VN_PHONE_ERROR)) }]}><Input type="tel" autoComplete="tel" maxLength={VN_PHONE_MAX_RAW_LENGTH} placeholder="0901 234 567 hoặc +84901234567" /></Form.Item></div><Form.Item name="applicantEmail" label="Email nhận thông báo" rules={[{ required: true }, { type: 'email' }, { max: 320 }]}><Input type="email" autoComplete="email" /></Form.Item></> : null}
          <h2 className="workflow-form-heading">Thông tin nông trại</h2>
          {newFarm ? <>
            <Form.Item name="farmName" label="Tên nông trại" rules={[{ required: true, whitespace: true }, { max: 200 }]}><Input maxLength={200} /></Form.Item>
            <Form.Item name="farmAddress" label="Địa chỉ nông trại" rules={[{ required: true, whitespace: true }, { max: maxFarmAddress }]}><Input.TextArea rows={2} maxLength={maxFarmAddress} /></Form.Item>
            <div className="form-two-columns">
              <Form.Item name="approximateAreaHa" label="Diện tích ước tính (ha)" extra="Tối đa 4 chữ số thập phân, ví dụ 2,5123."
                rules={[{ required: true, whitespace: true, message: 'Nhập diện tích nông trại.' }, { validator: async (_, value: string | number | undefined) => {
                  if (value === undefined || value === '') return
                  const area = intakeArea(value)
                  if (area < 0.01 || area > 10_000) throw new Error('Nhập diện tích từ 0,01 đến 10.000 ha.')
                } }]}>
                <Input inputMode="decimal" placeholder="Ví dụ: 2,5123" />
              </Form.Item>
              <Form.Item name="estimatedPoleCount" label="Số trụ ước tính (không bắt buộc)" rules={[{ type: 'integer', min: 1, max: maxPoleCount }]}>
                <InputNumber min={1} max={maxPoleCount} precision={0} />
              </Form.Item>
            </div>
            <FarmLocationPicker disabled={mutation.isPending} />
            <div className="form-two-columns"><Form.Item name="longitude" label="Kinh độ" rules={[{ required: true, whitespace: true, message: 'Nhập kinh độ.' }, { validator: async (_, value: string | number | undefined) => { if (value !== undefined && value !== '') intakeCoordinate(value, 'longitude') } }]}><Input inputMode="decimal" placeholder="Ví dụ: 108,1234567" /></Form.Item><Form.Item name="latitude" label="Vĩ độ" rules={[{ required: true, whitespace: true, message: 'Nhập vĩ độ.' }, { validator: async (_, value: string | number | undefined) => { if (value !== undefined && value !== '') intakeCoordinate(value, 'latitude') } }]}><Input inputMode="decimal" placeholder="Ví dụ: 11,0123456" /></Form.Item></div><p className="form-hint">Kinh độ từ -180 đến 180; vĩ độ từ -90 đến 90. Dùng dấu chấm hoặc dấu phẩy cho phần thập phân.</p>
          </> : <>
            <Form.Item name="farmId" label="Nông trại" rules={[{ required: true, message: 'Chọn nông trại' }]}><Select showSearch optionFilterProp="label" loading={farms.isPending} options={farms.data?.items.map(farm => ({ value: farm.id, label: readableCode(farm.code) ? `${farm.name} · ${readableCode(farm.code)}` : farm.name }))} /></Form.Item>
            <Pagination size="small" current={farmPage} total={farms.data?.totalCount ?? 0} pageSize={20} showSizeChanger={false} disabled={mutation.isPending} onChange={page => { form.setFieldValue('farmId', undefined); setFarmPage(page) }} />
            {farms.isError ? <Alert showIcon type="error" title={workflowError(farms.error)} action={<Button onClick={() => { void farms.refetch() }}>Thử lại</Button>} /> : null}
            <Form.Item name="estimatedPoleCount" label="Số trụ ước tính (không bắt buộc)" rules={[{ type: 'integer', min: 1, max: maxPoleCount }]}>
              <InputNumber min={1} max={maxPoleCount} precision={0} />
            </Form.Item>
          </>}
          <h2 className="workflow-form-heading">Thời gian mong muốn</h2>
          <p className="form-hint">Có thể để trống. Lịch khảo sát chính thức sẽ được xác nhận sau.</p>
          <Form.Item name="preferredDate" label="Ngày mong muốn (không bắt buộc)"><IsoDateInput /></Form.Item>
          <Form.Item name="notes" label="Ghi chú" rules={[{ max: maxNotes }]}><Input.TextArea rows={3} maxLength={maxNotes} showCount /></Form.Item>
          {mutation.isError ? <Alert className="workflow-notice" showIcon type="error" title={outOfRange ? 'Vị trí nằm ngoài phạm vi phục vụ' : pricingError(mutation.error)}
            description={outOfRange ? `${pricingError(mutation.error)} Hãy kiểm tra lại vị trí nông trại hoặc liên hệ AgriDrone để được báo giá riêng.` : undefined}
            action={conflictCode === 'SurveyRequest.EmailAlreadyBelongsToActiveTenantOwner'
              ? <Link className="workflow-detail-link" to="/login">Đăng nhập ngay →</Link>
              : conflictCode === 'SurveyRequest.OpenNewCustomerRequestAlreadyExists'
                ? <Link className="workflow-detail-link" to="/invitation">Kiểm tra lời mời / Đăng nhập →</Link>
                : undefined} /> : null}
          <Button type="primary" htmlType="submit" loading={mutation.isPending} disabled={(owner && mode === 'existing' && !farms.isSuccess) || estimateBlocked}>Gửi yêu cầu khảo sát</Button>
          {estimateBlocked ? <p className="form-hint">Chưa gửi được vì vị trí nằm ngoài phạm vi phục vụ.</p> : null}
        </Form>
        </section>
        <aside className="survey-intake-summary" aria-label="Dự toán tiền cọc">
          <PricingEstimateBox packageKind={selectedService?.code ?? null} latitude={estimateLocation.latitude} longitude={estimateLocation.longitude}
            estimatedPoleCount={typeof watchedPoles === 'number' ? watchedPoles : null} pricingConfig={catalogue.data.pricingConfig}
            emptyHint={estimateHint} onBlockedChange={onBlockedChange} />
        </aside>
      </div>}
  </>
  if (owner) return content
  return <main className="survey-public-page"><header><Link to="/" aria-label="AgriDrone - Trang chủ"><BrandMark /></Link><Link to="/login">Đăng nhập</Link></header><div className="survey-public-content"><Link className="back-link" to="/"><ArrowLeftOutlined /> Trang chủ</Link>{content}</div></main>
}
