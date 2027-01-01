import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { useQueries } from '@tanstack/react-query'
import { Alert, Button, Image, Spin } from 'antd'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import './evidenceGallery.css'

// Nguồn ảnh: link xem được ngay (Manager: download-url) hoặc ảnh đã tải về (Owner: API trả ảnh qua đăng nhập).
export type EvidenceImageSource = { url: string | null } | { blob: Blob }

type Props = {
  cacheKey: readonly unknown[]
  mediaIds: string[]
  labels?: string[]
  load: (mediaId: string, signal: AbortSignal) => Promise<EvidenceImageSource>
  alt: string
  // inline: hiện sẵn ảnh đầu và mũi tên, bấm ảnh để phóng to. button: chỉ một nút, bấm mở thẳng ảnh lớn.
  mode?: 'inline' | 'button'
  buttonText?: string
  maxHeight?: number
  initialIndex?: number
  hideHint?: boolean
}

const blank = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

export function EvidenceGallery({ cacheKey, mediaIds, labels, load, alt, mode = 'inline', buttonText, maxHeight = 320, initialIndex = 0, hideHint = false }: Props) {
  const [index, setIndex] = useState(initialIndex)
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState<Record<string, boolean>>({})
  const total = mediaIds.length
  const current = Math.min(index, Math.max(total - 1, 0))
  // Chỉ tải ảnh đang xem và hai ảnh kề bên; ảnh đã tải được giữ trong cache khi quay lại.
  const wanted = new Set(mode === 'button' && !open ? [] : [current, current + 1, current - 1].filter(i => i >= 0 && i < total))
  const queries = useQueries({
    queries: mediaIds.map((mediaId, i) => ({
      queryKey: [...cacheKey, mediaId],
      queryFn: ({ signal }: { signal: AbortSignal }) => load(mediaId, signal),
      enabled: wanted.has(i), staleTime: 60_000, gcTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false,
    })),
  })
  const objectUrls = useRef(new Map<string, { blob: Blob; url: string }>())
  useEffect(() => () => { for (const entry of objectUrls.current.values()) URL.revokeObjectURL(entry.url) }, [])
  const srcOf = (i: number): string | null => {
    const data = queries[i]?.data
    if (!data) return null
    if ('url' in data) return data.url
    const id = mediaIds[i]
    const cached = objectUrls.current.get(id)
    if (cached?.blob === data.blob) return cached.url
    if (cached) URL.revokeObjectURL(cached.url)
    const url = URL.createObjectURL(data.blob)
    objectUrls.current.set(id, { blob: data.blob, url })
    return url
  }
  const labelOf = (i: number) => labels?.[i] ?? `Ảnh minh chứng ${i + 1}`
  const go = (step: number) => { if (total) setIndex((current + step + total) % total) }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1) }
    if (event.key === 'ArrowRight') { event.preventDefault(); go(1) }
  }
  if (!total) return <p className="form-hint">Mục này chưa có ảnh minh chứng.</p>

  const query = queries[current]
  const src = srcOf(current)
  const broken = !!src && failed[src]
  const retry = () => { if (src) setFailed(value => ({ ...value, [src]: false })); void query?.refetch() }
  const preview = <Image.PreviewGroup items={mediaIds.map((_, i) => ({ src: srcOf(i) ?? blank, alt: `${alt} · ${labelOf(i)}` }))}
    preview={{
      open, current, onOpenChange: value => setOpen(value), onChange: next => setIndex(next),
      countRender: (position, count) => `${labelOf(position - 1)} · ${position}/${count}`,
      imageRender: (node, info) => srcOf(info.current) ? node
        : queries[info.current]?.isError ? <div className="evidence-gallery-preview-state">Chưa tải được ảnh này.</div>
        : <Spin size="large" />,
    }} />

  if (mode === 'button') return <>
    <Button size="small" onClick={() => { setIndex(initialIndex); setOpen(true) }}>{buttonText ?? `Xem ảnh minh chứng (${total})`}</Button>
    {preview}
  </>

  return <div className="evidence-gallery" tabIndex={0} aria-label={`${alt}, ${labelOf(current)}, ảnh ${current + 1} trên ${total}`} onKeyDown={onKey}>
    <div className="evidence-gallery-stage" style={{ height: maxHeight }}>
      {query?.isPending && query.fetchStatus !== 'idle' ? <Spin className="evidence-gallery-state" />
        : query?.isError || (!query?.isPending && !src) || broken
          ? <Alert className="evidence-gallery-state" type="warning" showIcon title="Chưa tải được ảnh này"
            action={<Button size="small" onClick={retry}>Tải lại ảnh</Button>} />
          : src ? <button type="button" className="evidence-gallery-image" onClick={() => setOpen(true)} aria-label={`Phóng to ${labelOf(current)}`}>
            <img src={src} alt={`${alt} · ${labelOf(current)}`} onError={() => setFailed(value => ({ ...value, [src]: true }))} />
          </button> : <Spin className="evidence-gallery-state" />}
      {total > 1 ? <>
        <Button className="evidence-gallery-nav is-prev" shape="circle" icon={<LeftOutlined />} aria-label="Ảnh trước" onClick={() => go(-1)} />
        <Button className="evidence-gallery-nav is-next" shape="circle" icon={<RightOutlined />} aria-label="Ảnh sau" onClick={() => go(1)} />
      </> : null}
      <span className="evidence-gallery-count">{labelOf(current)}{total > 1 ? ` · ${current + 1}/${total}` : ''}</span>
    </div>
    {total > 1 ? <div className="evidence-gallery-chips" role="tablist" aria-label="Chọn ảnh minh chứng">
      {mediaIds.map((id, i) => <button key={id} type="button" role="tab" aria-selected={i === current}
        className={i === current ? 'is-active' : undefined} onClick={() => setIndex(i)}>{labelOf(i)}</button>)}
    </div> : null}
    {hideHint ? null : <p className="form-hint">Bấm vào ảnh để phóng to; dùng mũi tên hoặc phím ← → để chuyển ảnh.</p>}
    {preview}
  </div>
}
