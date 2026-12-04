import { Table, Tag } from 'antd'
import { attemptStatusView, flightTypeLabel } from './flightLabels'
import type { OwnerSurveyFlight } from './ownerOrderTypes'
import { SurveyMutationError } from './SurveyMutationError'
import { splitDateTime } from './workflow'

// Ngày bắt đầu bay kèm khung giờ bắt đầu – kết thúc; nếu kết thúc khác ngày thì ghi rõ cả ngày đó.
function flightTimeCell(startedAt: string, endedAt: string | null) {
  const start = splitDateTime(startedAt)
  if (!endedAt) return <>{start.date}<div className="form-hint">{start.time}</div></>
  const end = splitDateTime(endedAt)
  return <>{start.date}<div className="form-hint">{start.time} – {end.date === start.date ? end.time : `${end.time} ${end.date}`}</div></>
}

// Các lần bay của đơn (Chủ vườn: GET .../flights; Admin: flights[] trong chi tiết đơn). Lượt bay lại luôn miễn phí trong V3.
export function OrderFlightsPanel({ flights, loading = false, error = null, flightCount, completedFlightCount }: {
  flights: OwnerSurveyFlight[] | undefined; loading?: boolean; error?: Error | null; flightCount?: number; completedFlightCount?: number
}) {
  const summary = flightCount == null ? null : `${flightCount} lượt đã bay · ${completedFlightCount ?? 0} lượt đạt`
  return <section className="resource-panel workflow-section">
    <div className="resource-panel-heading"><div><strong>Các lần bay của đơn</strong><span>{summary ?? 'Theo thứ tự thực hiện'}</span></div></div>
    {error ? <SurveyMutationError error={error} /> : <Table<OwnerSurveyFlight> className="owner-flights-table" rowKey="captureAttemptId" size="small" loading={loading}
      dataSource={[...(flights ?? [])].sort((a, b) => a.attemptIndex - b.attemptIndex)} pagination={false} scroll={{ x: 640 }} locale={{ emptyText: 'Chưa có lượt bay nào.' }} columns={[
        { title: 'Lượt', width: 70, render: (_, flight) => `#${flight.attemptIndex}` },
        { title: 'Loại bay', render: (_, flight) => <>{flightTypeLabel(flight)}{flight.isFreeReflight ? <Tag color="green" className="flight-free-tag">Miễn phí</Tag> : null}</> },
        { title: 'Trạng thái', width: 200, render: (_, flight) => { const view = attemptStatusView(flight.status); return <Tag color={view.color}>{view.label}</Tag> } },
        { title: 'Thời gian', width: 230, render: (_, flight) => flight.startedAt
          ? flightTimeCell(flight.startedAt, flight.endedAt)
          : <span className="form-hint">Chưa bắt đầu</span> },
      ]} />}
  </section>
}
