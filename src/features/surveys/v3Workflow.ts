import type { CaptureAttemptStatus, V3CaptureAttempt, V3OrderStatus, V3ServiceKind } from './v3Types'

// Luồng V3 (ContractScope.V3). Không có import lúc chạy để các test biên dịch từng file vẫn nạp được trực tiếp.

// BE SurveyOrderStatus (JSON SCREAMING_SNAKE_CASE): 10 trạng thái V3 + 2 trạng thái kết thúc dùng chung.
export const v3OrderStatusLabels: Record<V3OrderStatus, string> = {
  AWAITING_APPOINTMENT: 'Chờ chốt lịch bay',
  AWAITING_DEPOSIT: 'Chờ thanh toán cọc',
  READY_FOR_CAPTURE: 'Sẵn sàng bay',
  CAPTURING: 'Đang bay',
  AWAITING_CAPTURE_UPLOAD: 'Chờ tải dữ liệu bay',
  AWAITING_INPUT_REVIEW: 'Chờ duyệt dữ liệu đầu vào',
  AWAITING_PROCESSING: 'Chờ xử lý dữ liệu',
  PROCESSING: 'Đang xử lý và duyệt kết quả',
  AWAITING_REFLIGHT_DECISION: 'Chờ quyết định bay lại',
  AWAITING_SETTLEMENT: 'Chờ thanh toán phần còn lại',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
}
export const v3OrderStatuses = Object.keys(v3OrderStatusLabels) as V3OrderStatus[]

// Bộ lọc của Owner bind thẳng enum SurveyOrderStatus của BE, nhận tên thành viên enum (PascalCase), khác JSON trả về.
export const v3OrderStatusEnumName = (status: V3OrderStatus) =>
  status.toLowerCase().split('_').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')

// Hướng dẫn từng bước cho Manager, theo trạng thái đơn.
export const v3OrderStageNotices: Partial<Record<V3OrderStatus, { type: 'info' | 'warning'; title: string; description: string }>> = {
  AWAITING_APPOINTMENT: { type: 'info', title: 'Chờ chốt lịch bay', description: 'Đề xuất ngày bay. Owner xác nhận lịch trước khi trả cọc.' },
  AWAITING_DEPOSIT: { type: 'info', title: 'Chờ Owner thanh toán cọc', description: 'Sau khi khoản cọc được xác nhận, đơn chuyển sang bước chuẩn bị lần bay.' },
  READY_FOR_CAPTURE: { type: 'info', title: 'Sẵn sàng chuẩn bị lần bay', description: 'Chọn drone để chuẩn bị lần bay, hoàn tất checklist trước bay rồi bắt đầu bay trong ngày hẹn.' },
  CAPTURING: { type: 'info', title: 'Đang bay', description: 'Kết thúc chuyến bay khi hoàn tất, hoặc báo lỗi nếu có sự cố.' },
  AWAITING_CAPTURE_UPLOAD: { type: 'info', title: 'Chờ tải dữ liệu bay', description: 'Tải ảnh và log bay của lần bay này lên, rồi chốt bộ dữ liệu đầu vào.' },
  AWAITING_INPUT_REVIEW: { type: 'info', title: 'Chờ duyệt dữ liệu đầu vào', description: 'Kiểm tra bộ dữ liệu đã chốt trước khi đưa vào xử lý.' },
  AWAITING_PROCESSING: { type: 'info', title: 'Chờ xử lý dữ liệu', description: 'Dữ liệu đầu vào đã được duyệt. Chạy xử lý ảnh để tạo bản đồ và số trụ.' },
  PROCESSING: { type: 'info', title: 'Đang xử lý và duyệt kết quả', description: 'Hoàn tất xử lý, duyệt kết quả rồi chốt kết quả nội bộ và hóa đơn.' },
  AWAITING_REFLIGHT_DECISION: { type: 'warning', title: 'Chuyến bay lỗi, chờ quyết định bay lại', description: 'Tạo lần bay lại với drone và ngày mới, hoặc chuyển sang hủy đơn.' },
  AWAITING_SETTLEMENT: { type: 'info', title: 'Chờ Owner thanh toán phần còn lại', description: 'Hóa đơn đã chốt. Kết quả chỉ được phát hành cho Owner sau khi đủ tiền.' },
}

