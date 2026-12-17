import type {
  DecideManagerDeadlineOverrunBody,
  ManagerDeadlineOverrunKind,
  ManagerDeadlineOverrunReasonCode,
  PublishManagerFlightDeadlinePolicyBody,
  SubmitManagerDeadlineOverrunBody,
} from './managerDeadlineTypes'

// Không có import lúc chạy để các test biên dịch từng file vẫn nạp được trực tiếp.

// Chuẩn hóa cả PascalCase ("CheckedOut", "Busy") lẫn SNAKE_CASE_UPPER ("CHECKED_OUT", "BUSY") về SNAKE_CASE_UPPER.
export function normalizeEnumCode(value: string | null | undefined): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (trimmed.includes('_') || trimmed === trimmed.toUpperCase()) return trimmed.toUpperCase()
  return trimmed.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()
}

export const assignmentStatusLabels: Record<string, string> = {
  ASSIGNED: 'Chờ nhận đơn',
  ACCEPTED: 'Đã nhận đơn',
  REJECTED: 'Đã từ chối',
  CHECKED_OUT: 'Đã giải phóng lịch',
  REASSIGNED: 'Đã chuyển người phụ trách',
  CANCELLED: 'Đã hủy',
}

export const assignmentStatusColors: Record<string, string> = {
  ASSIGNED: 'gold',
  ACCEPTED: 'blue',
  REJECTED: 'red',
  CHECKED_OUT: 'green',
  REASSIGNED: 'default',
  CANCELLED: 'default',
}

export const availabilityStatusLabels: Record<string, string> = {
  AVAILABLE: 'Sẵn sàng',
  BUSY: 'Đang bận',
  UNAVAILABLE: 'Chưa sẵn sàng',
}

export const availabilityStatusColors: Record<string, string> = {
  AVAILABLE: 'green',
  BUSY: 'gold',
  UNAVAILABLE: 'default',
}

export const profileStatusLabels: Record<string, string> = {
  ACTIVE: 'Hoạt động',
  SUSPENDED: 'Đình chỉ',
}

export const assignmentBlockReasonLabels: Record<string, string> = {
  PROFILE_SUSPENDED: 'Hồ sơ Manager đang bị đình chỉ',
  PROFILE_UNAVAILABLE: 'Manager đang ở trạng thái chưa sẵn sàng',
  BUSY_WITH_ACTIVE_ORDER_WITHIN_DEADLINE: 'Đang bận xử lý đơn hiện tại (trong hạn)',
  BUSY_WITH_OVERDUE_ORDER_PENDING_CHECKOUT: 'Đang bận với đơn quá hạn chưa checkout',
}

export const checkoutBlockReasonLabels: Record<string, string> = {
  MANAGER_ACCEPTANCE_REQUIRED: 'Cần bấm Nhận đơn trước khi thực hiện các bước tiếp theo',
  CAPTURE_IN_FLIGHT: 'Đang có chuyến bay chưa hạ cánh',
  ORDER_NOT_IN_POST_FLIGHT_STAGE: 'Đơn chưa hoàn tất bay và chốt bộ dữ liệu đầu vào',
  MANAGER_DEADLINE_OVERRUN_EVIDENCE_REQUIRED: 'Đơn đã quá hạn — cần gửi giải trình quá hạn kèm minh chứng trước khi giải phóng lịch',
}

export const overrunKindLabels: Record<ManagerDeadlineOverrunKind, string> = {
  EXTENSION_REQUEST: 'Xin gia hạn hạn bay',
  OVERRUN_EXPLANATION: 'Giải trình quá hạn bay',
}

export const overrunReviewStatusLabels: Record<string, string> = {
  PENDING_ADMIN_REVIEW: 'Chờ quản trị viên xem xét',
  APPROVED: 'Đã chấp thuận',
  REJECTED: 'Đã từ chối / Ghi nhận vi phạm hạn',
}

export const overrunReviewStatusColors: Record<string, string> = {
  PENDING_ADMIN_REVIEW: 'gold',
  APPROVED: 'green',
  REJECTED: 'red',
}

export const overrunReasonCodeLabels: Record<ManagerDeadlineOverrunReasonCode, string> = {
  WEATHER_ADVERSE: 'Thời tiết bất lợi (mưa lớn, gió mạnh)',
  CUSTOMER_RESCHEDULE: 'Khách hàng yêu cầu đổi lịch',
  EQUIPMENT_INCIDENT: 'Sự cố thiết bị / drone',
  AIRSPACE_RESTRICTION: 'Hạn chế vùng bay / cấp phép bay',
  SITE_ACCESS_BLOCKED: 'Không thể tiếp cận khu vực vườn',
  OTHER_VERIFIED: 'Lý do chính đáng khác (có minh chứng)',
}

export const overrunReasonCodes = Object.keys(overrunReasonCodeLabels) as ManagerDeadlineOverrunReasonCode[]

export const MAX_OVERRUN_EVIDENCE_BYTES = 5 * 1024 * 1024
const allowedEvidenceTypes = new Set(['image/png', 'image/jpeg', 'application/pdf'])
const allowedEvidenceExtensions = ['.png', '.jpg', '.jpeg', '.pdf']

