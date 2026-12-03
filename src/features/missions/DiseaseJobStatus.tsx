import { Button, Progress, Spin, Steps } from 'antd'
import { useEffect, useState } from 'react'
import type { MissionDiseaseJob } from './plantHealthProcessingApi'

export const DISEASE_JOB_POLL_MS = 60_000

function formatElapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `${hours} giờ ${minutes % 60} phút`
  if (minutes > 0) return `${minutes} phút ${seconds % 60} giây`
  return `${seconds} giây`
}

export function diseaseJobHeadline(job: MissionDiseaseJob) {
  const progress = job.progress
  if (job.status === 'QUEUED') return { title: 'Đang chờ đến lượt nhận diện', step: 0 }
  if (progress?.phase === 'SAVING') return { title: 'Đang lưu kết quả nhận diện', step: 2 }
  if (progress?.phase === 'DOWNLOADING') return { title: `Đang chuẩn bị ảnh ${progress.processedImages}/${progress.totalImages}`, step: 1 }
  if (progress?.phase === 'DETECTING') return { title: `Đang nhận diện bệnh ${progress.processedImages}/${progress.totalImages} ảnh`, step: 1 }
  return { title: 'Đang nhận diện bệnh', step: 1 }
}

// Thẻ trạng thái khi lượt nhận diện đang chạy: tự kiểm tra mỗi phút (không gọi API liên tục), đồng hồ đếm chạy cục bộ.
export function DiseaseJobStatus({ job, checkedAt, checking, onCheckNow }: {
  job: MissionDiseaseJob; checkedAt: number; checking: boolean; onCheckNow: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const { title, step } = diseaseJobHeadline(job)
  const progress = job.progress
  const showBar = job.status === 'RUNNING' && progress && progress.totalImages > 0 && progress.phase !== 'SAVING'
  const percent = showBar ? Math.min(100, Math.round(progress.processedImages / progress.totalImages * 100)) : 0
  const since = Date.parse(job.startedAt ?? job.createdAt)
  const checkedLabel = checkedAt ? new Date(checkedAt).toLocaleTimeString('vi-VN') : null

  return <div className="disease-job-status workflow-notice" role="status" aria-live="polite">
    <div className="disease-job-status-head">
      <Spin size="small" />
      <div className="disease-job-status-copy">
        <strong>{title}</strong>
        <span>{Number.isFinite(since) ? `${job.status === 'QUEUED' ? 'Đã chờ' : 'Đã chạy'} ${formatElapsed(now - since)}` : 'Đang xử lý trên máy chủ'}</span>
      </div>
      <Button size="small" loading={checking} onClick={onCheckNow}>Kiểm tra ngay</Button>
    </div>
    {showBar ? <Progress percent={percent} size="small" status="active" aria-label="Tiến độ nhận diện" /> : null}
    <Steps size="small" current={step} items={[{ title: 'Chờ xử lý' }, { title: 'Nhận diện ảnh' }, { title: 'Lưu kết quả' }]} />
    <p className="form-hint">
      Tự cập nhật mỗi phút{checkedLabel ? `, lần kiểm tra gần nhất lúc ${checkedLabel}` : ''}. Có thể rời trang, lượt nhận diện vẫn chạy trên máy chủ.
    </p>
  </div>
}
