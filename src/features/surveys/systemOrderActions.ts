import { ApiError } from '../../api/client'
import { text, type Action } from '../../management/actions'
import type { AdminCancellationBody, SystemOrder } from './systemOrderTypes'
import { decideOrderCancellation } from './v3Api'
import { v3OperationFor, v3ServiceKind, type V3Operation } from './v3Workflow'
import { workflowError } from './workflow'

const cancellationStatuses = new Set([
  'AWAITING_APPOINTMENT', 'AWAITING_DEPOSIT', 'READY_FOR_CAPTURE', 'AWAITING_CAPTURE_UPLOAD',
  'AWAITING_INPUT_REVIEW', 'AWAITING_PROCESSING', 'PROCESSING', 'AWAITING_REFLIGHT_DECISION', 'AWAITING_SETTLEMENT',
])

export const canCancelSystemOrder = (order: SystemOrder) =>
  v3ServiceKind(order.serviceCode) !== null && cancellationStatuses.has(order.status)
  && Number.isInteger(order.orderVersion) && order.orderVersion > 0 && order.orderVersion <= 4_294_967_295

// Mã lý do lưu vào reasonCode của quyết định hủy (BE nhận chuỗi tự do); decisionKind luôn là CUSTOMER_VIOLATION.
export const customerViolationReasons = [
  { label: 'Khách hàng vi phạm điều khoản dịch vụ', value: 'CUSTOMER_TERMS_VIOLATION' },
  { label: 'Khách hàng không hợp tác / không cho tiếp cận vườn', value: 'CUSTOMER_NO_ACCESS' },
  { label: 'Vi phạm khác của khách hàng', value: 'CUSTOMER_OTHER_VIOLATION' },
] as const

export function systemOrderCancellationAction(token: string, requesterId: string, order: SystemOrder): Action {
  let operation: V3Operation | null = null
  return {
    title: `Hủy đơn khảo sát · ${order.farmName}`,
    description: 'Đơn sẽ chuyển sang Đã hủy. Tiền cọc đã thu (nếu có) sẽ được giữ lại và không hoàn tiền. Nếu cần đổi ngày bay do lỗi vận hành, hãy dùng chức năng dời lịch hẹn.',
    danger: true,
    fields: [
      { key: 'violation', label: 'Vi phạm của khách hàng', kind: 'select', options: customerViolationReasons.map(reason => ({ ...reason })) },
      { key: 'reason', label: 'Mô tả vi phạm', kind: 'multiline', max: 500 },
    ],
    run: async values => {
      if (!canCancelSystemOrder(order)) throw new Error('Trạng thái đơn chưa cho phép hủy. Hãy tải lại và kiểm tra.')
      const reasonCode = text(values, 'violation')
      if (!customerViolationReasons.some(reason => reason.value === reasonCode)) throw new Error('Hãy chọn vi phạm của khách hàng.')
      const body = {
        requesterId,
        decisionKind: 'CUSTOMER_VIOLATION' as const,
        requestedRetentionAmount: 0,
        reasonCode,
        reasonDescription: text(values, 'reason'),
        expectedOrderVersion: order.orderVersion,
      } satisfies Omit<AdminCancellationBody, 'operationId' | 'payloadFingerprint'>
      operation = await v3OperationFor(operation, body)
      try {
        return await decideOrderCancellation(token, order.surveyOrderId, {
          ...body, operationId: operation.operationId, payloadFingerprint: operation.payloadFingerprint,
        })
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        throw new ApiError(error.status, workflowError(error), error.code, error.traceId, error.validationErrors)
      }
    },
    success: 'Đã hủy đơn khảo sát',
  }
}
