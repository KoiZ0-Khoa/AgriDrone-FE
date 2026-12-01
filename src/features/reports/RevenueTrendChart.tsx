import { compactMoney, niceScale, revenueMoney } from './revenueWorkflow'

export type TrendPoint = { key: string; label: string; fullLabel: string; value: number | null; current: boolean; onSelect: () => void }

// Cột đơn chuỗi (một màu, kỳ đang xem đậm hơn), có trục y bội số đẹp và tooltip khi rê/tab vào cột.
export function RevenueTrendChart({ points, loading }: { points: TrendPoint[]; loading: boolean }) {
  const values = points.map(point => point.value ?? 0)
  const scale = niceScale(values)
  const range = scale.max - scale.min
  const pct = (value: number) => ((scale.max - value) / range) * 100
  const ticks = Array.from({ length: Math.round(range / scale.step) + 1 }, (_, index) => scale.max - index * scale.step)

  return <div className={'rv-chart' + (loading ? ' is-loading' : '')}>
    <div className="rv-chart-plot">
      <div className="rv-chart-axis" aria-hidden="true">
        {ticks.map(tick => <span key={tick} style={{ top: `${pct(tick)}%` }}>{scale.empty ? '' : compactMoney(tick)}</span>)}
      </div>
      <div className="rv-chart-area">
        {ticks.map(tick => <i key={tick} className={'rv-chart-grid' + (tick === 0 ? ' is-zero' : '')} style={{ top: `${pct(tick)}%` }} />)}
        {points.map(point => {
          const value = point.value ?? 0
          const top = pct(Math.max(value, 0))
          const height = Math.abs(value) / range * 100
          return <button type="button" key={point.key} className={'rv-chart-col' + (point.current ? ' is-current' : '')} onClick={point.onSelect}
            aria-label={`${point.fullLabel}: ${point.value == null ? 'chưa tải' : revenueMoney(value)}`}>
            <span className={'rv-chart-bar' + (value < 0 ? ' is-negative' : '')} style={{ top: `${top}%`, height: `max(${height}%, ${value === 0 ? 0 : 2}px)` }} />
            <span className="rv-chart-tip" role="tooltip">
              <small>{point.fullLabel}</small>
              <strong>{point.value == null ? 'Đang tải…' : revenueMoney(value)}</strong>
            </span>
          </button>
        })}
      </div>
    </div>
    <div className="rv-chart-labels" aria-hidden="true">
      {points.map(point => <span key={point.key} className={point.current ? 'is-current' : undefined}>{point.label}</span>)}
    </div>
  </div>
}