// BE CaptureAttemptStatus. Nhóm "đang hoạt động" khớp filter của index uq_capture_attempts_active_order: mỗi đơn tối đa một lần.
export const captureAttemptStatusLabels: Record<CaptureAttemptStatus, string> = {
  PLANNED: 'Đã chuẩn bị',
  PREFLIGHT_READY: 'Đã kiểm tra trước bay',
  IN_FLIGHT: 'Đang bay',
  AWAITING_UPLOAD: 'Chờ tải dữ liệu',
  UPLOADED: 'Đã tải dữ liệu',
  PROCESSING: 'Đang xử lý',
  ACCEPTED: 'Đã chấp nhận',
  REFLIGHT_REQUIRED: 'Cần bay lại',
  FLIGHT_FAILED: 'Bay lỗi',
  CANCELLED: 'Đã hủy',
}
export const activeCaptureAttemptStatuses: readonly CaptureAttemptStatus[] = ['PLANNED', 'PREFLIGHT_READY', 'IN_FLIGHT', 'AWAITING_UPLOAD', 'UPLOADED', 'PROCESSING']
export const isActiveCaptureAttempt = (attempt: Pick<V3CaptureAttempt, 'status'>) => activeCaptureAttemptStatuses.includes(attempt.status)
// Lần bay đang hoạt động (nếu có); BE bảo đảm không quá một, nhưng vẫn lấy lần mới nhất cho chắc.
export function activeCaptureAttempt(attempts: readonly V3CaptureAttempt[]): V3CaptureAttempt | null {
  return attempts.filter(isActiveCaptureAttempt).sort((a, b) => b.attemptIndex - a.attemptIndex)[0] ?? null
}
export const latestCaptureAttempt = (attempts: readonly V3CaptureAttempt[]) =>
  [...attempts].sort((a, b) => b.attemptIndex - a.attemptIndex)[0] ?? null

// Dịch vụ V3: MAP = chỉ bản đồ và số trụ; COMBO = bản đồ + sàng lọc bệnh. Lấy từ surveyServiceCode của đơn.
export function v3ServiceKind(serviceCode: string | null | undefined): V3ServiceKind | null {
  const code = serviceCode?.trim().toUpperCase()
  return code === 'MAP' || code === 'COMBO' ? code : null
}
export const v3ServiceLabels: Record<V3ServiceKind, string> = { MAP: 'Bản đồ và đếm trụ', COMBO: 'Bản đồ và sàng lọc bệnh' }
export const screensDisease = (kind: V3ServiceKind | null) => kind === 'COMBO'
// Chọn Manager khi Admin duyệt yêu cầu: farm mới bắt buộc (thành Manager chính); đơn V3 trên farm đã có được chọn riêng cho đơn
// (bỏ trống = Manager chính hiện tại); đơn cũ trên farm đã có không cho chọn (BE từ chối Manager khác Manager chính).
export function approvalManagerMode(requestKind: string, serviceCode: string | null | undefined): 'required' | 'optional' | 'none' {
  if (requestKind !== 'EXISTING_FARM_SURVEY') return 'required'
  return v3ServiceKind(serviceCode) ? 'optional' : 'none'
}

