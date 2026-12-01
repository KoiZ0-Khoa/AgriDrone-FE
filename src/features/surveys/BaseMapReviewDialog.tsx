import { FormSubmit } from '../../components/FormSubmit'
import { readableCode } from '../../components/RecordReference'
import { Alert, Form, Input, InputNumber, Modal, Select } from 'antd'
import { useMutation } from '@tanstack/react-query'
import { lazy, Suspense, useRef } from 'react'
import { reviewMappingBatch, reviewMappingCandidate } from './baseMapApi'
import type { BaseMapDraft, ReviewDecision } from './baseMapTypes'
import { batchReviewBody, candidateReviewBody, decisionLabels, draftFingerprint, editableDraft, isFollowUpDraft, matchThresholdM, reviewMapPosition, stateToken, suggestedReview, suggestionGroup, suggestionText, type ReviewValues, type SubmittedReview } from './baseMapWorkflow'
import { ExistingPlantPicker } from './ExistingPlantPicker'
import { mutationNeedsReload, SurveyMutationError } from './SurveyMutationError'

const DraftCandidatePositionMap = lazy(() => import('./DraftCandidatePositionMap'))

// decision: quyết định chọn sẵn khi duyệt theo nhóm gợi ý (Version 2+).
export type ReviewSelection = { snapshot: BaseMapDraft; candidateIds: string[]; batch: boolean; decision?: 'CreateNew' | 'MatchExisting' | 'Reject' }
export function BaseMapReviewDialog({ token, selection, current, disabled, close, done }: { token: string; selection: ReviewSelection; current: BaseMapDraft; disabled: boolean; close: (reload: boolean) => void; done: (reviews: SubmittedReview[]) => Promise<void> }) {
  const [form] = Form.useForm<ReviewValues>()
  const decision = Form.useWatch('decision', form)
  const latitude = Form.useWatch('latitude', form), longitude = Form.useWatch('longitude', form)
  const pending = useRef(false)
  const { snapshot, candidateIds, batch } = selection
  const candidate = snapshot.candidates.find(item => item.candidateId === candidateIds[0])!
  const stale = draftFingerprint(snapshot) !== draftFingerprint(current) || !editableDraft(current)
  const thresholdM = matchThresholdM(snapshot)
  const followUp = isFollowUpDraft(snapshot)
  // Điểm chưa duyệt của bản đồ Version 2+ được điền sẵn quyết định theo gợi ý của BE.
  const suggested = !batch && followUp && stateToken(candidate.reviewDecision) === 'PENDING' ? suggestedReview(candidate, thresholdM) : null
  const group = !batch && followUp ? suggestionGroup(candidate, thresholdM) : null
  const mutation = useMutation({ retry: false, mutationFn: async (values: ReviewValues) => {
    if (stale || disabled) throw new Error('Bản đồ vừa thay đổi. Đóng biểu mẫu và tải lại.')
    if (batch) {
      const body = batchReviewBody(snapshot, candidateIds, values.decision as 'CreateNew' | 'MatchExisting' | 'Reject', values.reason ?? '')
      const result = await reviewMappingBatch(token, snapshot.farmId, snapshot.draftId, body)
      if (result.totalReviewed !== candidateIds.length) throw new Error(`Máy chủ đã duyệt ${result.totalReviewed}/${candidateIds.length} điểm. Đóng và tải lại để kiểm tra kết quả.`)
      return body.reviews
    }
    const body = candidateReviewBody(candidate, values)
    await reviewMappingCandidate(token, snapshot.farmId, snapshot.draftId, candidate.candidateId, body)
    return [{ candidateId: candidate.candidateId, ...body }]
  }, onSuccess: done, onSettled: () => { pending.current = false } })
  const blocked = disabled || stale || mutationNeedsReload(mutation.error) || mutation.isError
  const mapDisabled = blocked || mutation.isPending
  return <Modal open width={batch ? undefined : 880} centered={!batch}
    styles={batch ? undefined : { body: { maxHeight: 'calc(100dvh - 160px)', overflowY: 'auto' } }}
    title={batch ? `Duyệt ${candidateIds.length} điểm đã chọn` : `Duyệt ${readableCode(candidate.treeId) ?? 'điểm nhận diện'}`} okText="Lưu quyết định" cancelText="Hủy" confirmLoading={mutation.isPending} closable={!mutation.isPending} mask={{ closable: !mutation.isPending }} cancelButtonProps={{ disabled: mutation.isPending }} okButtonProps={{ disabled: blocked }} onCancel={() => { if (!mutation.isPending) close(stale || mutation.isError) }} onOk={() => form.submit()}>
    {stale ? <Alert showIcon type="warning" title="Bản đồ đã thay đổi. Đóng biểu mẫu và tải lại trước khi duyệt." /> : null}
    <Form form={form} layout="vertical" disabled={blocked || mutation.isPending} initialValues={batch ? (selection.decision ? { decision: selection.decision } : {}) : { decision: candidate.reviewDecision in decisionLabels && candidate.reviewDecision !== 'Pending' ? candidate.reviewDecision : suggested?.decision,
      longitude: candidate.correctedLongitude, latitude: candidate.correctedLatitude, row: candidate.correctedRowIndex, column: candidate.correctedColumnIndex,
      plantId: candidate.correctedMatchedPlantId ?? candidate.proposedMatchedPlantId, reason: candidate.reviewReason }} onFinish={values => { if (blocked || pending.current) return; pending.current = true; mutation.mutate(values) }}>
      <FormSubmit disabled={blocked || mutation.isPending} />
      {group === 'match' ? <Alert className="workflow-notice" showIcon type="success" title={`Gợi ý ghép với cây ${suggestionText(candidate)}`} description="Điểm nằm trong ngưỡng ghép. Quyết định Ghép cây hiện có đã được chọn sẵn." /> : null}
      {group === 'new' ? <Alert className="workflow-notice" showIcon type="info" title="Không có cây cũ tương ứng" description="Điểm này có thể là cây mới trồng. Quyết định Tạo cây mới đã được chọn sẵn." /> : null}
      {group === 'check' ? <Alert className="workflow-notice" showIcon type="warning" title={candidate.suggestedPlantCode ? `Lệch lớn so với cây ${suggestionText(candidate)}` : 'Cây gợi ý chưa xác định được độ lệch'}
        description={`Ngưỡng ghép là ${thresholdM.toLocaleString('vi-VN')} m. Đối chiếu ảnh và vị trí, sửa vị trí, chọn cây khác hoặc loại bỏ điểm.`} /> : null}
      <Form.Item label="Quyết định" name="decision" rules={[{ required: true, message: 'Chọn quyết định duyệt.' }]}><Select placeholder="Chọn cách xử lý điểm" options={(batch ? ['CreateNew', 'MatchExisting', 'Reject'] : Object.keys(decisionLabels).filter(value => value !== 'Pending')).map(value => ({ value, label: decisionLabels[value as ReviewDecision] }))} /></Form.Item>
      {decision === 'CreateNew' ? <Alert className="workflow-notice" showIcon type="info" title="Các điểm này sẽ tạo cây mới khi phát hành bản đồ." /> : null}
      {batch && decision === 'MatchExisting' ? <Alert className="workflow-notice" showIcon type="info" title="Mỗi điểm được ghép với cây gợi ý của nó (xem cột Gợi ý ghép). Điểm không có cây gợi ý cần duyệt riêng." /> : null}
      {!batch && ['MatchExisting', 'Relocate', 'Replace'].includes(decision) ? <Form.Item name="plantId" label="Cây hiện có" rules={[{ required: true, message: 'Chọn cây cần ghép, di chuyển hoặc thay thế.' }]}>
        <ExistingPlantPicker token={token} farmId={snapshot.farmId} draftId={snapshot.draftId} candidate={candidate} />
      </Form.Item> : null}
      {!batch && decision !== 'Reject' ? <>
        <Suspense fallback={<p className="form-hint">Đang mở bản đồ…</p>}>
          <DraftCandidatePositionMap token={token} draft={snapshot} candidate={candidate} selected={reviewMapPosition(latitude, longitude)}
            disabled={mapDisabled} onPick={([lat, lon]) => {
              form.setFieldsValue({ latitude: Number(lat.toFixed(7)), longitude: Number(lon.toFixed(7)) })
            }} onReset={() => form.setFieldsValue({ latitude: candidate.correctedLatitude, longitude: candidate.correctedLongitude })} />
        </Suspense>
        <div className="mapping-form-grid">
          <Form.Item name="longitude" label="Kinh độ hiệu chỉnh" rules={[{ required: decision === 'Relocate', message: 'Chọn vị trí trên bản đồ hoặc nhập kinh độ mới.' }]}><InputNumber min={-180} max={180} controls={false} /></Form.Item>
          <Form.Item name="latitude" label="Vĩ độ hiệu chỉnh" rules={[{ required: decision === 'Relocate', message: 'Chọn vị trí trên bản đồ hoặc nhập vĩ độ mới.' }]}><InputNumber min={-90} max={90} controls={false} /></Form.Item>
          <Form.Item name="row" label="Hàng hiệu chỉnh"><InputNumber min={1} precision={0} placeholder={candidate.proposedRowIndex?.toString()} /></Form.Item>
          <Form.Item name="column" label="Cột hiệu chỉnh"><InputNumber min={1} precision={0} placeholder={candidate.proposedColumnIndex?.toString()} /></Form.Item>
        </div>
        <p className="form-hint">Để trống trường hiệu chỉnh để dùng giá trị gốc.</p>
      </> : null}
      <Form.Item name="reason" label="Lý do / ghi chú"><Input.TextArea rows={3} maxLength={2000} showCount /></Form.Item>
    </Form>
    <SurveyMutationError error={mutation.error} />
    {mutation.isError ? <p className="form-hint">Đóng biểu mẫu, tải lại bản đồ và kiểm tra kết quả trước khi thao tác tiếp.</p> : null}
  </Modal>
}
