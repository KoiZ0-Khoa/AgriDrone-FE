import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import { estimatePricing, type PackageKind } from './pricingApi'
import { PricingQuoteLines, vnd } from './PricingQuoteLines'
import { estimateBlocksSubmit, estimateRequestKey, explainEstimate, pricingError } from './pricingWorkflow'
import type { CataloguePricingConfig } from './types'

type Props = {
  packageKind: PackageKind | null
  latitude: number | null
  longitude: number | null
  estimatedPoleCount: number | null
  pricingConfig: CataloguePricingConfig | null | undefined
  // Thay câu gợi ý mặc định khi chưa đủ thông tin (ví dụ nông trại hiện có chưa có tọa độ).
  emptyHint?: string
  // Báo cho form biết có phải khóa nút gửi (ngoài phạm vi phục vụ) hay không.
  onBlockedChange: (blocked: boolean) => void
}

// Endpoint public giới hạn 30 lần/60 s: chờ người dùng ngừng nhập 600 ms rồi mới gọi.
function useDebounced<T>(value: T, delay: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return debounced
}

export function PricingEstimateBox({ packageKind, latitude, longitude, estimatedPoleCount, pricingConfig, emptyHint, onBlockedChange }: Props) {
  const input = { packageKind, latitude, longitude, estimatedPoleCount }
  const currentKey = estimateRequestKey(input)
  const debouncedKey = useDebounced(currentKey, 600)
  const query = useQuery({
    queryKey: ['pricing-estimate', debouncedKey],
    queryFn: ({ signal }) => {
      const [kind, lat, lng, poles] = debouncedKey!.split('|')
      return estimatePricing({ packageKind: kind as PackageKind, destinationLatitude: Number(lat), destinationLongitude: Number(lng), estimatedPoleCount: poles ? Number(poles) : null }, signal)
    },
    enabled: debouncedKey != null,
    staleTime: 5 * 60_000,
    retry: false,
    // Giữ kết quả cũ khi đổi thông số hoặc gặp 429 (thao tác quá nhanh).
    placeholderData: keepPreviousData,
  })
  const estimate = query.data
  const estimateKey = query.isPlaceholderData ? null : debouncedKey
  const blocked = estimateBlocksSubmit(estimate, estimateKey, currentKey)
  useEffect(() => { onBlockedChange(blocked) }, [blocked, onBlockedChange])

  if (!currentKey) {
    return <section className="pricing-estimate-box" aria-live="polite">
      <strong>Dự toán tiền cọc</strong>
      <p className="pricing-audit">{emptyHint ?? 'Chọn dịch vụ và vị trí nông trại để xem tiền cọc và tổng chi phí tạm tính.'}</p>
    </section>
  }

  const updating = query.isFetching || debouncedKey !== currentKey
  const rateLimited = query.error instanceof ApiError && query.error.status === 429
  const explained = estimate && pricingConfig ? explainEstimate(estimate, pricingConfig, pricingConfig.depositRateOnFloor) : estimate ? explainEstimate(estimate, null, null) : null

  return <section className={`pricing-estimate-box${updating && estimate ? ' is-updating' : ''}`} aria-live="polite" aria-busy={updating}>
    <div className="pricing-estimate-heading">
      <strong>Dự toán tiền cọc</strong>
      {updating ? <span><Spin size="small" /> Đang tính…</span> : null}
    </div>

    {query.isError ? <Alert type="warning" showIcon className="pricing-estimate-alert"
      title={rateLimited ? 'Thao tác quá nhanh, vui lòng thử lại sau ít phút.' : 'Chưa tính được dự toán.'}
      description={rateLimited ? (estimate ? 'Đang hiển thị kết quả lần tính trước.' : undefined) : `${pricingError(query.error)} Bạn vẫn có thể gửi yêu cầu; tiền cọc sẽ được tính khi gửi.`} /> : null}

    {!estimate ? (!query.isError ? <p className="pricing-audit">Đang tính dự toán…</p> : null)
      : !estimate.isServiceable ? <Alert type="error" showIcon title="Vị trí nằm ngoài phạm vi phục vụ"
          description={estimate.outOfRangeMessage ?? 'Khoảng cách vượt bán kính phục vụ. Vui lòng liên hệ AgriDrone để được báo giá riêng.'} />
      : <>
        <div className="pricing-headline">
          <span>Tiền cọc phải trả</span>
          <strong>{vnd(estimate.depositAmount)}</strong>
        </div>
        <PricingQuoteLines values={{
          distanceKm: estimate.distanceKm, distanceSource: estimate.distanceSource, driveMinutes: estimate.estimatedDriveDurationMinutes,
          serviceFee: estimate.estimatedServiceFee, serviceFeeNote: explained?.serviceFeeNote,
          travelFee: estimate.travelFee, travelFeeNote: explained?.travelFeeNote,
          totalInvoice: estimate.estimatedTotalInvoice,
          depositServicePart: estimate.depositServicePart, depositServiceNote: explained?.depositNote,
          depositAmount: estimate.depositAmount, remaining: estimate.estimatedRemainingBalance,
        }} />
        {estimate.distanceSource === 'FALLBACK_HAVERSINE' ? <p className="pricing-audit">Khoảng cách đang là ước tính; AgriDrone có thể điều chỉnh khi xét duyệt.</p> : null}
        <p className="pricing-audit">{estimate.taxAndPaymentNote} Tiền cọc được chốt khi bạn gửi yêu cầu; tổng cuối tính theo số trụ thực tế.</p>
      </>}
  </section>
}