// G6 — lịch sử chuyến bay. Tên thao tác là hằng số CaptureAttemptAction của BE (PascalCase).
export const captureAttemptActionLabels: Record<string, string> = {
  CreateInitial: 'Chuẩn bị lần bay',
  CreateSuccessor: 'Tạo lần bay lại',
  MarkPreflightReady: 'Hoàn tất kiểm tra trước bay',
  InvalidatePreflight: 'Kiểm tra trước bay hết hiệu lực',
  StartFlight: 'Bắt đầu bay',
  RecordFlightCompleted: 'Kết thúc chuyến bay',
  RecordFlightFailed: 'Báo lỗi chuyến bay',
  MarkUploaded: 'Chốt bộ dữ liệu',
  ReopenUpload: 'Mở lại bộ dữ liệu đầu vào',
  ReopenApprovedUpload: 'Mở lại upload để thay bộ dữ liệu đã duyệt',
  StartProcessing: 'Bắt đầu xử lý',
  AcceptProcessing: 'Chấp nhận kết quả',
  RequireReflight: 'Yêu cầu bay lại',
  Cancel: 'Hủy lần bay',
}
// Lần bay có thể làm "cha" cho lần bay lại: BE (CaptureAttempt.CreateSuccessor) chỉ nhận FLIGHT_FAILED hoặc REFLIGHT_REQUIRED.
const reflightParentStatuses: readonly CaptureAttemptStatus[] = ['FLIGHT_FAILED', 'REFLIGHT_REQUIRED']
// Lần bay để bay lại: lần mới nhất của đơn, đang ở trạng thái cho phép, và đơn không còn lần bay nào đang hoạt động.
export function reflightParentAttempt(attempts: readonly V3CaptureAttempt[]): V3CaptureAttempt | null {
  if (activeCaptureAttempt(attempts)) return null
  const latest = latestCaptureAttempt(attempts)
  return latest && reflightParentStatuses.includes(latest.status) && Number.isSafeInteger(latest.version) && latest.version > 0 ? latest : null
}
export const canCreateQualityReflight = (orderStatus: string, attempts: readonly V3CaptureAttempt[]) =>
  orderStatus === 'AWAITING_REFLIGHT_DECISION' && reflightParentAttempt(attempts) !== null

export function canRejectCaptureQuality(orderStatus: string, attemptStatus: CaptureAttemptStatus) {
  return ['AWAITING_CAPTURE_UPLOAD', 'AWAITING_INPUT_REVIEW', 'AWAITING_PROCESSING', 'PROCESSING'].includes(orderStatus) &&
    ['AWAITING_UPLOAD', 'UPLOADED', 'PROCESSING'].includes(attemptStatus)
}

// Drone cho lần bay lại phải có đủ khả năng của dịch vụ đã chốt (coordinator kiểm MapsPoles → BASELINE_MAPPING,
// ScreensDisease → PLANT_HEALTH). MAP cần bản đồ; COMBO cần cả bản đồ lẫn sàng lọc bệnh.
export function droneSupportsService(capabilities: readonly string[] | null | undefined, kind: V3ServiceKind | null) {
  if (!kind) return false
  const values = new Set((capabilities ?? []).map(value => value.toUpperCase()))
  return values.has('BASELINE_MAPPING') && (kind === 'MAP' || values.has('PLANT_HEALTH'))
}

// Khóa chống gửi trùng cho thao tác ghi của coordinator V3: cùng nội dung thì giữ nguyên operationId và payloadFingerprint
// (BE trả replay), nội dung đổi thì tạo khóa mới. Fingerprint = SHA-256 hex của JSON gửi đi (64 ký tự, BE cho tối đa 128).
export type V3Operation = { payload: string; operationId: string; payloadFingerprint: string }
export async function v3OperationFor(previous: V3Operation | null, body: unknown): Promise<V3Operation> {
  const payload = JSON.stringify(body)
  if (previous?.payload === payload) return previous
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  const payloadFingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return { payload, operationId: crypto.randomUUID(), payloadFingerprint }
}

