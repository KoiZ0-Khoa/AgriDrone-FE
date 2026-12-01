import { useQuery } from '@tanstack/react-query'
import { Input, Select } from 'antd'
import { getMapVersion, getMapVersions } from '../baseMaps/api'
import { isReleasedMap } from '../baseMaps/workflow'
import type { MappingCandidate } from './baseMapTypes'
import { stateToken, suggestionText } from './baseMapWorkflow'
import { plantsByDistance } from './healthReviewWorkflow'

type Props = {
  token: string; farmId: string; draftId: string; candidate: MappingCandidate
  value?: string | null; onChange?: (value: string | null) => void; disabled?: boolean
}

const NEARBY_LIMIT = 50

// Chọn cây hiện có để ghép / di chuyển / thay thế, không bắt người duyệt gõ GUID.
// Gợi ý của BE đứng đầu, sau đó là các cây ACTIVE của bản đồ đã phát hành gần nhất, xếp theo khoảng cách tới điểm.
// Không tải được danh sách cây và không có gợi ý thì mới cho nhập mã cây thủ công.
export function ExistingPlantPicker({ token, farmId, draftId, candidate, value, onChange, disabled }: Props) {
  const versions = useQuery({
    queryKey: ['existing-plant-picker-versions', farmId],
    queryFn: ({ signal }) => getMapVersions(token, farmId, false, signal),
    retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  })
  const latest = versions.data
    ?.filter(item => isReleasedMap(item.status) && item.versionId.toLowerCase() !== draftId.toLowerCase())
    .sort((a, b) => b.versionNumber - a.versionNumber)[0]
  const map = useQuery({
    queryKey: ['existing-plant-picker-map', farmId, latest?.versionId],
    queryFn: ({ signal }) => getMapVersion(token, farmId, latest!.versionId, signal),
    enabled: !!latest, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  })
  const lat = candidate.correctedLatitude ?? candidate.latitude
  const lon = candidate.correctedLongitude ?? candidate.longitude
  const plants = (map.data?.plants ?? []).filter(plant => stateToken(plant.lifecycleStatus) === 'ACTIVE' && Number.isFinite(plant.lat) && Number.isFinite(plant.lon))
  const proposed = candidate.proposedMatchedPlantId?.toLowerCase()
  const options: { value: string; label: string }[] = []
  if (candidate.proposedMatchedPlantId) options.push({ value: candidate.proposedMatchedPlantId, label: `Gợi ý: ${suggestionText(candidate) ?? 'cây máy chủ đề xuất'}` })
  for (const { plant, distance } of plantsByDistance(plants, lat, lon).slice(0, NEARBY_LIMIT)) {
    if (plant.plantId.toLowerCase() === proposed) continue
    options.push({ value: plant.plantId, label: `${plant.plantCode} · hàng ${plant.row}, cột ${plant.col}${distance != null ? ` · ${distance.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} m` : ''}` })
  }
  if (value && !options.some(option => option.value.toLowerCase() === value.toLowerCase())) options.unshift({ value, label: 'Cây đã chọn trước đó' })
  const loading = versions.isPending || (!!latest && map.isPending)

  if (!loading && options.length === 0) {
    return <>
      <Input placeholder="Mã cây (GUID)" disabled={disabled} value={value ?? ''} onChange={event => onChange?.(event.target.value || null)} />
      <p className="form-hint">Không tải được danh sách cây hiện có. Nhập mã cây chính thức (không phải TreeId của điểm nhận diện).</p>
    </>
  }
  return <Select showSearch={{ optionFilterProp: 'label' }} allowClear placeholder="Chọn cây hiện có" loading={loading} disabled={disabled}
    value={value ?? undefined} onChange={(next?: string) => onChange?.(next ?? null)} options={options}
    notFoundContent={loading ? 'Đang tải danh sách cây…' : 'Không có cây phù hợp'} />
}
