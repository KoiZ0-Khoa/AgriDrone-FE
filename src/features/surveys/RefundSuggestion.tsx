import { Tag } from 'antd'
import type { RefundCalculation } from './qualityRefundApi'
import { refundPartLabels, refundParts, refundTierColors, refundTierLabel } from './qualityRefundWorkflow'
import { money } from './paymentWorkflow'
import './pricing-config.css'

// Admin: bảng gợi ý hoàn tiền tách phần MAP / sức khỏe cây, phí di chuyển T(d), trần hoàn và tổng gợi ý.
export function RefundSuggestion({ calc, currency }: { calc: RefundCalculation; currency: string }) {
  if (!calc.isManagerVerified) return <p className="form-hint">Gợi ý hoàn tiền được tính sau khi Manager xác minh.</p>
  return <div className="refund-suggestion">
    <strong>Gợi ý hoàn tiền</strong>
    <table className="pricing-change-table">
      <thead><tr><th>Phần dịch vụ</th><th>Trụ sai / tổng</th><th>Mức</th><th>Phí phần này</th><th>Gợi ý hoàn</th></tr></thead>
      <tbody>{refundParts(calc).map(part => <tr key={part.servicePart}>
        <td>{refundPartLabels[part.servicePart] ?? part.servicePart}</td>
        <td>{part.confirmedErrorPoles.toLocaleString('vi-VN')} / {part.totalPoles.toLocaleString('vi-VN')} ({part.errorRatioPercent.toLocaleString('vi-VN')}%)
          {part.reportedErrorPoles !== part.confirmedErrorPoles ? <div className="form-hint">Owner báo {part.reportedErrorPoles.toLocaleString('vi-VN')} trụ</div> : null}</td>
        <td><Tag color={refundTierColors[part.tier]}>{refundTierLabel(part.tier)}</Tag>{part.recommendReflight ? <div className="form-hint">Đề xuất bay lại</div> : null}</td>
        <td>{money(part.serviceFee, currency)}</td>
        <td><strong>{money(part.suggestedRefund, currency)}</strong></td>
      </tr>)}</tbody>
    </table>
    <dl className="detail-list is-ledger">
      <div><dt>Phí di chuyển</dt><dd>{calc.entireOrderInvalidated
        ? <>Hoàn <strong>{money(calc.suggestedTravelRefund, currency)}</strong> <Tag color="red">Toàn bộ đơn vô hiệu</Tag></>
        : <>{money(calc.travelFee, currency)} · <span className="form-hint">Không hoàn, chỉ hoàn khi toàn bộ đơn vô hiệu ở mức 3</span></>}</dd></div>
      <div><dt>Trần hoàn còn lại</dt><dd>{money(calc.availableRefundCap, currency)}</dd></div>
      <div><dt>Tổng gợi ý hoàn</dt><dd><strong>{money(calc.suggestedTotalRefund, currency)}</strong></dd></div>
    </dl>
  </div>
}

// Owner: chỉ thấy mức của từng phần, không thấy phí phần, trần hay số gợi ý.
export function RefundTierSummary({ calc }: { calc: RefundCalculation }) {
  if (!calc.isManagerVerified) return null
  const parts = refundParts(calc).filter(part => part.tier !== 'NONE')
  if (!parts.length) return null
  return <dl className="detail-list">
    {parts.map(part => <div key={part.servicePart}><dt>Mức sai sót · {refundPartLabels[part.servicePart] ?? part.servicePart}</dt>
      <dd><Tag color={refundTierColors[part.tier]}>{refundTierLabel(part.tier)}</Tag></dd></div>)}
  </dl>
}
