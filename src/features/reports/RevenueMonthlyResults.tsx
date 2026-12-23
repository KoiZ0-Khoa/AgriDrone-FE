import { BarChartOutlined, TableOutlined } from '@ant-design/icons'
import { Segmented, Skeleton } from 'antd'
import { useState } from 'react'
import { CardHead, Money } from './reportParts'
import type { MonthlyBreakdownItem, MonthlyFinancialReport, RevenuePeriod, RevenueServiceFilter } from './revenueTypes'
import { compactMoney, costLabel, isFuturePeriod, niceScale, periodCoversMonth, periodLabel, profitLabel, reportNetRevenue, revenueCount, revenueMoney } from './revenueWorkflow'

type Props = {
  period: RevenuePeriod
  service: RevenueServiceFilter | null
  months: MonthlyBreakdownItem[] | null | undefined // 12 tháng của năm chứa kỳ đang xem
  loading: boolean
  report: MonthlyFinancialReport
  onSelectMonth: (year: number, month: number) => void
}

const isFutureMonth = (item: MonthlyBreakdownItem) => isFuturePeriod({ periodType: 'MONTH', year: item.year, month: item.month })

export function RevenueMonthlyResults(props: Props) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart')
  const { period, months, loading } = props
  return <section className="rv-card rv-results" aria-label="Kết quả theo tháng">
    <CardHead title="Kết quả theo tháng" subtitle={`${mode === 'table' && period.periodType === 'QUARTER' ? `Quý ${period.quarter}/${period.year}` : `Năm ${period.year}`} · bấm vào một tháng để xem riêng tháng đó`}
      extra={<Segmented aria-label="Cách hiển thị" value={mode} onChange={setMode} options={[
        { value: 'chart', icon: <BarChartOutlined />, label: 'Biểu đồ' },
        { value: 'table', icon: <TableOutlined />, label: 'Bảng' },
      ]} />} />
    {months?.length ? mode === 'chart' ? <MonthlyChart {...props} months={months} /> : <MonthlyTable {...props} months={months} />
      : loading ? <Skeleton active title={false} paragraph={{ rows: 7 }} />
        : <p className="rv-empty">Chưa tải được số liệu từng tháng của năm {period.year}. Nhấn Tải lại để thử lại.</p>}
  </section>
}

// Doanh thu và chi phí là cột, lãi/lỗ là đường; cùng đơn vị nên chung một trục.
function MonthlyChart({ period, service, months, onSelectMonth }: Props & { months: MonthlyBreakdownItem[] }) {
  const series = [
    { key: 'revenue', label: 'Doanh thu thuần', value: (item: MonthlyBreakdownItem) => item.netRevenue },
    { key: 'cost', label: costLabel(service), value: (item: MonthlyBreakdownItem) => item.totalOperatingCosts },
    { key: 'profit', label: profitLabel(service), value: (item: MonthlyBreakdownItem) => item.estimatedNetProfit },
  ]
  const started = months.filter(item => !isFutureMonth(item))
  const scale = niceScale(started.flatMap(item => series.map(entry => entry.value(item))), 6)
  if (scale.empty) return <p className="rv-empty">Năm {period.year} chưa phát sinh doanh thu hay chi phí.</p>

  const range = scale.max - scale.min
  const top = (value: number) => (scale.max - value) / range * 100
  const ticks = Array.from({ length: Math.round(range / scale.step) + 1 }, (_, index) => scale.max - index * scale.step)
  const center = (index: number) => (index + 0.5) / months.length * 100
  // Đường lãi/lỗ bắt đầu từ tháng đầu tiên có số liệu, không vẽ các tháng trước khi vận hành thành lãi bằng 0.
  const plotted = started.slice(started.findIndex(item => series.some(entry => entry.value(item) !== 0)))
  const line = plotted.map(item => `${center(months.indexOf(item))},${top(item.estimatedNetProfit)}`).join(' ')

  return <div className="rv-chart">
    <ul className="rv-legend" aria-label="Chú giải">{series.map(entry => <li key={entry.key}><i className={`rv-key is-${entry.key}`} />{entry.label}</li>)}</ul>
    <div className="rv-chart-plot">
      <div className="rv-chart-axis" aria-hidden="true">{ticks.map(tick => <span key={tick} style={{ top: `${top(tick)}%` }}>{compactMoney(tick)}</span>)}</div>
      <div className="rv-chart-area">
        {ticks.map(tick => <i key={tick} className={'rv-chart-grid' + (tick === 0 ? ' is-zero' : '')} style={{ top: `${top(tick)}%` }} />)}
        {months.map((item, index) => {
          const future = isFutureMonth(item)
          const selected = period.periodType !== 'YEAR' && periodCoversMonth(period, item.year, item.month)
          const side = index < 3 ? ' is-start' : index >= months.length - 3 ? ' is-end' : ''
          return <button type="button" key={item.month} disabled={future} aria-current={selected || undefined}
            className={'rv-chart-col' + (selected ? ' is-selected' : '')} onClick={() => onSelectMonth(item.year, item.month)}
            aria-label={future ? `Tháng ${item.month}/${item.year}: chưa tới` : `Tháng ${item.month}/${item.year}: ${series.map(entry => `${entry.label} ${revenueMoney(entry.value(item))}`).join(', ')}`}>
            {future ? null : <>
              <span className="rv-bars" aria-hidden="true">{series.slice(0, 2).map(entry => {
                const value = entry.value(item)
                return <span key={entry.key} className={`rv-bar is-${entry.key}` + (value < 0 ? ' is-below' : '')}
                  style={{ top: `${top(Math.max(value, 0))}%`, height: value === 0 ? 0 : `max(${Math.abs(value) / range * 100}%, 2px)` }} />
              })}</span>
              <span className={'rv-chart-tip' + side} aria-hidden="true">
                <b>Tháng {item.month}/{item.year}</b>
                {series.map(entry => <span key={entry.key}><i className={`rv-key is-line is-${entry.key}`} />{entry.label}<strong>{revenueMoney(entry.value(item))}</strong></span>)}
                <small>{revenueCount(item.publishedOrders)} đơn công bố</small>
              </span>
            </>}
            <span className="rv-chart-month" aria-hidden="true"><span>T</span>{item.month}</span>
          </button>
        })}
        <svg className="rv-chart-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={line} vectorEffect="non-scaling-stroke" /></svg>
        {plotted.map(item => <i key={item.month} className="rv-chart-dot" style={{ left: `${center(months.indexOf(item))}%`, top: `${top(item.estimatedNetProfit)}%` }} />)}
      </div>
    </div>
  </div>
}

