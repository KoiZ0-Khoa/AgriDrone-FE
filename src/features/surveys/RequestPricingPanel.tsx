import { EditOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import { StatusNote } from '../../components/StatusNote'
import { adminEstimatePricing, overrideRequestPricing, type SurveyRequestQuote } from './pricingApi'
import { DistanceSourceTag, PricingQuoteLines, vnd } from './PricingQuoteLines'
import {
  canOverrideRequestPricing, isOutOfServiceRange, isPricingConflict, pricingError, pricingOverrideBody, type PricingOverrideFormValues,
} from './pricingWorkflow'
import type { RequestDetail } from './types'
import { v3ServiceKind } from './v3Workflow'
import { dateTime } from './workflow'

type Props = { token: string; request: RequestDetail; refresh: () => Promise<unknown> }

// Khối "Báo giá đã chốt" trên chi tiết yêu cầu (T7): quote BE chốt lúc khách gửi + chỉnh tay khoảng cách trước khi duyệt.
export function RequestPricingPanel({ token, request, refresh }: Props) {
  const [open, setOpen] = useState(false)
  const quote = request.indicativeQuote
  const editable = canOverrideRequestPricing(request.status)

  return <section className="resource-panel workflow-section">
    <div className="resource-panel-heading">
      <div>
        <strong>Báo giá đã chốt</strong>
        <span>{quote ? `${quote.pricingConfigVersion ? `Bảng giá v${quote.pricingConfigVersion}` : 'Bảng giá tại thời điểm gửi'} · tính lúc ${dateTime(quote.evaluatedAt)}` : 'Chưa có báo giá'}</span>
      </div>
      {quote && editable ? <Button icon={<EditOutlined />} onClick={() => setOpen(true)}>Điều chỉnh khoảng cách</Button> : null}
    </div>

    {!quote ? <p className="form-hint">Yêu cầu này chưa có báo giá đã chốt.</p> : <>
      {quote.distanceSource === 'FALLBACK_HAVERSINE' && editable ? <Alert className="workflow-notice" type="warning" showIcon
        title="Khoảng cách là ước tính, nên kiểm tra trước khi duyệt."
        description="Hệ thống chưa lấy được quãng đường ô tô nên ước tính theo đường chim bay × 1,3. Bấm “Điều chỉnh khoảng cách” nếu số km thực tế khác." /> : null}
      {quote.overriddenAt ? <StatusNote tone="neutral" title={`Đã chỉnh tay khoảng cách lúc ${dateTime(quote.overriddenAt)}`}
        description={quote.overrideReason ? `Lý do: ${quote.overrideReason}` : undefined} /> : null}
      <div className="pricing-headline">
        <span>Tiền cọc khách cần trả</span>
        <strong>{vnd(quote.depositAmount)}</strong>
      </div>
      <PricingQuoteLines values={quoteLineValues(quote)} depositLabel="Tiền cọc đã chốt" />
      <p className="pricing-audit">Khi duyệt, đơn khảo sát giữ đúng số tiền cọc này. {quote.minimumTripFee != null ? `Phí sàn ${vnd(quote.minimumTripFee)}. ` : ''}Tổng cuối tính theo số trụ thực tế.</p>
    </>}

    {open && quote ? <OverrideModal token={token} request={request} quote={quote} refresh={refresh} close={() => setOpen(false)} /> : null}
  </section>
}

const quoteLineValues = (quote: SurveyRequestQuote) => ({
  distanceKm: quote.distanceKm ?? null,
  distanceSource: quote.distanceSource ?? null,
  serviceFee: quote.estimatedServiceFee ?? null,
  travelFee: quote.travelFee ?? null,
  totalInvoice: quote.indicativeTotalAmount ?? null,
  depositServicePart: quote.depositServicePart ?? null,
  depositAmount: quote.depositAmount,
  remaining: quote.indicativeTotalAmount != null ? Math.max(0, quote.indicativeTotalAmount - quote.depositAmount) : null,
})

function useDebounced<T>(value: T, delay: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), delay); return () => window.clearTimeout(timer) }, [value, delay])
  return debounced
}

