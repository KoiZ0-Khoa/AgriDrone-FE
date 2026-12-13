import { CopyOutlined, EnvironmentOutlined, EyeOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, App, Button, Modal, Space, Table, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  getAdminFieldEvidenceUrl,
  getAdminOrderFieldEvidences,
  getManagerAttemptFieldEvidences,
  getManagerFieldEvidenceUrl,
} from './fieldCheckinApi'
import type { CaptureFieldEvidenceView } from './fieldCheckinTypes'
import {
  distanceReferenceSourceLabels,
  fieldCheckinStatusColors,
  fieldCheckinStatusLabels,
  fieldEvidenceStageLabels,
  formatFileSize,
  formatMeters,
  googleMapsUrl,
  shortSha256,
} from './fieldCheckinWorkflow'
import type { SystemOrderDetail } from './systemOrderTypes'
import { dateTime, workflowError } from './workflow'

type PreviewState = {
  evidence: CaptureFieldEvidenceView
  url: string | null
  loading: boolean
  error: string | null
}

function EvidenceImageModal({
  preview,
  onReload,
  onClose,
}: {
  preview: PreviewState
  onReload: () => void
  onClose: () => void
}) {
  const { message } = App.useApp()
  const item = preview.evidence
  return (
    <Modal open width={760} title="Ảnh xác minh hiện trường (MinIO)" footer={<Space>
      <Button icon={<ReloadOutlined />} loading={preview.loading} onClick={onReload}>Tải lại link ảnh</Button>
      <Button type="primary" onClick={onClose}>Đóng</Button>
    </Space>} onCancel={onClose}>
      <Space wrap style={{ marginBottom: 12 }}>
        <Tag color={fieldCheckinStatusColors[item.verificationStatus]}>{fieldCheckinStatusLabels[item.verificationStatus]}</Tag>
        <Tag>{fieldEvidenceStageLabels[item.stage] ?? item.stage}</Tag>
        <Tag>{item.clientPlatform}{item.deviceModel ? ` · ${item.deviceModel}` : ''}</Tag>
        {item.isMockLocationDetected ? <Tag color="red">Phát hiện Mock GPS</Tag> : null}
      </Space>

      {item.verificationNote ? <Alert className="workflow-notice" type="warning" showIcon title={item.verificationNote} /> : null}

      {preview.error ? (
        <Alert className="workflow-notice" type="error" showIcon title="Không tải được ảnh từ MinIO" description={preview.error}
          action={<Button size="small" onClick={onReload}>Thử lại</Button>} />
      ) : preview.loading && !preview.url ? (
        <p className="form-hint">Đang lấy đường dẫn ảnh tạm thời (hiệu lực 10 phút)…</p>
      ) : preview.url ? (
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <img
            src={preview.url}
            alt={`Ảnh check-in ${item.evidenceId}`}
            style={{ maxWidth: '100%', maxHeight: 460, objectFit: 'contain', borderRadius: 6, border: '1px solid #e5e7eb' }}
          />
        </div>
      ) : null}

      <dl className="detail-list">
        <div>
          <dt>Tọa độ chụp</dt>
          <dd>
            {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}{' '}
            <a href={googleMapsUrl(item.latitude, item.longitude)} target="_blank" rel="noopener noreferrer">
              <EnvironmentOutlined /> Mở Google Maps
            </a>
          </dd>
        </div>
        <div>
          <dt>Khoảng cách / Cho phép</dt>
          <dd>
            <strong>{formatMeters(item.distanceToFarmMeters)}</strong> / {formatMeters(item.allowedRadiusMeters)} ({distanceReferenceSourceLabels[item.distanceReferenceSource] ?? item.distanceReferenceSource})
          </dd>
        </div>
        <div><dt>Sai số GPS</dt><dd>±{formatMeters(item.horizontalAccuracyMeters)}</dd></div>
        <div><dt>Giờ máy chủ nhận</dt><dd>{dateTime(item.serverReceivedAt)}</dd></div>
        <div><dt>Giờ thiết bị chụp</dt><dd>{dateTime(item.deviceCapturedAt)}</dd></div>
        <div>
          <dt>Toàn vẹn tệp (SHA-256)</dt>
          <dd>
            <code>{shortSha256(item.sha256)}</code>{' '}
            <Button size="small" type="text" icon={<CopyOutlined />} onClick={async () => {
              try { await navigator.clipboard.writeText(item.sha256); void message.success('Đã sao chép mã SHA-256.') }
              catch { void message.error('Không sao chép được mã SHA-256.') }
            }}>Sao chép</Button>
            <span className="inline-muted"> · {item.contentType} · {formatFileSize(item.fileSizeBytes)}</span>
          </dd>
        </div>
        {item.note ? <div><dt>Ghi chú Manager</dt><dd className="workflow-prewrap">{item.note}</dd></div> : null}
      </dl>
    </Modal>
  )
}

