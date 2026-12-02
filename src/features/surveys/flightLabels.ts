// Nhãn tiếng Việt cho loại khảo sát, loại bay và trạng thái lượt bay (BE caf5003, tài liệu bàn giao mục 3).
import type { CaptureAttemptStatusCode, OwnerAppointment, OwnerSurveyFlight } from './ownerOrderTypes'

export const requestKindLabels: Record<string, string> = { FIRST: 'Khảo sát lần đầu', FOLLOW_UP: 'Khảo sát định kỳ' }

const baseFlightLabels: Record<string, string> = { MAP: 'Bản đồ', DISEASE_CAPTURE: 'Sàng lọc bệnh' }

export function flightTypeLabel(flight: Pick<OwnerSurveyFlight, 'flightType' | 'baseFlightType' | 'reflightTriggerStatus'>) {
  if (flight.flightType === 'MAP') return 'Bay lập bản đồ'
  if (flight.flightType === 'DISEASE_CAPTURE') return 'Bay sàng lọc bệnh'
  const reason = flight.reflightTriggerStatus === 'FLIGHT_FAILED' ? 'Bay lại do sự cố bay' : 'Bay lại chất lượng'
  const branch = baseFlightLabels[flight.baseFlightType]
  return branch ? `${reason} · ${branch}` : reason
}

export const captureAttemptStatus: Record<CaptureAttemptStatusCode, { label: string; color: string }> = {
  PLANNED: { label: 'Đã lên kế hoạch', color: 'default' },
  PREFLIGHT_READY: { label: 'Sẵn sàng bay', color: 'processing' },
  IN_FLIGHT: { label: 'Đang bay khảo sát', color: 'processing' },
  AWAITING_UPLOAD: { label: 'Chờ tải ảnh lên', color: 'processing' },
  UPLOADED: { label: 'Đã tải ảnh lên', color: 'processing' },
  PROCESSING: { label: 'Đang xử lý ảnh', color: 'processing' },
  ACCEPTED: { label: 'Hoàn tất (Đạt)', color: 'success' },
  REFLIGHT_REQUIRED: { label: 'Cần bay lại (Chất lượng)', color: 'warning' },
  FLIGHT_FAILED: { label: 'Sự cố chuyến bay', color: 'error' },
  CANCELLED: { label: 'Đã hủy lượt bay', color: 'default' },
}
export const attemptStatusView = (status: string) => captureAttemptStatus[status as CaptureAttemptStatusCode] ?? { label: status, color: 'default' }

// Tiêu đề khối lịch bay theo flightType; phản hồi chưa có flightType thì dựa vào purpose như trước.
export function appointmentTitle(appointment: Pick<OwnerAppointment, 'purpose' | 'flightType'> | null) {
  if (appointment?.flightType === 'MAP') return 'Lịch bay lập bản đồ'
  if (appointment?.flightType === 'DISEASE_CAPTURE') return 'Lịch bay sàng lọc bệnh'
  if (appointment?.flightType === 'REFLIGHT') return 'Lịch bay lại'
  return appointment?.purpose === 'DISEASE_CAPTURE' ? 'Lịch bay bệnh' : 'Lịch bay'
}
