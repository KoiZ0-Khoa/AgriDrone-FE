import { Alert } from 'antd'
import { ApiError } from '../../api/client'
import { workflowError } from './workflow'

export const mutationNeedsReload = (error: Error | null) => error instanceof ApiError && [401, 403, 404, 409].includes(error.status)
export function SurveyMutationError({ error }: { error: Error | null }) {
  if (!error) return null
  const title = workflowError(error)
  const reload = mutationNeedsReload(error) ? <p>Đóng biểu mẫu và tải lại dữ liệu trước khi tiếp tục.</p> : null
  // Lỗi đã có câu tiếng Việt: chỉ hiện câu đó, không lộ câu gốc, mã lỗi và mã tra cứu của BE.
  if (error instanceof ApiError && title !== error.message) return <Alert className="workflow-notice" showIcon type="error" title={title} description={reload ?? undefined} />
  return <Alert className="workflow-notice" showIcon type="error" title={title} description={error instanceof ApiError ? <><p>{error.message}</p><p>Mã lỗi: <code>{error.code ?? `HTTP ${error.status}`}</code></p>{error.traceId ? <p>Mã tra cứu: <code>{error.traceId}</code></p> : null}{reload}</> : error.message} />
}
