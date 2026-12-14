import { Tag } from 'antd'
import type { ReactNode } from 'react'
import type { DistanceSource } from './pricingApi'
import { distanceSourceLabel } from './pricingWorkflow'
import './pricing-config.css'

// Các dòng báo giá dùng chung cho khung dự toán (T6), biên nhận (T6) và chi tiết yêu cầu (T7).
export type QuoteLineValues = {
  distanceKm?: number | null
  distanceSource?: DistanceSource | string | null
  driveMinutes?: number | null
  floorFee?: number | null
  serviceFee?: number | null
  serviceFeeNote?: ReactNode
  travelFee?: number | null
  travelFeeNote?: ReactNode
  totalInvoice?: number | null
  depositServicePart?: number | null
  depositServiceNote?: ReactNode
  depositAmount?: number | null
  remaining?: number | null
}

export const vnd = (value: number | null | undefined) => value == null ? '—' : `${value.toLocaleString('vi-VN')} đ`

export function DistanceSourceTag({ source }: { source: string | null | undefined }) {
  const color = source === 'FALLBACK_HAVERSINE' ? 'orange' : source === 'MANUAL_OVERRIDE' ? 'blue' : source === 'GEOAPIFY' ? 'green' : 'default'
  return <Tag color={color}>{distanceSourceLabel(source)}</Tag>
}

export function PricingQuoteLines({ values, depositLabel = 'Tiền cọc' }: { values: QuoteLineValues; depositLabel?: string }) {
  const v = values
  return <>
    {v.distanceKm != null ? <dl className="pricing-lines">
      <div><dt>Khoảng cách (một chiều)</dt><dd>
        <strong>{v.distanceKm.toLocaleString('vi-VN')} km</strong>
        <small><DistanceSourceTag source={v.distanceSource} />{v.driveMinutes != null ? `khoảng ${v.driveMinutes.toLocaleString('vi-VN')} phút lái xe` : null}</small>
      </dd></div>
    </dl> : null}
    <dl className="pricing-lines">
      {v.floorFee != null ? <div><dt>Phí sàn của gói</dt><dd><strong>{vnd(v.floorFee)}</strong></dd></div> : null}
      {v.serviceFee != null ? <div><dt>Phí dịch vụ ước tính</dt><dd><strong>{vnd(v.serviceFee)}</strong>{v.serviceFeeNote ? <small>{v.serviceFeeNote}</small> : null}</dd></div> : null}
      {v.travelFee != null ? <div><dt>Phí di chuyển</dt><dd><strong>{vnd(v.travelFee)}</strong>{v.travelFeeNote ? <small>{v.travelFeeNote}</small> : null}</dd></div> : null}
      {v.totalInvoice != null ? <div className="is-total"><dt>Tổng tạm tính</dt><dd><strong>{vnd(v.totalInvoice)}</strong></dd></div> : null}
    </dl>
    <dl className="pricing-lines">
      {v.depositServicePart != null ? <div><dt>Cọc: phần phí sàn</dt><dd><strong>{vnd(v.depositServicePart)}</strong>{v.depositServiceNote ? <small>{v.depositServiceNote}</small> : null}</dd></div> : null}
      {v.depositServicePart != null && v.travelFee != null ? <div><dt>Cọc: phí di chuyển</dt><dd><strong>{vnd(v.travelFee)}</strong></dd></div> : null}
      {v.depositAmount != null ? <div className="is-total"><dt>{depositLabel}</dt><dd><strong>{vnd(v.depositAmount)}</strong></dd></div> : null}
      {v.remaining != null ? <div><dt>Còn lại sau cọc</dt><dd><strong>{vnd(v.remaining)}</strong></dd></div> : null}
    </dl>
  </>
}