const vndFormatter = (value: string | number | undefined) => value == null || value === '' ? '' : String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const vndParser = (value: string | undefined) => (value ?? '').replace(/\./g, '') as unknown as number

function OverrideModal({ token, request, quote, refresh, close }: Props & { quote: SurveyRequestQuote; close: () => void }) {
  const { message } = App.useApp()
  const client = useQueryClient()
  const [form] = Form.useForm<PricingOverrideFormValues>()
  // Chốt version lúc mở modal: dữ liệu có thể được tải lại trong lúc đang nhập. Chỉ cập nhật sau khi gặp 409 và đã tải lại.
  const [expectedVersion, setExpectedVersion] = useState(request.version)
  const [conflict, setConflict] = useState('')
  const [formError, setFormError] = useState('')

  const distance = Form.useWatch('overrideDistanceKm', form)
  const surcharge = Form.useWatch('overrideLongDistanceSurcharge', form)
  const kind = v3ServiceKind(request.surveyServiceCode)
  const previewInput = useDebounced(typeof distance === 'number' && distance >= 0 && distance <= 5000 && kind
    ? { distance, surcharge: typeof surcharge === 'number' ? surcharge : null } : null, 600)
  // Xem trước dùng bảng giá HIỆN HÀNH (endpoint mô phỏng), chỉ để tham khảo; BE tính lại theo bảng giá đã chốt khi lưu.
  const preview = useQuery({
    queryKey: ['request-override-preview', request.id, previewInput],
    queryFn: ({ signal }) => adminEstimatePricing(token, {
      packageKind: kind!, destinationLatitude: request.candidateLocation.latitude, destinationLongitude: request.candidateLocation.longitude,
      estimatedPoleCount: request.estimatedPoleCount, overrideDistanceKm: previewInput!.distance, overrideLongDistanceSurcharge: previewInput!.surcharge,
    }, signal),
    enabled: previewInput != null,
    retry: false,
    staleTime: 60_000,
  })

  const mutation = useMutation({
    mutationFn: (values: PricingOverrideFormValues) => overrideRequestPricing(token, request.id, pricingOverrideBody(values, expectedVersion)),
    onSuccess: async saved => {
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: ['survey-requests'] })])
      void message.success(`Đã điều chỉnh khoảng cách. Tiền cọc mới ${vnd(saved.depositAmount)}.`)
      close()
    },
    onError: async error => {
      if (!isPricingConflict(error)) return
      const latest = await refresh() as { data?: RequestDetail } | undefined
      const next = latest?.data
      if (next && !canOverrideRequestPricing(next.status)) { void message.warning('Yêu cầu đã được quyết định, không còn chỉnh được khoảng cách.'); close(); return }
      if (next) setExpectedVersion(next.version)
      setConflict(pricingError(error))
    },
  })

  function submit(values: PricingOverrideFormValues) {
    setFormError('')
    setConflict('')
    try { pricingOverrideBody(values, expectedVersion) } catch (error) { setFormError(error instanceof Error ? error.message : String(error)); return }
    mutation.mutate(values)
  }

  const p = preview.data
  const showError = mutation.isError && !isPricingConflict(mutation.error)

  return <Modal open width={640} title="Điều chỉnh khoảng cách" okText="Lưu điều chỉnh" cancelText="Hủy"
    confirmLoading={mutation.isPending} onOk={() => form.submit()}
    onCancel={() => { if (!mutation.isPending) close() }} closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
    <p className="form-hint">
      Hiện tại: <strong>{quote.distanceKm != null ? `${quote.distanceKm.toLocaleString('vi-VN')} km` : 'chưa có'}</strong> <DistanceSourceTag source={quote.distanceSource} />
      · Tiền cọc {vnd(quote.depositAmount)}. Hệ thống giữ bảng giá đã chốt{quote.pricingConfigVersion ? ` (v${quote.pricingConfigVersion})` : ''}, chỉ tính lại phí di chuyển và tiền cọc.
    </p>
    {conflict ? <Alert className="workflow-notice" type="warning" showIcon title={conflict} description="Dữ liệu yêu cầu đã được tải lại. Kiểm tra số liệu rồi bấm lưu lại." /> : null}

    <Form form={form} layout="vertical" requiredMark={false} disabled={mutation.isPending} onFinish={submit}
      initialValues={{ overrideDistanceKm: quote.distanceKm ?? undefined }}>
      <div className="form-two-columns">
        <Form.Item name="overrideDistanceKm" label="Khoảng cách thực tế (một chiều)" rules={[{ required: true, message: 'Nhập khoảng cách thực tế.' }]}>
          <InputNumber<number> min={0} max={5000} precision={2} decimalSeparator="," suffix="km" style={{ width: '100%' }} autoFocus />
        </Form.Item>
        <Form.Item name="overrideLongDistanceSurcharge" label="Phụ phí công tác xa (không bắt buộc)" extra="Để trống = theo bảng giá. Chỉ áp dụng khi vượt ngưỡng công tác xa.">
          <InputNumber<number> min={0} max={50_000_000} precision={0} suffix="đ" formatter={vndFormatter} parser={vndParser} style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <Form.Item name="reason" label="Lý do điều chỉnh" rules={[{ required: true, whitespace: true, message: 'Nhập lý do điều chỉnh.' }, { max: 500 }]}>
        <Input.TextArea rows={2} maxLength={500} showCount placeholder="Ví dụ: Đo lại quãng đường thực tế trên Google Maps" />
      </Form.Item>
      <Form.Item name="evidenceReference" label="Chứng từ / tham chiếu (không bắt buộc)" rules={[{ max: 500 }]}>
        <Input maxLength={500} placeholder="Ví dụ: Ảnh chụp lộ trình, mã phiếu" />
      </Form.Item>
    </Form>

    <section className="pricing-override-preview" aria-live="polite">
      <div className="pricing-estimate-heading"><strong>Xem trước (tham khảo)</strong>{preview.isFetching ? <span><Spin size="small" /> Đang tính…</span> : null}</div>
      {!kind ? <p className="pricing-audit">Không xác định được gói dịch vụ nên chưa xem trước được.</p>
        : preview.isError ? <p className="pricing-audit">{pricingError(preview.error)}</p>
        : !p ? <p className="pricing-audit">Nhập khoảng cách để xem trước số tiền mới.</p>
        : !p.isServiceable ? <Alert type="error" showIcon title="Ngoài phạm vi phục vụ" description={p.outOfRangeMessage ?? undefined} />
        : <table className="pricing-change-table">
          <thead><tr><th>Mục</th><th>Đang chốt</th><th>Sau điều chỉnh (tham khảo)</th></tr></thead>
          <tbody>
            <tr><td>Khoảng cách</td><td>{quote.distanceKm != null ? `${quote.distanceKm.toLocaleString('vi-VN')} km` : '—'}</td><td><strong>{p.distanceKm.toLocaleString('vi-VN')} km</strong></td></tr>
            <tr><td>Phí di chuyển</td><td>{vnd(quote.travelFee)}</td><td><strong>{vnd(p.travelFee)}</strong></td></tr>
            <tr><td>Tiền cọc</td><td>{vnd(quote.depositAmount)}</td><td><strong>{vnd(p.depositAmount)}</strong></td></tr>
          </tbody>
        </table>}
      <p className="pricing-audit">Số xem trước dùng bảng giá đang áp dụng nên có thể lệch nếu bảng giá đã đổi sau khi khách gửi. Số sau khi lưu là số hệ thống tính theo bảng giá đã chốt.</p>
    </section>

    {formError ? <Alert className="workflow-notice" type="error" showIcon title={formError} /> : null}
    {showError ? <Alert className="workflow-notice" type="error" showIcon
      title={isOutOfServiceRange(mutation.error) ? 'Khoảng cách vượt bán kính phục vụ' : pricingError(mutation.error)}
      description={isOutOfServiceRange(mutation.error) ? pricingError(mutation.error) : mutation.error instanceof ApiError && mutation.error.code ? <code>{mutation.error.code}</code> : undefined} /> : null}
  </Modal>
}
