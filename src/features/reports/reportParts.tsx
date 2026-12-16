import { ArrowDownOutlined, ArrowUpOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { Tooltip } from 'antd'
import type { ReactNode } from 'react'
import { compactMoney, periodChange, revenueMoney } from './revenueWorkflow'

export const Money = ({ value, muteZero = false }: { value: number; muteZero?: boolean }) =>
  <span className={'rv-num' + (value < 0 ? ' is-negative' : '') + (muteZero && value === 0 ? ' is-zero' : '')}>{muteZero && value === 0 ? '—' : revenueMoney(value)}</span>

export const CardHead = ({ title, subtitle, extra }: { title: string; subtitle?: ReactNode; extra?: ReactNode }) =>
  <div className="rv-card-head"><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>{extra}</div>

export type Comparison = { state: 'loading' } | { state: 'none' } | { state: 'ready'; label: string }

// `direction`: chỉ tiêu tăng là tốt (good) hay chỉ là thông tin (neutral, ví dụ chi phí tăng theo số đơn).
function Delta({ current, previous, comparison, direction }: { current: number; previous: number | undefined; comparison: Comparison; direction: 'good' | 'neutral' }) {
  if (comparison.state === 'loading') return <span className="rv-delta is-flat">Đang so sánh với kỳ trước…</span>
  if (comparison.state === 'none' || previous == null) return <span className="rv-delta is-flat">Chưa có kỳ trước để so sánh</span>
  const change = periodChange(current, previous)
  if (Math.abs(change.value) < 0.05) return <span className="rv-delta is-flat">Không đổi so với {comparison.label}</span>
  const up = change.value > 0
  const amount = change.unit === 'percent' ? `${Math.abs(change.value).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : `${compactMoney(Math.abs(change.value))} ₫`
  return <span className={'rv-delta ' + (direction === 'neutral' ? 'is-neutral' : up ? 'is-up' : 'is-down')}>
    {up ? <ArrowUpOutlined aria-label="Tăng" /> : <ArrowDownOutlined aria-label="Giảm" />}{amount}<small>so với {comparison.label}</small>
  </span>
}

export function Kpi({ label, hint, value, previous, comparison, direction = 'good', note }: {
  label: string; hint: string; value: number | null; previous?: number; comparison: Comparison; direction?: 'good' | 'neutral'; note: ReactNode
}) {
  return <section className="rv-card rv-kpi" aria-label={label}>
    <span className="rv-kpi-label">{label}<Tooltip title={hint} trigger={['hover', 'focus']}><button type="button" className="rv-hint" aria-label={`Giải thích ${label}`}><InfoCircleOutlined aria-hidden="true" /></button></Tooltip></span>
    <strong className={value != null && value < 0 ? 'is-negative' : undefined}>{value == null ? '—' : revenueMoney(value)}</strong>
    {value == null ? null : <Delta current={value} previous={previous} comparison={comparison} direction={direction} />}
    <span className="rv-kpi-note">{note}</span>
  </section>
}

export type StatementRow = { key: string; label: string; detail?: string; value: number; kind?: 'total' | 'result' }
// Bảng cộng trừ kiểu báo cáo tài chính: khoản trừ mang dấu âm, dòng tổng có kẻ trên.
export function Statement({ rows, label }: { rows: StatementRow[]; label: string }) {
  return <dl className="rv-statement" aria-label={label}>
    {rows.map(row => <div key={row.key} className={row.kind ? `is-${row.kind}` : undefined}>
      <dt>{row.label}{row.detail ? <small>{row.detail}</small> : null}</dt>
      <dd><Money value={row.value} muteZero={!row.kind} /></dd>
    </div>)}
  </dl>
}
