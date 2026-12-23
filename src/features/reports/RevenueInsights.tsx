import { RightOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CardHead, Money } from './reportParts'
import type { MonthlyFinancialReport } from './revenueTypes'
import { compactMoney, costLabel, costRows, reportNetRevenue, revenueCount, revenueMix, revenueMoney, totalDeductions } from './revenueWorkflow'
import type { MixGroup } from './revenueWorkflow'

const percent = (value: number) => `${value.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
const viewOrders = (onOpen: () => void, label: string) =>
  <Button type="link" className="rv-open" onClick={onOpen} aria-label={`Xem đơn: ${label}`}>Xem đơn<RightOutlined aria-hidden="true" /></Button>

// Donut 4 nhóm chi phí; tâm hiện tổng, rê chuột lên một nhóm (ở vòng hoặc chú giải) thì tâm hiện riêng nhóm đó.
export function CostStructureCard({ report, label, onOpen }: { report: MonthlyFinancialReport; label: string; onOpen: () => void }) {
  const [active, setActive] = useState<string | null>(null)
  const costs = report.operatingCosts
  const title = `Cơ cấu ${costLabel(report.service).toLowerCase()}`
  const rows = costs ? costRows(costs, report.service).filter(row => row.value > 0) : []
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const focused = rows.find(row => row.key === active)

  const radius = 54
  const circumference = 2 * Math.PI * radius
  const gap = rows.length > 1 ? 2 : 0 // khe 2px giữa các nhóm
  let offset = 0
  const arcs = rows.map(row => {
    const length = row.value / total * circumference
    const arc = { row, dash: Math.max(length - gap, 0.5), offset }
    offset += length
    return arc
  })

  return <section className="rv-card rv-insight" aria-label={title}>
    <CardHead title={title} subtitle={`${label} · tỷ trọng từng nhóm chi phí ước tính`} extra={viewOrders(onOpen, title)} />
    {!costs ? <p className="rv-empty is-compact">Máy chủ chưa trả số liệu chi phí.</p>
      : total === 0 ? <p className="rv-empty is-compact">Chưa phát sinh chi phí ước tính trong kỳ.</p>
        : <div className="rv-donut-wrap">
          <div className="rv-donut" onMouseLeave={() => setActive(null)}>
            <svg viewBox="0 0 140 140" role="img" aria-label={`${title}: ${rows.map(row => `${row.label} ${revenueMoney(row.value)}`).join(', ')}`}>
              <circle className="rv-donut-track" cx="70" cy="70" r={radius} />
              {arcs.map(({ row, dash, offset: start }) => <circle key={row.key} className={`rv-donut-arc is-${row.key}` + (active && active !== row.key ? ' is-dim' : '')}
                cx="70" cy="70" r={radius} strokeDasharray={`${dash} ${circumference - dash}`} strokeDashoffset={-start}
                onMouseEnter={() => setActive(row.key)} />)}
            </svg>
            <div className="rv-donut-center" aria-hidden="true">
              <span>{focused ? focused.label : 'Tổng'}</span>
              <strong>{compactMoney(focused?.value ?? total)} ₫</strong>
              {focused ? <small>{percent(focused.value / total * 100)}</small> : null}
            </div>
          </div>
          <ul className="rv-breakdown" aria-label={`Chi tiết ${title.toLowerCase()}`}>
            {rows.map(row => <li key={row.key} className={active === row.key ? 'is-active' : undefined} onMouseEnter={() => setActive(row.key)} onMouseLeave={() => setActive(null)}>
              <i className={`rv-swatch is-${row.key}`} aria-hidden="true" />
              <span className="rv-breakdown-label">{row.label}<small>{row.detail}</small></span>
              <span className="rv-breakdown-value"><Money value={row.value} /><small>{percent(row.value / total * 100)}</small></span>
            </li>)}
          </ul>
        </div>}
    <p className="rv-insight-foot">
      {!costs ? null : report.service ? 'Chỉ gồm chi phí trực tiếp của gói, chưa tính định phí chung.'
        : costs.usesMultipleConfigVersions ? 'Theo bảng giá có hiệu lực của từng tháng.' : costs.pricingConfigSource === 'DEFAULT_CONFIG' ? 'Theo cấu hình mặc định.' : `Theo bảng giá phiên bản ${costs.pricingConfigVersion}.`}
      {' '}<Link to="/system/pricing-config">Xem bảng giá</Link>
    </p>
  </section>
}

// Phân bổ theo gói × loại khảo sát trên giá trị công bố; hoàn tiền trừ doanh thu ghi riêng để cộng ra đúng doanh thu thuần.
export function RevenueMixCard({ report, label, onOpen }: { report: MonthlyFinancialReport; label: string; onOpen: () => void }) {
  const [active, setActive] = useState<MixGroup['key'] | null>(null)
  const groups = revenueMix(report)
  const total = groups.reduce((sum, group) => sum + group.value, 0)
  const deductions = totalDeductions(report)
  const flights = report.operatingCosts?.publishedFlightCount ?? report.lines.reduce((sum, line) => sum + (line.flightCount ?? 0), 0)
  const title = 'Phân bổ doanh thu'

  return <section className="rv-card rv-insight" aria-label={title}>
    <CardHead title={title} subtitle={`${label} · tỷ trọng theo giá trị công bố`} extra={viewOrders(onOpen, title)} />
    {total === 0 ? <p className="rv-empty is-compact">Chưa có đơn công bố kết quả trong kỳ.</p> : <>
      <div className="rv-mix-bar" aria-hidden="true" onMouseLeave={() => setActive(null)}>
        {groups.filter(group => group.value > 0).map(group => <span key={group.key} className={`rv-mix-seg is-${group.key}` + (active && active !== group.key ? ' is-dim' : '')}
          style={{ flexGrow: group.value }} title={`${group.label}: ${revenueMoney(group.value)} (${percent(group.share)})`} onMouseEnter={() => setActive(group.key)} />)}
      </div>
      <ul className="rv-breakdown" aria-label="Doanh thu theo nhóm dịch vụ">
        {groups.map(group => <li key={group.key} className={active === group.key ? 'is-active' : undefined} onMouseEnter={() => setActive(group.key)} onMouseLeave={() => setActive(null)}>
          <i className={`rv-swatch is-${group.key}`} aria-hidden="true" />
          <span className="rv-breakdown-label">{group.label}<small>{revenueCount(group.orders)} đơn</small></span>
          <span className="rv-breakdown-value"><Money value={group.value} muteZero /><small>{percent(group.share)}</small></span>
        </li>)}
      </ul>
    </>}
    <dl className="rv-mix-total">
      {deductions !== 0 ? <div><dt>Hoàn trừ doanh thu</dt><dd><Money value={-deductions} /></dd></div> : null}
      <div className="is-total"><dt>Doanh thu thuần</dt><dd><Money value={reportNetRevenue(report)} /></dd></div>
    </dl>
    <p className="rv-insight-foot rv-mix-stats">
      <span>Giá trị TB/đơn <strong>{report.publishedOrders > 0 ? revenueMoney(Math.round(report.publishedServiceValue / report.publishedOrders)) : '—'}</strong></span>
      <span>Tổng lượt bay <strong>{revenueCount(flights)} lượt</strong> ({revenueCount(report.publishedOrders)} đơn)</span>
    </p>
  </section>
}
