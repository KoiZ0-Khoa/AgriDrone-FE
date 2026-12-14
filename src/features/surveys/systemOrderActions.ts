import { ApiError } from '../../api/client'
import { text, type Action } from '../../management/actions'
import type { AdminCancellationBody, SystemOrder } from './systemOrderTypes'
import { decideOrderCancellation } from './v3Api'
import { v3OperationFor, v3ServiceKind, type V3Operation } from './v3Workflow'
import { workflowError } from './workflow'
import { cancellationPreview, cancellationPreviewText, cancellationResultText } from './pricingWorkflow'

const cancellationStatuses = new Set([
  'AWAITING_APPOINTMENT', 'AWAITING_DEPOSIT', 'READY_FOR_CAPTURE', 'AWAITING_CAPTURE_UPLOAD',
  'AWAITING_INPUT_REVIEW', 'AWAITING_PROCESSING', 'PROCESSING', 'AWAITING_REFLIGHT_DECISION', 'AWAITING_SETTLEMENT',
])

export const canCancelSystemOrder = (order: SystemOrder) =>
  v3ServiceKind(order.serviceCode) !== null && cancellationStatuses.has(order.status)
  && Number.isInteger(order.orderVersion) && order.orderVersion > 0 && order.orderVersion <= 4_294_967_295

// Lý do hủy của Admin. reasonCode là chuỗi tự do ở BE; mỗi lý do gắn với một decisionKind.
// - CUSTOMER_VIOLATION: khách vi phạm, giữ toàn bộ cọc đã thu, không hoàn.
// - SERVICE_FAILURE: sự cố phía AgriDrone không thể hoàn thành dịch vụ, hoàn 100% số đã thu.
// Thời tiết xấu / sự cố tạm thời: dời lịch hẹn, không hủy. CUSTOMER_BEFORE_CAPTURE chỉ đi qua route của Owner.
export const customerViolationReasons = [
  { label: 'Khách hàng vi phạm điều khoản dịch vụ', value: 'CUSTOMER_TERMS_VIOLATION' },
  { label: 'Khách hàng không hợp tác / không cho tiếp cận vườn', value: 'CUSTOMER_NO_ACCESS' },
  { label: 'Vi phạm khác của khách hàng', value: 'CUSTOMER_OTHER_VIOLATION' },
] as const
export const serviceFailureReason = { label: 'Lỗi phía AgriDrone · hoàn toàn bộ', value: 'AGRIDRONE_SERVICE_FAILURE' } as const
export const adminCancellationCauses = [
  ...customerViolationReasons.map(reason => ({ label: `Khách vi phạm · ${reason.label}`, value: reason.value, kind: 'CUSTOMER_VIOLATION' as const })),
  { ...serviceFailureReason, kind: 'SERVICE_FAILURE' as const },
]

export function systemOrderCancellationAction(token: string, requesterId: string, order: SystemOrder): Action {
  let operation: V3Operation | null = null
  let successText = 'Đã hủy đơn khảo sát'
  const currency = order.currency ?? 'VND'
  const violation = cancellationPreview('CUSTOMER_VIOLATION', order)
  const failure = cancellationPreview('SERVICE_FAILURE', order)
  const known = order.depositAmount != null
  return {
    title: `Hủy đơn khảo sát · ${order.farmName}`,
    description: 'Đơn sẽ chuyển sang Đã hủy. '
      + 'Khách vi phạm: tiền cọc đã thu (nếu có) sẽ được giữ lại và không hoàn tiền.' + (known ? ' ' + cancellationPreviewText(violation, currency) : '') + ' '
      + 'Lỗi phía AgriDrone không thể hoàn thành dịch vụ: hoàn toàn bộ số đã thu và tạo lệnh hoàn cho khách.' + (known && !failure.blocked && failure.refund > 0 ? ' ' + cancellationPreviewText(failure, currency) : '') + ' '
      + 'Thời tiết xấu hoặc sự cố tạm thời: dùng chức năng dời lịch hẹn, không hủy đơn.',
    danger: true,
    fields: [
      { key: 'cause', label: 'Loại hủy', kind: 'select', options: adminCancellationCauses.map(({ label, value }) => ({ label, value })) },
      { key: 'reason', label: 'Lý do hủy', kind: 'multiline', max: 500, placeholder: 'Mô tả vi phạm của khách hoặc sự cố phía AgriDrone' },
    ],
    run: async values => {
      if (!canCancelSystemOrder(order)) throw new Error('Trạng thái đơn chưa cho phép hủy. Hãy tải lại và kiểm tra.')
      const reasonCode = text(values, 'cause')
      const cause = adminCancellationCauses.find(item => item.value === reasonCode)
      if (!cause) throw new Error('Hãy chọn loại hủy.')
      const reasonDescription = text(values, 'reason')
      if (!reasonDescription) throw new Error('Vui lòng nhập lý do hủy.')
      const body = {
        requesterId,
        decisionKind: cause.kind,
        requestedRetentionAmount: 0,
        reasonCode,
        reasonDescription,
        expectedOrderVersion: order.orderVersion,
      } satisfies Omit<AdminCancellationBody, 'operationId' | 'payloadFingerprint'>
      operation = await v3OperationFor(operation, body)
      try {
        const result = await decideOrderCancellation(token, order.surveyOrderId, {
          ...body, operationId: operation.operationId, payloadFingerprint: operation.payloadFingerprint,
        })
        successText = cancellationResultText(result, currency)
          + ((result.refundAmount ?? 0) > 0 ? ' Chuyển khoản cho khách rồi ghi nhận ở mục "Hoàn tiền sau hủy đơn".' : '')
        return result
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        throw new ApiError(error.status, workflowError(error), error.code, error.traceId, error.validationErrors)
      }
    },
    get success() { return successText },
  }
}
