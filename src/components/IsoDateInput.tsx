import { DatePicker } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import 'dayjs/locale/vi'

dayjs.locale('vi')

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function parseIsoDate(value?: string | null): Dayjs | null {
  const text = value?.trim()
  if (!text || !ISO_DATE_PATTERN.test(text)) return null
  const parsed = dayjs(`${text}T00:00:00`)
  return parsed.isValid() ? parsed : null
}

type Props = {
  id?: string
  value?: string
  onChange?: (value: string) => void
  min?: string
  disabled?: boolean
  allowClear?: boolean
  placeholder?: string
  'aria-label'?: string
}

/** DatePicker hiển thị chuẩn Việt Nam DD/MM/YYYY nhưng vẫn giữ giá trị form dạng YYYY-MM-DD cho API. */
export function IsoDateInput({
  id,
  value,
  onChange,
  min,
  disabled,
  allowClear = true,
  placeholder = 'dd/mm/yyyy',
  'aria-label': ariaLabel,
}: Props) {
  const minDate = parseIsoDate(min)
  return (
    <DatePicker
      id={id}
      format="DD/MM/YYYY"
      placeholder={placeholder}
      aria-label={ariaLabel}
      style={{ width: '100%' }}
      value={parseIsoDate(value)}
      disabled={disabled}
      allowClear={allowClear}
      disabledDate={minDate ? current => current.isBefore(minDate, 'day') : undefined}
      onChange={next => { onChange?.(next ? next.format('YYYY-MM-DD') : '') }}
    />
  )
}