function EvidenceTable({
  items,
  loading,
  attemptIndexById,
  onViewImage,
}: {
  items: CaptureFieldEvidenceView[]
  loading: boolean
  attemptIndexById?: Map<string, number>
  onViewImage: (item: CaptureFieldEvidenceView) => void
}) {
  const { message } = App.useApp()
  return (
    <Table<CaptureFieldEvidenceView>
      className="field-checkin-table"
      rowKey="evidenceId"
      size="small"
      loading={loading}
      dataSource={items}
      pagination={false}
      scroll={{ x: 980 }}
      locale={{ emptyText: 'Chưa có ảnh check-in hiện trường nào.' }}
      columns={[
        ...(attemptIndexById ? [{
          title: 'Lần bay',
          width: 110,
          render: (_: unknown, item: CaptureFieldEvidenceView) => {
            const idx = attemptIndexById.get(item.captureAttemptId)
            return <><strong>{idx ? `Lần bay ${idx}` : 'Lần bay'}</strong><div className="form-hint">{fieldEvidenceStageLabels[item.stage] ?? item.stage}</div></>
          },
        }] : [{
          title: 'Giai đoạn',
          width: 140,
          render: (_: unknown, item: CaptureFieldEvidenceView) => <Tag>{fieldEvidenceStageLabels[item.stage] ?? item.stage}</Tag>,
        }]),
        {
          title: 'Xác minh',
          width: 190,
          render: (_, item) => <>
            <Tag color={fieldCheckinStatusColors[item.verificationStatus]}>{fieldCheckinStatusLabels[item.verificationStatus]}</Tag>
            {item.isMockLocationDetected ? <div><Tag color="red">Mock GPS</Tag></div> : null}
            {item.verificationNote ? <div className="form-hint workflow-prewrap">{item.verificationNote}</div> : null}
          </>,
        },
        {
          title: 'Vị trí & Khoảng cách',
          width: 240,
          render: (_, item) => <>
            <div>
              <strong>{formatMeters(item.distanceToFarmMeters)}</strong> / {formatMeters(item.allowedRadiusMeters)}{' '}
              <a href={googleMapsUrl(item.latitude, item.longitude)} target="_blank" rel="noopener noreferrer">Bản đồ</a>
            </div>
            <div className="form-hint">
              {item.latitude.toFixed(5)}, {item.longitude.toFixed(5)} · ±{formatMeters(item.horizontalAccuracyMeters)}
            </div>
            <div className="form-hint">{distanceReferenceSourceLabels[item.distanceReferenceSource] ?? item.distanceReferenceSource}</div>
          </>,
        },
        {
          title: 'Thời gian & Thiết bị',
          width: 220,
          render: (_, item) => <>
            <div>Server: {dateTime(item.serverReceivedAt)}</div>
            <div className="form-hint">Máy: {dateTime(item.deviceCapturedAt)}</div>
            <div className="form-hint">{item.clientPlatform}{item.deviceModel ? ` · ${item.deviceModel}` : ''}</div>
          </>,
        },
        {
          title: 'Tệp & SHA-256',
          width: 170,
          render: (_, item) => <>
            <div>{formatFileSize(item.fileSizeBytes)}</div>
            <div className="form-hint">
              <code>{shortSha256(item.sha256)}</code>{' '}
              <Button size="small" type="text" icon={<CopyOutlined />} aria-label="Sao chép SHA-256" onClick={async () => {
                try { await navigator.clipboard.writeText(item.sha256); void message.success('Đã sao chép SHA-256.') }
                catch { void message.error('Không sao chép được SHA-256.') }
              }} />
            </div>
          </>,
        },
        {
          title: 'Thao tác',
          width: 120,
          render: (_, item) => (
            <Button size="small" icon={<EyeOutlined />} onClick={() => onViewImage(item)}>Xem ảnh</Button>
          ),
        },
      ]}
    />
  )
}

