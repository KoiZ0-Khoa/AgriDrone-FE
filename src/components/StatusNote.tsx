import type { ReactNode } from 'react'

/**
 * Dòng trạng thái của quy trình (không có khung nền) — thay cho Alert info/success khi chỉ cần cho biết "đang ở đâu".
 *
 * Quy ước dùng trong app:
 * - Trạng thái quy trình (chờ lịch, chờ Owner, đang xử lý, đã xong bước) → StatusNote.
 * - Lời giải thích cố định → <p className="form-hint"> (một dòng chữ nhỏ).
 * - Kết quả của thao tác vừa bấm → message.success (toast) hoặc StatusNote tone="success".
 * - Cần người dùng hành động, có rủi ro hoặc lỗi → giữ Alert warning/error.
 */
export type StatusTone = 'neutral' | 'waiting' | 'progress' | 'success' | 'attention'

export function StatusNote({ tone = 'neutral', title, description, extra, className }: {
  tone?: StatusTone; title: ReactNode; description?: ReactNode; extra?: ReactNode; className?: string
}) {
  return <div className={`status-note is-${tone}${className ? ` ${className}` : ''}`} role="status">
    <span className="status-note-dot" aria-hidden="true" />
    <div className="status-note-copy">
      <strong>{title}</strong>
      {description ? <span>{description}</span> : null}
    </div>
    {extra ? <div className="status-note-extra">{extra}</div> : null}
  </div>
}
