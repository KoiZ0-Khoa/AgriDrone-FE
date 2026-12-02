import { EvidenceGallery } from '../../components/EvidenceGallery'
import { getPublishedSurveyImage, type PublishedSurveySummary } from './ownerSurveyResultApi'

// Ảnh đã phát hành của Owner: hiện sẵn một ảnh, mũi tên chuyển ảnh, bấm ảnh để phóng to.
export function PublishedSurveyImagePicker({ token, tenantId, summary, imageIds, label, initialImageId, labels }: {
  token: string; tenantId: string; summary: PublishedSurveySummary; imageIds: string[]; label: string; initialImageId?: string; labels?: string[]
}) {
  return <EvidenceGallery cacheKey={['owner-published-image', tenantId, summary.orderId, summary.publicationId]} mediaIds={imageIds}
    labels={labels ?? imageIds.map((_, i) => `Ảnh ${i + 1}`)} alt={label} maxHeight={480}
    initialIndex={initialImageId ? Math.max(imageIds.indexOf(initialImageId), 0) : 0}
    load={async (imageId, signal) => ({ blob: await getPublishedSurveyImage(token, summary.orderId, imageId, signal) })} />
}
