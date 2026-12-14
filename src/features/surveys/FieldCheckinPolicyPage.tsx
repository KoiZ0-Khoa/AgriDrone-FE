import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Space, Switch, Table, Tag } from 'antd'
import { useState } from 'react'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { StatusNote } from '../../components/StatusNote'
import { useAuth } from '../auth/AuthContext'
import {
  getActiveFieldCheckinPolicy,
  getFieldCheckinPolicies,
  publishFieldCheckinPolicy,
} from './fieldCheckinApi'
import type {
  FieldCheckinOutOfRangeMode,
  FieldCheckinPolicyItem,
  PublishFieldCheckinPolicyBody,
} from './fieldCheckinTypes'
import {
  FIELD_CHECKIN_POLICY_DEFAULTS,
  formatFileSize,
  formatMeters,
  outOfRangeModeColors,
  outOfRangeModeLabels,
  validateFieldCheckinPolicyBody,
} from './fieldCheckinWorkflow'
import { dateTime, workflowError } from './workflow'

export function FieldCheckinPolicyPage() {
  const { message } = App.useApp()
  const token = useAuth().session!.accessToken
  const client = useQueryClient()
  const [publishOpen, setPublishOpen] = useState(false)

  const activeQuery = useQuery({
    queryKey: ['field-checkin-policy-active'],
    queryFn: ({ signal }) => getActiveFieldCheckinPolicy(token, signal),
    retry: false,
  })
  const historyQuery = useQuery({
    queryKey: ['field-checkin-policies'],
    queryFn: ({ signal }) => getFieldCheckinPolicies(token, 0, 50, signal),
    retry: false,
  })

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['field-checkin-policy-active'] }),
      client.invalidateQueries({ queryKey: ['field-checkin-policies'] }),
    ])
  }

  const active = activeQuery.data

  return <>
    <section className="resource-page-heading">
      <div>
        <span className="page-kicker">Cấu hình vận hành V3</span>
        <h1>Chính sách xác minh hiện trường (Field Check-in)</h1>
        <p>Cấu hình bắt buộc chụp ảnh &amp; đối chiếu GPS trên Mobile trước khi cất cánh (theo phiên bản, fail-closed nếu chưa ban hành).</p>
      </div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} loading={activeQuery.isFetching || historyQuery.isFetching} onClick={() => { void refresh() }}>Tải lại</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setPublishOpen(true)}>Ban hành phiên bản mới</Button>
      </Space>
    </section>

    {activeQuery.isError ? <CommonState type="error" description={workflowError(activeQuery.error)} retry={() => { void activeQuery.refetch() }} /> : null}

    {!activeQuery.isPending && !activeQuery.isError && !active ? (
      <Alert className="workflow-notice" type="error" showIcon
        title="Chưa cấu hình chính sách xác minh hiện trường (FieldCheckinPolicy)"
        description="Hệ thống chạy theo nguyên tắc fail-closed: cả check-in trên Mobile lẫn thao tác Bắt đầu bay (StartFlight) đều bị chặn (409 FIELD_CHECKIN_POLICY_NOT_CONFIGURED) cho tới khi System Admin ban hành phiên bản v1." />
    ) : null}

    {active ? (
      <section className="resource-panel">
        <div className="resource-panel-heading">
          <div>
            <strong>Chính sách đang hiệu lực · Phiên bản v{active.versionNumber}</strong>
            <span>Hiệu lực từ {dateTime(active.effectiveFrom)}</span>
          </div>
          <Space wrap>
            <Tag color="green">Đang hiệu lực</Tag>
            <Tag color={outOfRangeModeColors[active.outOfRangeMode]}>{outOfRangeModeLabels[active.outOfRangeMode]}</Tag>
          </Space>
        </div>
        <StatusNote
          tone={active.requireForStartFlight ? 'success' : 'waiting'}
          title={active.requireForStartFlight
            ? `Bắt buộc check-in Mobile trước khi cất cánh · Bán kính đệm ${formatMeters(active.farmBufferMeters)}`
            : 'Đang tắt chốt chặn StartFlight (chỉ ghi nhận check-in nếu Manager gửi)'}
          description={`Nonce hiệu lực ${active.challengeTtlSeconds} giây (tái dùng khi còn ≥ ${active.challengeReuseMinRemainingSeconds} giây); sai số GPS ≤ ${formatMeters(active.maxGpsAccuracyMeters)}; tuổi ảnh ≤ ${active.maxCaptureAgeSeconds} giây; tối đa ${active.maxEvidencesPerStagePerAttempt} ảnh/lần bay (≤ ${formatFileSize(active.maxFileSizeBytes)}).`}
        />
        <dl className="detail-list">
          <div><dt>Bắt buộc trước StartFlight</dt><dd>{active.requireForStartFlight ? 'Có (khóa nút cất cánh)' : 'Không'}</dd></div>
          <div><dt>Xử lý khi ngoài phạm vi</dt><dd><Tag color={outOfRangeModeColors[active.outOfRangeMode]}>{outOfRangeModeLabels[active.outOfRangeMode]}</Tag></dd></div>
          <div><dt>Bán kính đệm nông trại</dt><dd>{formatMeters(active.farmBufferMeters)}</dd></div>
          <div><dt>Sai số GPS tối đa</dt><dd>{formatMeters(active.maxGpsAccuracyMeters)}</dd></div>
          <div><dt>Hiệu lực Nonce / Tái dùng</dt><dd>{active.challengeTtlSeconds} giây / còn ≥ {active.challengeReuseMinRemainingSeconds} giây</dd></div>
          <div><dt>Chống ảnh chụp trước Nonce</dt><dd>{active.enforceCapturedAfterChallenge ? 'Bật' : 'Tắt'}</dd></div>
          <div><dt>Tuổi ảnh tối đa / Lệch đồng hồ</dt><dd>{active.maxCaptureAgeSeconds} giây / ±{active.maxFutureSkewSeconds} giây</dd></div>
          <div><dt>Giới hạn tệp</dt><dd>Tối đa {active.maxEvidencesPerStagePerAttempt} ảnh/lần bay · ≤ {formatFileSize(active.maxFileSizeBytes)}</dd></div>
          <div><dt>Mã lý do ban hành</dt><dd>{active.reasonCode}</dd></div>
          <div><dt>Tham chiếu</dt><dd>{active.evidenceReference || 'Không có'}</dd></div>
        </dl>
      </section>
    ) : null}

    <section className="resource-panel workflow-section">
      <div className="resource-panel-heading">
        <div>
          <strong>Lịch sử phiên bản chính sách</strong>
          <span>Append-only — ban hành bản mới sẽ tự đóng phiên bản trước</span>
        </div>
      </div>
      {historyQuery.isError ? <CommonState type="error" description={workflowError(historyQuery.error)} retry={() => { void historyQuery.refetch() }} /> : (
        <Table<FieldCheckinPolicyItem> className="field-checkin-table" rowKey="id" loading={historyQuery.isPending} dataSource={historyQuery.data ?? []} pagination={false} scroll={{ x: 1050 }}
          locale={{ emptyText: 'Chưa có phiên bản chính sách nào được ban hành.' }}
          columns={[
            { title: 'Phiên bản', width: 130, render: (_, item) => <><strong>v{item.versionNumber}</strong>{!item.effectiveTo ? <> <Tag color="green">Hiện hành</Tag></> : null}</> },
            { title: 'Chặn bay', width: 100, render: (_, item) => item.requireForStartFlight ? <Tag color="green">Bắt buộc</Tag> : <Tag>Tắt</Tag> },
            { title: 'Ngoài phạm vi', width: 200, render: (_, item) => <Tag color={outOfRangeModeColors[item.outOfRangeMode]}>{outOfRangeModeLabels[item.outOfRangeMode]}</Tag> },
            { title: 'Bán kính / GPS', width: 170, render: (_, item) => <><div>Đệm {formatMeters(item.farmBufferMeters)}</div><div className="form-hint">GPS ≤ {formatMeters(item.maxGpsAccuracyMeters)}</div></> },
            { title: 'Nonce / Tuổi ảnh', width: 170, render: (_, item) => <><div>Nonce {item.challengeTtlSeconds}s</div><div className="form-hint">Ảnh ≤ {item.maxCaptureAgeSeconds}s · {item.maxEvidencesPerStagePerAttempt} ảnh</div></> },
            { title: 'Mã lý do', width: 170, dataIndex: 'reasonCode' },
            { title: 'Hiệu lực', width: 210, render: (_, item) => <><div>Từ {dateTime(item.effectiveFrom)}</div>{item.effectiveTo ? <div className="form-hint">Đến {dateTime(item.effectiveTo)}</div> : null}</> },
          ]} />
      )}
    </section>

    {publishOpen ? <PublishFieldCheckinPolicyModal
      token={token}
      current={active ?? null}
      onSuccess={async () => {
        void message.success('Đã ban hành phiên bản chính sách xác minh hiện trường mới.')
        setPublishOpen(false)
        await refresh()
      }}
      onClose={() => setPublishOpen(false)}
    /> : null}
  </>
}