export function AdminOrderFieldCheckinPanel({ token, order }: { token: string; order: SystemOrderDetail }) {
  const location = useLocation()
  const sectionRef = useRef<HTMLElement | null>(null)
  const [preview, setPreview] = useState<PreviewState | null>(null)

  const query = useQuery({
    queryKey: ['admin-field-evidences', order.surveyOrderId],
    queryFn: ({ signal }) => getAdminOrderFieldEvidences(token, order.surveyOrderId, signal),
    retry: false,
  })

  useEffect(() => {
    if (location.hash === '#field-evidences') {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [location.hash, order.surveyOrderId])

  const attemptIndexById = new Map((order.flights ?? []).map(f => [f.captureAttemptId, f.attemptIndex]))
  const flaggedCount = (query.data ?? []).filter(item => item.verificationStatus === 'FLAGGED_OUT_OF_RANGE').length

  async function loadImage(item: CaptureFieldEvidenceView) {
    setPreview({ evidence: item, url: null, loading: true, error: null })
    try {
      const result = await getAdminFieldEvidenceUrl(token, order.surveyOrderId, item.evidenceId)
      setPreview({ evidence: item, url: result.url, loading: false, error: null })
    } catch (error) {
      setPreview({ evidence: item, url: null, loading: false, error: workflowError(error) })
    }
  }

  return <>
    <section id="field-evidences" ref={sectionRef} className="resource-panel workflow-section">
      <div className="resource-panel-heading">
        <div>
          <strong>Bằng chứng check-in hiện trường ({query.data?.length ?? 0})</strong>
          <span>Ảnh chụp trực tiếp từ Mobile kèm tọa độ GPS, khoảng cách PostGIS và SHA-256</span>
        </div>
        <Space wrap>
          {flaggedCount > 0 ? <Tag color="gold">{flaggedCount} ảnh ngoài phạm vi cần lưu ý</Tag> : null}
          <Button size="small" icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button>
        </Space>
      </div>
      {query.isError ? (
        <Alert className="workflow-notice" type="warning" showIcon title="Không tải được bằng chứng check-in hiện trường" description={workflowError(query.error)} />
      ) : (
        <EvidenceTable
          items={query.data ?? []}
          loading={query.isPending}
          attemptIndexById={attemptIndexById}
          onViewImage={item => { void loadImage(item) }}
        />
      )}
    </section>

    {preview ? (
      <EvidenceImageModal
        preview={preview}
        onReload={() => { void loadImage(preview.evidence) }}
        onClose={() => setPreview(null)}
      />
    ) : null}
  </>
}

export function ManagerAttemptFieldCheckinModal({
  token,
  orderId,
  attemptId,
  attemptIndex,
  onClose,
}: {
  token: string
  orderId: string
  attemptId: string
  attemptIndex?: number
  onClose: () => void
}) {
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const query = useQuery({
    queryKey: ['manager-field-evidences', orderId, attemptId],
    queryFn: ({ signal }) => getManagerAttemptFieldEvidences(token, orderId, attemptId, signal),
    retry: false,
  })

  async function loadImage(item: CaptureFieldEvidenceView) {
    setPreview({ evidence: item, url: null, loading: true, error: null })
    try {
      const result = await getManagerFieldEvidenceUrl(token, orderId, attemptId, item.evidenceId)
      setPreview({ evidence: item, url: result.url, loading: false, error: null })
    } catch (error) {
      setPreview({ evidence: item, url: null, loading: false, error: workflowError(error) })
    }
  }

  return <>
    <Modal open width={960} title={`Ảnh check-in hiện trường${attemptIndex ? ` · Lần bay ${attemptIndex}` : ''}`}
      footer={<Space>
        <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button>
        <Button type="primary" onClick={onClose}>Đóng</Button>
      </Space>}
      onCancel={onClose}>
      {query.isError ? (
        <Alert className="workflow-notice" type="error" showIcon title="Không tải được ảnh check-in hiện trường" description={workflowError(query.error)} />
      ) : (
        <EvidenceTable
          items={query.data ?? []}
          loading={query.isPending}
          onViewImage={item => { void loadImage(item) }}
        />
      )}
    </Modal>

    {preview ? (
      <EvidenceImageModal
        preview={preview}
        onReload={() => { void loadImage(preview.evidence) }}
        onClose={() => setPreview(null)}
      />
    ) : null}
  </>
}
