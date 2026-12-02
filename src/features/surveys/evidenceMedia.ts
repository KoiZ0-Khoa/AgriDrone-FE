// Ảnh minh chứng kèm loại do BE trả (evidenceMedia). evidenceMediaIds vẫn là nguồn chính cho payload duyệt;
// danh sách này chỉ dùng để đặt tên ảnh. BE cũ chưa trả thì quay về "Ảnh minh chứng n".
export type EvidenceMediaRef = { mediaAssetId: string; role: string }

const roleLabels: Record<string, string> = {
  crop_image: 'Ảnh cắt vùng bệnh',
  annotated_image: 'Ảnh khoanh vùng',
  source_image: 'Ảnh gốc',
}
export const evidenceRoleLabel = (role: string | null | undefined) => (role ? roleLabels[role.toLowerCase()] : undefined)

export function evidenceMediaRoles(...lists: (EvidenceMediaRef[] | null | undefined)[]) {
  const roles = new Map<string, string>()
  for (const item of lists.flatMap(list => list ?? [])) {
    const id = item.mediaAssetId?.toLowerCase()
    if (id && item.role && !roles.has(id)) roles.set(id, item.role)
  }
  return roles
}

// Nhãn cho từng ảnh theo đúng thứ tự mediaIds; hai ảnh cùng loại thì đánh số để phân biệt.
export function evidenceMediaLabels(mediaIds: string[], roles: Map<string, string>) {
  const names = mediaIds.map((id, index) => evidenceRoleLabel(roles.get(id.toLowerCase())) ?? `Ảnh minh chứng ${index + 1}`)
  const total = new Map<string, number>()
  for (const name of names) total.set(name, (total.get(name) ?? 0) + 1)
  const seen = new Map<string, number>()
  return names.map(name => {
    if ((total.get(name) ?? 0) < 2 || name.startsWith('Ảnh minh chứng ')) return name
    const count = (seen.get(name) ?? 0) + 1
    seen.set(name, count)
    return `${name} ${count}`
  })
}