type PublishFormValues = {
  requireForStartFlight: boolean
  challengeTtlSeconds: number
  challengeReuseMinRemainingSeconds: number
  enforceCapturedAfterChallenge: boolean
  maxCaptureAgeSeconds: number
  maxFutureSkewSeconds: number
  maxGpsAccuracyMeters: number
  farmBufferMeters: number
  outOfRangeMode: FieldCheckinOutOfRangeMode
  maxEvidencesPerStagePerAttempt: number
  maxFileSizeMb: number
  reasonCode: string
  evidenceReference?: string
}

function PublishFieldCheckinPolicyModal({
  token,
  current,
  onSuccess,
  onClose,
}: {
  token: string
  current: FieldCheckinPolicyItem | null
  onSuccess: () => Promise<void>
  onClose: () => void
}) {
  const [form] = Form.useForm<PublishFormValues>()
  const mutation = useMutation({
    mutationFn: async (values: PublishFormValues) => {
      const body: PublishFieldCheckinPolicyBody = {
        requireForStartFlight: Boolean(values.requireForStartFlight),
        challengeTtlSeconds: Number(values.challengeTtlSeconds),
        challengeReuseMinRemainingSeconds: Number(values.challengeReuseMinRemainingSeconds),
        enforceCapturedAfterChallenge: Boolean(values.enforceCapturedAfterChallenge),
        maxCaptureAgeSeconds: Number(values.maxCaptureAgeSeconds),
        maxFutureSkewSeconds: Number(values.maxFutureSkewSeconds),
        maxGpsAccuracyMeters: Number(values.maxGpsAccuracyMeters),
        farmBufferMeters: Number(values.farmBufferMeters),
        outOfRangeMode: values.outOfRangeMode,
        maxEvidencesPerStagePerAttempt: Number(values.maxEvidencesPerStagePerAttempt),
        maxFileSizeBytes: Math.round(Number(values.maxFileSizeMb) * 1024 * 1024),
        expectedLatestVersion: current?.versionNumber ?? 0,
        reasonCode: values.reasonCode.trim(),
        evidenceReference: values.evidenceReference?.trim() || null,
      }
      const error = validateFieldCheckinPolicyBody(body)
      if (error) throw new Error(error)
      return publishFieldCheckinPolicy(token, body)
    },
    onSuccess,
  })

  const defaults = current ?? FIELD_CHECKIN_POLICY_DEFAULTS
  const initialValues: PublishFormValues = {
    requireForStartFlight: defaults.requireForStartFlight,
    challengeTtlSeconds: defaults.challengeTtlSeconds,
    challengeReuseMinRemainingSeconds: defaults.challengeReuseMinRemainingSeconds,
    enforceCapturedAfterChallenge: defaults.enforceCapturedAfterChallenge,
    maxCaptureAgeSeconds: defaults.maxCaptureAgeSeconds,
    maxFutureSkewSeconds: defaults.maxFutureSkewSeconds,
    maxGpsAccuracyMeters: defaults.maxGpsAccuracyMeters,
    farmBufferMeters: defaults.farmBufferMeters,
    outOfRangeMode: defaults.outOfRangeMode,
    maxEvidencesPerStagePerAttempt: defaults.maxEvidencesPerStagePerAttempt,
    maxFileSizeMb: Number((defaults.maxFileSizeBytes / (1024 * 1024)).toFixed(2)),
    reasonCode: current ? 'FIELD_CHECKIN_POLICY_UPDATE' : FIELD_CHECKIN_POLICY_DEFAULTS.reasonCode,
    evidenceReference: '',
  }

  return (
    <Modal open width={680} title="Ban hành chính sách xác minh hiện trường" okText="Ban hành" cancelText="Hủy"
      confirmLoading={mutation.isPending} onOk={() => form.submit()} onCancel={() => { if (!mutation.isPending) onClose() }}
      closable={!mutation.isPending} mask={{ closable: !mutation.isPending }}>
      <p className="form-hint">
        {current
          ? `Phiên bản mới sẽ tự đóng phiên bản cũ (v${current.versionNumber}) và áp dụng ngay cho các lượt check-in / cất cánh mới.`
          : 'Ban hành phiên bản v1 để mở khóa luồng check-in trên Mobile và thao tác Bắt đầu bay (StartFlight).'}
      </p>
      <Form<PublishFormValues> form={form} layout="vertical" disabled={mutation.isPending} initialValues={initialValues}
        onFinish={values => { if (!mutation.isPending) mutation.mutate(values) }}>
        <div className="form-two-columns">
          <Form.Item name="requireForStartFlight" label="Bắt buộc check-in trước khi bay" valuePropName="checked">
            <Switch checkedChildren="Bắt buộc" unCheckedChildren="Tắt" />
          </Form.Item>
          <Form.Item name="enforceCapturedAfterChallenge" label="Chống dùng ảnh chụp trước Nonce" valuePropName="checked">
            <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
          </Form.Item>
        </div>

        <Form.Item name="outOfRangeMode" label="Chế độ xử lý khi đứng ngoài phạm vi nông trại" rules={[{ required: true }]}>
          <Select options={[
            { value: 'STRICT_REJECT', label: `${outOfRangeModeLabels.STRICT_REJECT} (STRICT_REJECT)` },
            { value: 'FLAG_FOR_REVIEW', label: `${outOfRangeModeLabels.FLAG_FOR_REVIEW} (FLAG_FOR_REVIEW)` },
          ]} />
        </Form.Item>

        <div className="form-two-columns">
          <Form.Item name="farmBufferMeters" label="Bán kính đệm nông trại (10–5000 m)" rules={[{ required: true, type: 'number', min: 10, max: 5000 }]}>
            <InputNumber min={10} max={5000} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="maxGpsAccuracyMeters" label="Sai số GPS tối đa (5–1000 m)" rules={[{ required: true, type: 'number', min: 5, max: 1000 }]}>
            <InputNumber min={5} max={1000} style={{ width: '100%' }} />
          </Form.Item>
        </div>

        <div className="form-two-columns">
          <Form.Item name="challengeTtlSeconds" label="Thời hạn Nonce (60–1800 giây)" rules={[{ required: true, type: 'integer', min: 60, max: 1800 }]}>
            <InputNumber min={60} max={1800} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="challengeReuseMinRemainingSeconds" label="Ngưỡng tái dùng Nonce (0–TTL giây)" rules={[{ required: true, type: 'integer', min: 0, max: 1800 }]}>
            <InputNumber min={0} max={1800} precision={0} style={{ width: '100%' }} />
          </Form.Item>
        </div>

        <div className="form-two-columns">
          <Form.Item name="maxCaptureAgeSeconds" label="Tuổi ảnh tối đa (30–1800 giây)" rules={[{ required: true, type: 'integer', min: 30, max: 1800 }]}>
            <InputNumber min={30} max={1800} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="maxFutureSkewSeconds" label="Dung sai lệch đồng hồ (0–300 giây)" rules={[{ required: true, type: 'integer', min: 0, max: 300 }]}>
            <InputNumber min={0} max={300} precision={0} style={{ width: '100%' }} />
          </Form.Item>
        </div>

        <div className="form-two-columns">
          <Form.Item name="maxEvidencesPerStagePerAttempt" label="Số ảnh tối đa / lần bay (1–20)" rules={[{ required: true, type: 'integer', min: 1, max: 20 }]}>
            <InputNumber min={1} max={20} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="maxFileSizeMb" label="Dung lượng ảnh tối đa (0,5–10 MB)" rules={[{ required: true, type: 'number', min: 0.5, max: 10 }]}>
            <InputNumber min={0.5} max={10} step={0.5} style={{ width: '100%' }} />
          </Form.Item>
        </div>

        <Form.Item name="reasonCode" label="Mã lý do ban hành" rules={[{ required: true, whitespace: true, message: 'Nhập mã lý do.' }, { max: 100 }]}>
          <Input maxLength={100} placeholder="Ví dụ: INITIAL_FIELD_CHECKIN_POLICY" />
        </Form.Item>
        <Form.Item name="evidenceReference" label="Tham chiếu / Tài liệu đính kèm (không bắt buộc)" rules={[{ max: 500 }]}>
          <Input maxLength={500} placeholder="Ví dụ: Quy chế xác minh hiện trường Q4/2026" />
        </Form.Item>
      </Form>
      {mutation.isError ? <Alert showIcon type="error" title={workflowError(mutation.error)} description={mutation.error instanceof ApiError && mutation.error.code ? `Mã lỗi: ${mutation.error.code}` : undefined} /> : null}
    </Modal>
  )
}
