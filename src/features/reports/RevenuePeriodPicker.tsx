import { CalendarOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Popover, Segmented } from 'antd'
import { useState } from 'react'
import type { RevenuePeriod, RevenuePeriodType } from './revenueTypes'
import { REVENUE_MIN_YEAR, currentPeriod, currentVnPeriod, isFuturePeriod, periodLabel, samePeriod, shiftPeriod, switchPeriodType } from './revenueWorkflow'

const YEARS_SHOWN = 6
const typeOptions: { value: RevenuePeriodType; label: string }[] = [{ value: 'MONTH', label: 'Tháng' }, { value: 'QUARTER', label: 'Quý' }, { value: 'YEAR', label: 'Năm' }]
const unitName: Record<RevenuePeriodType, string> = { MONTH: 'tháng', QUARTER: 'quý', YEAR: 'năm' }

type Choice = { period: RevenuePeriod; label: string; note?: string }
function choices(type: RevenuePeriodType, year: number): Choice[] {
  if (type === 'MONTH') return Array.from({ length: 12 }, (_, index) => ({ period: { periodType: type, year, month: index + 1 }, label: `Tháng ${index + 1}` }))
  if (type === 'QUARTER') return Array.from({ length: 4 }, (_, index) => ({ period: { periodType: type, year, quarter: index + 1 }, label: `Quý ${index + 1}`, note: `Tháng ${index * 3 + 1}–${index * 3 + 3}` }))
  const thisYear = currentVnPeriod().year
  return Array.from({ length: YEARS_SHOWN }, (_, index) => ({ period: { periodType: type, year: thisYear - YEARS_SHOWN + 1 + index }, label: String(thisYear - YEARS_SHOWN + 1 + index) }))
}

export function RevenuePeriodPicker({ value, onChange }: { value: RevenuePeriod; onChange: (period: RevenuePeriod) => void }) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(value.year)
  const type = value.periodType
  const thisYear = currentVnPeriod().year
  const current = currentPeriod(type)
  const previous = shiftPeriod(value, -1)
  const next = shiftPeriod(value, 1)
  const pick = (period: RevenuePeriod) => { setOpen(false); onChange(period) }

  const panel = <div className="rv-picker">
    {type === 'YEAR' ? null : <div className="rv-picker-head">
      <Button type="text" icon={<LeftOutlined />} aria-label="Xem năm trước" disabled={year <= REVENUE_MIN_YEAR} onClick={() => setYear(year - 1)} />
      <strong aria-live="polite">{year}</strong>
      <Button type="text" icon={<RightOutlined />} aria-label="Xem năm sau" disabled={year >= thisYear} onClick={() => setYear(year + 1)} />
    </div>}
    <div className={`rv-picker-grid is-${type.toLowerCase()}`}>
      {choices(type, year).map(choice => {
        const selected = samePeriod(choice.period, value)
        return <button type="button" key={choice.label} disabled={isFuturePeriod(choice.period)} aria-pressed={selected}
          className={(selected ? 'is-selected' : '') + (samePeriod(choice.period, current) ? ' is-current' : '')} onClick={() => pick(choice.period)}>
          {choice.label}{choice.note ? <small>{choice.note}</small> : null}
        </button>
      })}
    </div>
    <Button type="link" block disabled={samePeriod(value, current)} onClick={() => pick(current)}>Về {unitName[type]} hiện tại</Button>
  </div>

  return <div className="rv-period-control">
    <Segmented<RevenuePeriodType> aria-label="Xem theo" value={type} options={typeOptions} onChange={nextType => { setOpen(false); onChange(switchPeriodType(value, nextType)) }} />
    <div className="rv-period">
      <Button icon={<LeftOutlined />} aria-label={`${periodLabel(previous)} (kỳ trước)`} disabled={previous.year < REVENUE_MIN_YEAR} onClick={() => onChange(previous)} />
      <Popover trigger="click" placement="bottomLeft" open={open} content={panel} arrow={false}
        onOpenChange={nextOpen => { setOpen(nextOpen); if (nextOpen) setYear(value.year) }}>
        <Button className="rv-period-label" icon={<CalendarOutlined />} aria-haspopup="dialog" aria-expanded={open}>{periodLabel(value)}</Button>
      </Popover>
      <Button icon={<RightOutlined />} aria-label={`${periodLabel(next)} (kỳ sau)`} disabled={isFuturePeriod(next)} onClick={() => onChange(next)} />
    </div>
  </div>
}