export function validateOverrunEvidenceFile(file: { name: string; type: string; size: number }): string | null {
  if (!file || file.size <= 0) return 'Tệp minh chứng trống. Hãy chọn tệp khác.'
  if (file.size > MAX_OVERRUN_EVIDENCE_BYTES) return 'Tệp minh chứng vượt quá giới hạn 5 MB.'
  const lowerName = file.name.toLowerCase()
  const extOk = allowedEvidenceExtensions.some(ext => lowerName.endsWith(ext))
  const typeOk = !file.type || allowedEvidenceTypes.has(file.type.toLowerCase())
  if (!extOk || !typeOk) return 'Chỉ chấp nhận tệp ảnh PNG, JPEG hoặc tài liệu PDF (tối đa 5 MB).'
  return null
}

export function validateDeadlinePolicyBody(body: PublishManagerFlightDeadlinePolicyBody): string | null {
  if (!Number.isInteger(body.minAllowedDeadlineDays) || body.minAllowedDeadlineDays < 1 || body.minAllowedDeadlineDays > 90) {
    return 'Số ngày tối thiểu phải là số nguyên từ 1 đến 90.'
  }
  if (!Number.isInteger(body.maxAllowedDeadlineDays) || body.maxAllowedDeadlineDays < body.minAllowedDeadlineDays || body.maxAllowedDeadlineDays > 180) {
    return 'Số ngày tối đa phải là số nguyên từ mức tối thiểu đến 180.'
  }
  const maxDefault = Math.min(body.maxAllowedDeadlineDays, 90)
  if (!Number.isInteger(body.defaultDeadlineDays) || body.defaultDeadlineDays < body.minAllowedDeadlineDays || body.defaultDeadlineDays > maxDefault) {
    return `Số ngày mặc định phải nằm trong khoảng ${body.minAllowedDeadlineDays} đến ${maxDefault} ngày.`
  }
  if (!body.timeZoneId.trim() || body.timeZoneId.trim().length > 100) {
    return 'Nhập múi giờ hợp lệ (ví dụ: Asia/Ho_Chi_Minh).'
  }
  if (!body.reasonCode.trim() || body.reasonCode.trim().length > 100) {
    return 'Nhập mã lý do ban hành (1 đến 100 ký tự).'
  }
  if (body.evidenceReference && body.evidenceReference.trim().length > 500) {
    return 'Tham chiếu minh chứng tối đa 500 ký tự.'
  }
  return null
}

export function validateSubmitOverrunBody(body: SubmitManagerDeadlineOverrunBody): string | null {
  if (body.kind !== 'EXTENSION_REQUEST' && body.kind !== 'OVERRUN_EXPLANATION') {
    return 'Chọn loại hồ sơ (Xin gia hạn hoặc Giải trình quá hạn).'
  }
  if (!overrunReasonCodes.includes(body.reasonCode)) {
    return 'Chọn mã lý do hợp lệ.'
  }
  const desc = body.reasonDescription.trim()
  if (desc.length < 10 || desc.length > 1000) {
    return 'Mô tả lý do cần từ 10 đến 1000 ký tự.'
  }
  const summary = body.evidenceSummary.trim()
  if (summary.length < 5 || summary.length > 300) {
    return 'Tóm tắt minh chứng cần từ 5 đến 300 ký tự.'
  }
  if (!body.evidenceReference.trim()) {
    return 'Cần tải tệp minh chứng lên trước khi gửi.'
  }
  if (body.kind === 'EXTENSION_REQUEST') {
    if (body.requestedExtensionDays == null || !Number.isInteger(body.requestedExtensionDays) || body.requestedExtensionDays < 1 || body.requestedExtensionDays > 90) {
      return 'Số ngày xin gia hạn phải là số nguyên từ 1 đến 90.'
    }
  }
  return null
}

export function validateDecideOverrunBody(body: DecideManagerDeadlineOverrunBody, kind: ManagerDeadlineOverrunKind): string | null {
  const note = body.reviewNote.trim()
  if (!note || note.length > 500) {
    return 'Nhập ghi chú quyết định từ 1 đến 500 ký tự.'
  }
  if (body.approved && kind === 'EXTENSION_REQUEST' && body.approvedExtensionDays != null) {
    if (!Number.isInteger(body.approvedExtensionDays) || body.approvedExtensionDays < 1 || body.approvedExtensionDays > 180) {
      return 'Số ngày duyệt gia hạn phải là số nguyên từ 1 đến 180.'
    }
  }
  return null
}

export function formatOverdueDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'Trong hạn'
  const days = Math.floor(minutes / (24 * 60))
  const hours = Math.floor((minutes % (24 * 60)) / 60)
  const mins = Math.floor(minutes % 60)
  if (days > 0) return `Quá hạn ${days} ngày ${hours} giờ`
  if (hours > 0) return `Quá hạn ${hours} giờ ${mins} phút`
  return `Quá hạn ${mins} phút`
}

export const assignmentStatusLabel = (status: string | null | undefined) => {
  const key = normalizeEnumCode(status)
  return assignmentStatusLabels[key] ?? (status || '—')
}

export const availabilityLabel = (status: string | null | undefined) => {
  const key = normalizeEnumCode(status)
  return availabilityStatusLabels[key] ?? (status || '—')
}

export const availabilityColor = (status: string | null | undefined) =>
  availabilityStatusColors[normalizeEnumCode(status)] ?? 'default'

export const assignmentColor = (status: string | null | undefined) =>
  assignmentStatusColors[normalizeEnumCode(status)] ?? 'default'