function MonthlyTable({ period, service, months, report, onSelectMonth }: Props & { months: MonthlyBreakdownItem[] }) {
  const costs = report.operatingCosts
  // Xem theo quý: bảng chỉ gồm 3 tháng của quý để dòng tổng cộng đúng bằng các dòng phía trên.
  const shown = period.periodType === 'QUARTER' ? months.filter(item => periodCoversMonth(period, item.year, item.month)) : months
  return <div className="rv-month-table" role="region" aria-label="Bảng kết quả theo tháng" tabIndex={0}>
    <table>
      <thead><tr><th scope="col">Tháng</th><th scope="col">Đơn</th><th scope="col">Doanh thu thuần</th><th scope="col">{costLabel(service)}</th><th scope="col">{profitLabel(service)}</th><th scope="col">Dòng tiền thuần</th></tr></thead>
      <tbody>{shown.map(item => {
        const future = isFutureMonth(item)
        const selected = period.periodType === 'MONTH' && periodCoversMonth(period, item.year, item.month)
        return <tr key={item.month} className={future ? 'is-future' : selected ? 'is-selected' : undefined}>
          <th scope="row">{future ? `Tháng ${item.month}` : <button type="button" aria-current={selected || undefined} onClick={() => onSelectMonth(item.year, item.month)}>Tháng {item.month}</button>}</th>
          {future ? <td colSpan={5}>Chưa tới</td> : <>
            <td>{revenueCount(item.publishedOrders)}</td>
            <td><Money value={item.netRevenue} muteZero /></td>
            <td><Money value={item.totalOperatingCosts} muteZero /></td>
            <td><Money value={item.estimatedNetProfit} muteZero /></td>
            <td><Money value={item.netCash} muteZero /></td>
          </>}
        </tr>
      })}</tbody>
      {period.periodType === 'MONTH' ? null : <tfoot><tr>
        <th scope="row">{periodLabel(period)}</th>
        <td>{revenueCount(report.publishedOrders)}</td>
        <td><Money value={reportNetRevenue(report)} /></td>
        <td>{costs ? <Money value={costs.totalOperatingCosts} /> : '—'}</td>
        <td>{costs ? <Money value={costs.estimatedNetProfit} /> : '—'}</td>
        <td><Money value={report.netCash} /></td>
      </tr></tfoot>}
    </table>
  </div>
}