// Mã lỗi V3. Coordinator trả 409 với mã chữ hoa ở `title` (client.ts đọc thành ApiError.code); các route V3 khác trả `Module.Code`.
export const v3ErrorMessages: Record<string, string> = {
  // Chuẩn bị lần bay
  COMMERCIAL_NOT_READY: 'Đơn chưa có lịch bay đã xác nhận hoặc chưa đủ tiền cọc. Kiểm tra lịch hẹn và thanh toán cọc.',
  COMMERCIAL_SNAPSHOT_MISSING: 'Đơn thiếu thông tin giá và chính sách đã chốt lúc duyệt. Liên hệ quản trị hệ thống.',
  ACTIVE_ATTEMPT_EXISTS: 'Đơn đang có một lần bay chưa kết thúc. Tải lại để tiếp tục lần bay đó.',
  ORDER_NOT_READY: 'Đơn chưa ở bước cho phép thao tác này. Tải lại để kiểm tra trạng thái.',
  DISEASE_CAPTURE_NOT_SUPPORTED: 'Chỉ đơn COMBO có thể tạo chuyến bay bệnh riêng.',
  DISEASE_CAPTURE_MAP_REQUIRED: 'Cần duyệt nội bộ bản đồ và xác minh số trụ của chuyến bay map trước.',
  DISEASE_CAPTURE_SOURCE_INVALID: 'Máy chủ chưa xác nhận được chuyến bay map của đơn. Tải lại đơn để kiểm tra.',
  DISEASE_RESULT_ALREADY_EXISTS: 'Đơn đã có kết quả nhận diện bệnh. Mở bước duyệt kết quả để tiếp tục.',
  DRONE_REQUIRED: 'Chọn drone cho lần bay.',
  DRONE_NOT_READY: 'Drone đã chọn không hoạt động được trong khung giờ hẹn (đang bảo trì, hết hạn đăng ký hoặc trùng lịch). Chọn drone khác.',
  DRONE_CAPABILITY_MISMATCH: 'Drone đã chọn không đủ khả năng cho dịch vụ của đơn (bản đồ hoặc sàng lọc bệnh). Chọn drone khác.',
  FOLLOW_UP_BASELINE_NOT_PINNED: 'Đơn khảo sát tiếp nối chưa gắn với bản đồ nền đã phát hành. Liên hệ quản trị hệ thống.',
  CAPTURE_PREPARE_CONFLICT: 'Không thể chuẩn bị lần bay do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  // Bay
  CAPTURE_GATE_CLOSED: 'Ngoài khung giờ hẹn.',
  PREFLIGHT_OR_DRONE_NOT_READY: 'Cần hoàn tất checklist trước bay với kết quả phù hợp, và drone phải còn hoạt động.',
  FIELD_CHECKIN_POLICY_NOT_CONFIGURED: 'Hệ thống chưa cấu hình chính sách xác minh hiện trường. Liên hệ System Admin ban hành phiên bản đầu tiên.',
  FIELD_CHECKIN_REQUIRED: 'Cần hoàn tất check-in chụp ảnh hiện trường kèm vị trí GPS trên ứng dụng Mobile trước khi bắt đầu bay.',
  FIELD_CHECKIN_CHALLENGE_INVALID: 'Phiên chụp ảnh check-in đã hết hạn hoặc đã sử dụng. Hãy mở lại phiên check-in trên Mobile và chụp lại.',
  FIELD_CHECKIN_LIMIT_REACHED: 'Đã đạt số ảnh check-in tối đa cho lần bay này.',
  FARM_LOCATION_NOT_CONFIGURED: 'Nông trại chưa có ranh giới duyệt hoặc tọa độ tâm để đối chiếu check-in. Liên hệ quản trị hệ thống.',
  FIELD_CHECKIN_STAGE_UNSUPPORTED: 'Giai đoạn check-in chưa được hỗ trợ.',
  FIELD_CHECKIN_IMAGE_INVALID: 'Ảnh check-in rỗng, sai định dạng JPEG/PNG hoặc vượt dung lượng cho phép.',
  FIELD_CHECKIN_HASH_MISMATCH: 'Dữ liệu ảnh check-in bị lỗi trên đường truyền (không khớp mã SHA-256). Hãy thử gửi lại.',
  FIELD_CHECKIN_TIME_SKEW: 'Thời gian thiết bị lệch quá mức cho phép so với máy chủ. Hãy bật tự động cập nhật ngày giờ.',
  FIELD_CHECKIN_CAPTURED_BEFORE_CHALLENGE: 'Ảnh được chụp trước khi mở phiên check-in. Hãy chụp ảnh mới trực tiếp từ camera.',
  FIELD_CHECKIN_MOCK_LOCATION_REJECTED: 'Phát hiện thiết bị đang bật vị trí giả lập (Mock GPS). Hãy tắt rồi thử lại.',
  FIELD_CHECKIN_GPS_ACCURACY_TOO_LOW: 'Tín hiệu GPS quá yếu. Di chuyển ra khu vực thoáng và lấy lại vị trí.',
  FIELD_CHECKIN_OUT_OF_RANGE: 'Vị trí chụp ảnh check-in nằm ngoài bán kính cho phép so với nông trại.',
  CAPTURE_START_CONFLICT: 'Không thể bắt đầu bay do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  CAPTURE_END_CONFLICT: 'Không thể kết thúc chuyến bay do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  CAPTURE_FAILURE_CONFLICT: 'Không thể ghi nhận chuyến bay lỗi do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  FUTURE_FLIGHT_EVIDENCE: 'Thời điểm kết thúc hoặc gặp lỗi không được ở tương lai.',
  CAPTURE_IN_FLIGHT: 'Lần bay đang diễn ra. Kết thúc chuyến bay an toàn trước khi hủy đơn.',
  CAPTURE_GRAPH_NOT_FOUND: 'Không tìm thấy lần bay hoặc nhiệm vụ gắn với đơn này. Tải lại để kiểm tra.',
  CAPTURE_VERSION_CONFLICT: 'Lần bay hoặc đơn vừa được cập nhật. Tải lại và thử lại.',
  // Dữ liệu đầu vào
  CAPTURE_UPLOAD_VERSION_CONFLICT: 'Dữ liệu tải lên vừa thay đổi. Tải lại và thử lại.',
  CAPTURE_MEDIA_INCOMPLETE: 'Bộ dữ liệu chưa đầy đủ: còn ảnh chưa tải xong hoặc thiếu mã kiểm tra SHA-256.',
  CAPTURE_MEDIA_OBJECT_MISMATCH: 'Có tệp trên kho lưu trữ không khớp dung lượng hoặc mã kiểm tra đã ghi. Tải lại tệp đó.',
  CAPTURE_MANIFEST_CONFLICT: 'Bộ dữ liệu đầu vào đã được chốt với nội dung khác. Tải lại để kiểm tra.',
  CAPTURE_MANIFEST_STATE_CONFLICT: 'Bộ dữ liệu đầu vào không còn ở trạng thái cho phép thao tác này. Tải lại để kiểm tra.',
  CAPTURE_TELEMETRY_REQUIRED: 'Cần nhập telemetry Blackbox hợp lệ của lần bay trước khi chốt.',
  CAPTURE_TELEMETRY_NOT_FROZEN: 'Bộ dữ liệu đang chờ duyệt chưa có telemetry hợp lệ. Mở lại, nhập telemetry và chốt lại.',
  CAPTURE_PROCESSING_JOB_MISMATCH: 'Mã xử lý không khớp với bộ dữ liệu đã chốt. Tải lại để kiểm tra.',
  CAPTURE_MANIFEST_REOPEN_CONFLICT: 'Không thể mở lại bộ dữ liệu. Tải lại để kiểm tra trạng thái.',
  CAPTURE_DISEASE_RESULT_ALREADY_SENT: 'Kết quả nhận diện đã được gửi kiểm duyệt. Chuyến bay này không thể mở lại để thay bộ dữ liệu.',
  CAPTURE_MISSION_STATE_CONFLICT: 'Trạng thái nhiệm vụ không cho phép thao tác này. Tải lại để kiểm tra.',
  'CaptureBoundary.OrthophotoUnavailable': 'Chưa xác nhận được ảnh trực giao hiện hành hoặc lần bay đã có bản đồ nháp. Tải lại nhiệm vụ để kiểm tra.',
  CAPTURE_APPROVAL_NOT_CURRENT: 'Máy chủ chưa xác nhận bản duyệt đầu vào hiện hành của lần bay này.',
  CAPTURE_MISSION_RECOVERY_CONFLICT: 'Chưa thể khôi phục trạng thái nhiệm vụ. Tải lại để kiểm tra.',
  CAPTURE_JOB_STATE_CONFLICT: 'Job xử lý đã chuyển bước. Tải lại để kiểm tra trạng thái.',
  CAPTURE_INPUT_CONFLICT: 'Không thể duyệt dữ liệu đầu vào do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  INPUT_VERSION_CONFLICT: 'Bộ dữ liệu đầu vào hoặc lần bay đã thay đổi. Tải lại và thử lại.',
  INPUT_APPROVAL_NOT_FOUND: 'Bằng chứng duyệt dữ liệu đầu vào không thuộc đơn này.',
  // Lịch hẹn, bay lại
  APPOINTMENT_VERSION_CONFLICT: 'Lịch hẹn vừa được cập nhật. Tải lại và thử lại.',
  APPOINTMENT_WINDOW_INVALID: 'Cần chọn khung giờ hẹn hợp lệ trong tương lai.',
  DEPOSIT_NOT_SATISFIED: 'Khoản cọc ban đầu không còn đủ để bay lại. Kiểm tra thanh toán của đơn.',
  REFLIGHT_VERSION_CONFLICT: 'Lần bay trước hoặc đơn vừa được cập nhật. Tải lại và thử lại.',
  REFLIGHT_CONFLICT: 'Không thể tạo lần bay lại do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  // Hủy đơn, tiền
  ORDER_NOT_FOUND: 'Không tìm thấy đơn khảo sát.',
  OWNER_FORBIDDEN: 'Chỉ chủ đơn vị đang hoạt động mới được hủy đơn trước khi bay.',
  ADMIN_DECISION_REQUIRED: 'Đơn đã bay nên cần System Admin quyết định hủy dựa trên bằng chứng.',
  CANCELLATION_VERSION_CONFLICT: 'Đơn đã kết thúc hoặc vừa được cập nhật. Tải lại và kiểm tra.',
  CANCELLATION_CONFLICT: 'Không thể hủy đơn do dữ liệu vừa thay đổi. Tải lại và thử lại.',
  PINNED_POLICY_NOT_FOUND: 'Không tìm thấy chính sách hủy đã chốt cho đơn. Liên hệ quản trị hệ thống.',
  INVALID_RETENTION_AMOUNT: 'Số tiền giữ lại phải là số VND nguyên, không âm.',
  'Cancellation.RetentionExceedsAllowedCap': 'Số tiền giữ lại vượt mức cho phép của chính sách hủy.',
  REFUND_RECONCILIATION_HOLD: 'Tiền của đơn đang chờ System Admin đối soát nên chưa thể tiếp tục.',
  CANCELLATION_RECEIPTS_EXCEED_DEPOSIT: 'Đơn đã thu vượt tiền cọc nên không thể hủy. Hãy hoàn tất thanh toán và công bố kết quả, hoặc đối soát khoản thu vượt trước.',
  // Chung
  MANAGER_FORBIDDEN: 'Bạn không còn là Manager được phân công cho đơn này.',
  OPERATION_CONFLICT: 'Mã gửi này đã được dùng với nội dung khác. Tải lại và thử lại.',
  'CaptureAttempts.ManagerForbidden': 'Bạn không còn là Manager được phân công cho nông trại của đơn này.',
  'CaptureAttempts.Unauthorized': 'Phiên đăng nhập không hợp lệ. Hãy đăng nhập lại.',
  'CaptureAttempts.ConcurrencyConflict': 'Dữ liệu lần bay đang được cập nhật. Thử lại sau ít giây.',
  'Order.NotFound': 'Không tìm thấy đơn khảo sát V3 trong phạm vi được phân công.',
  // G7 — duyệt kết quả
  'SurveyResultReview.ManagerForbidden': 'Bạn không còn là Manager được phân công cho đơn này.',
  'SurveyResultReview.ConcurrencyConflict': 'Kết quả đang được cập nhật. Tải lại và thử lại.',
  'SurveyOrder.VersionConflict': 'Đơn vừa được cập nhật. Tải lại dữ liệu duyệt và kiểm tra trước khi gửi lại.',
  'SurveyOrder.StatusInvalid': 'Đơn không còn ở bước duyệt kết quả.',
  'Operation.Conflict': 'Mã gửi này đã được dùng với nội dung khác. Tải lại và thử lại.',
  'CaptureAttempt.NoActiveAttempt': 'Đơn không còn lần bay đang xử lý.',
  'CountSnapshot.Missing': 'Chưa có số trụ đã xác minh. Cần hoàn tất bước gửi GPS cây và duyệt bản đồ trước.',
  'CountSnapshot.NotFound': 'Chưa có số trụ đã xác minh. Cần hoàn tất bước gửi GPS cây và duyệt bản đồ trước.',
  'CountSnapshot.Stale': 'Số trụ đã được cập nhật. Tải lại dữ liệu duyệt trước khi chốt.',
  'CountSnapshot.FingerprintMismatch': 'Số trụ đã được cập nhật. Tải lại dữ liệu duyệt trước khi chốt.',
  'ComboBatch.Stale': 'Kết quả phân tích COMBO đã có bản mới. Tải lại để duyệt bản mới.',
  'ComboBatch.FingerprintMismatch': 'Kết quả phân tích COMBO đã thay đổi. Tải lại để duyệt bản mới.',
  'DetectDiseases.FrozenFilesMissing': 'Bộ dữ liệu đã duyệt của chuyến bay bệnh chưa có ảnh gốc để phân tích.',
  'DetectDiseases.ComboPolicyRequired': 'Máy chủ chưa có cấu hình model nhận diện bệnh cho COMBO.',
  'DetectDiseases.IncompleteImageCoverage': 'Chưa phân tích đủ ảnh gốc của chuyến bay. Kiểm tra kết quả xử lý ảnh trên máy chủ.',
  'ComboBatch.NotFound': 'Chưa có kết quả phân tích COMBO để duyệt.',
  'ComboReview.Stale': 'Lần duyệt trước đã thay đổi. Tải lại dữ liệu duyệt.',
  'ComboReview.ExpectedPreviousMismatch': 'Đã có lần duyệt mới hơn. Tải lại dữ liệu duyệt.',
  'ComboReview.IncompleteFindings': 'Cần quyết định cho tất cả phát hiện.',
  'ComboReview.IncompleteZones': 'Cần quyết định cho tất cả vùng bệnh.',
  'ComboReview.IncompleteBlockers': 'Cần xử lý tất cả mục chặn.',
  'ComboReview.UnresolvedBlockers': 'Còn mục chặn chưa xử lý nên chưa duyệt được kết quả.',
  'ComboReview.ExclusionReasonRequired': 'Nhập lý do cho mỗi phát hiện bị loại.',
  'ComboReview.SnapTargetInvalid': 'Chọn trụ đã xác minh thuộc bản đồ của đơn này.',
  'ComboReview.SnapEvidenceRequired': 'Nhập lý do và dùng ảnh minh chứng của chính phát hiện cần gắn trụ.',
  'ComboReview.SnapCountSnapshotMismatch': 'Danh sách trụ đã xác minh vừa thay đổi. Tải lại để chọn trụ.',
  'ComboReview.ZoneReasonRequired': 'Nhập lý do cho mỗi vùng bị từ chối.',
  'ComboReview.BlockerReasonRequired': 'Nhập giải trình cho mỗi mục chặn đã xử lý.',
  'ComboReview.EvidenceRequired': 'Thiếu ảnh bằng chứng cho quyết định loại / từ chối / xử lý mục chặn.',
  'ComboReview.GuidanceSelectionRequired': 'Chọn hướng dẫn xử lý cho mỗi vùng được duyệt.',
  'ComboReview.ZoneMemberNotAccepted': 'Vùng được duyệt có phát hiện đã bị loại.',
  'ComboReview.OutOfBoundaryCannotAccept': 'Phát hiện nằm ngoài ranh giới nông trại không được chấp nhận.',
  'ComboReview.InvalidBlockerExclusion': 'Mục chặn được loại thì phát hiện liên quan cũng phải bị loại.',
  'ComboReview.NegativeConfirmationRequired': 'Cần xác nhận "Không ghi nhận nghi bệnh" khi không chấp nhận phát hiện nào.',
  'ComboReview.NegativeEvidenceRequired': 'Nhập bằng chứng cho kết luận không ghi nhận nghi bệnh.',
  'ComboReview.InsufficientCoverageProof': 'Ảnh đầu vào chưa được phân tích đủ nên chưa thể kết luận không có nghi bệnh.',
  'ComboReview.NotApproved': 'Lần duyệt COMBO gần nhất chưa được duyệt.',
  'ComboReview.Missing': 'Cần duyệt kết quả COMBO trước khi chốt.',
  'ComboJob.IncompleteCoverage': 'Lần phân tích chưa phủ hết ảnh đầu vào.',
  'FreezeResult.AlreadyFrozen': 'Kết quả đã được chốt nội bộ.',
  'FreezeResult.ComboTokensRequired': 'Thiếu thông tin lần duyệt COMBO. Tải lại dữ liệu duyệt.',
  'FreezeResult.ComboTokensInvalidForMap': 'Đơn MAP không có phần duyệt COMBO.',
  'FreezeResult.NegativeConfirmationRequired': 'Cần xác nhận kết luận không ghi nhận nghi bệnh trước khi chốt.',
  ACTIVE_CAPTURE_IN_FLIGHT: 'Không thể kết thúc phân công khi nông trại đang có lần bay chưa hạ cánh.',
  // Wave 4 — Manager nhận/từ chối đơn, BUSY/AVAILABLE & Checkout
  MANAGER_ACCEPTANCE_REQUIRED: 'Bạn cần bấm "Nhận đơn" trước khi đề xuất lịch bay hoặc thao tác tiếp trên đơn này.',
  MANAGER_NOT_AVAILABLE_FOR_ASSIGNMENT: 'Manager đã chọn hiện không sẵn sàng nhận đơn mới (đang bận, chưa sẵn sàng hoặc bị đình chỉ).',
  MANAGER_ASSIGNMENT_ALREADY_ACCEPTED: 'Đơn này đã được nhận trước đó. Tải lại để xem trạng thái mới nhất.',
  MANAGER_CANNOT_DECLINE_AFTER_ACCEPT: 'Không thể từ chối đơn sau khi đã xác nhận nhận đơn.',
  MANAGER_DECLINE_BLOCKED_BY_FLIGHT_WORKFLOW: 'Đơn đã phát sinh lịch bay hoặc lần bay nên không thể từ chối.',
  MANAGER_CHECKOUT_NOT_ELIGIBLE: 'Đơn chưa hoàn tất bay và chốt bộ dữ liệu đầu vào (hoặc còn chuyến bay đang mở) nên chưa thể checkout.',
  MANAGER_HAS_ACTIVE_UNCHECKED_OUT_ORDER: 'Manager đang giữ đơn chưa checkout nên không thể chuyển thủ công sang Sẵn sàng.',
  ORDER_VERSION_CONFLICT: 'Dữ liệu đơn vừa được cập nhật. Tải lại trang trước khi thao tác tiếp.',
  // Wave 5 — Chính sách hạn bay, quá hạn & minh chứng MinIO
  MANAGER_FLIGHT_DEADLINE_POLICY_NOT_CONFIGURED: 'Hệ thống chưa cấu hình chính sách hạn hoàn thành lịch bay cho Manager. System Admin cần ban hành chính sách trước khi duyệt hoặc giao đơn.',
  MANAGER_FLIGHT_DEADLINE_OVERRIDE_NOT_ALLOWED: 'Chính sách hạn bay hiện hành không cho phép ghi đè số ngày theo từng đơn.',
  MANAGER_FLIGHT_DEADLINE_DAYS_OUT_OF_RANGE: 'Số ngày hạn bay nằm ngoài khoảng cho phép của chính sách hiện hành.',
  MANAGER_FLIGHT_DEADLINE_CHANGE_REQUIRES_EXTENSION: 'Không thể đổi trực tiếp hạn bay khi giữ nguyên Manager hiện tại. Hãy dùng luồng duyệt yêu cầu gia hạn.',
  MANAGER_FLIGHT_DEADLINE_EXCEEDED: 'Lịch bay vượt quá hạn hoàn thành hiện tại của đơn. Cần gửi yêu cầu gia hạn kèm minh chứng và được System Admin phê duyệt trước.',
  MANAGER_DEADLINE_OVERRUN_EVIDENCE_REQUIRED: 'Đơn đã quá hạn bay. Cần tải minh chứng và gửi giải trình quá hạn trước khi bấm Checkout.',
  MANAGER_ORDER_NOT_OVERDUE: 'Đơn chưa quá hạn hoàn thành lịch bay nên chưa thể gửi giải trình quá hạn.',
  MANAGER_DEADLINE_EVIDENCE_INVALID: 'Tệp minh chứng không hợp lệ (chỉ nhận PNG, JPEG, PDF tối đa 5 MB thuộc đúng đơn này).',
  DEADLINE_OVERRUN_ALREADY_DECIDED: 'Hồ sơ gia hạn / quá hạn này đã được System Admin quyết định trước đó.',
}
export const v3ErrorMessage = (code: string | undefined) => code ? v3ErrorMessages[code] : undefined
