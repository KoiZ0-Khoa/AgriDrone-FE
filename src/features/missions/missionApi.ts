import { ApiError, apiRequest, apiRequestFile } from '../../api/client'
import type { AvailableDronesForOrder } from './missionTypes'
import type { Drone } from '../drones/types'
import type { Page } from '../surveys/types'
import type { ActiveMissionChecklist, AvailableDrone, CompletedMediaUpload, CompleteMissionPreflightResult, DeleteMissionMediaResult, DetectMissionTreesOptions, DetectMissionTreesResult, FinalizeUploadResult, GeoJsonPolygon, ImportTelemetryPointInput, ImportTelemetryResult, MappingProcessingMetadata, MediaDownloadUrl, MediaUploadItemResult, MissionDetail, MissionListItem, MissionMedia, MissionPlantGpsBoundaryPoint, MissionPurpose, MissionTilingJob, MissionYoloJob, NormalizedTelemetryLog, OrthophotoStatus, PlantGpsPublishPayload, PlantGpsPublishResult, PlantGpsResult, PlantGpsTree, PrepareMissionSetResult, ProcessMetashapeOptions, ProcessMetashapeResult, RecalculateTreeGridOptions, ReplacePlantGpsResult, ResetMissionUploadResult, UploadReadiness } from './missionTypes'

const farmPath = (farmId: string) => `/api/system-manager/farms/${encodeURIComponent(farmId)}`
const missionPath = (farmId: string, missionId: string) => `${farmPath(farmId)}/missions/${encodeURIComponent(missionId)}`

export function getAvailableDrones(token: string, farmId: string, startAt: string, endAt: string, purpose?: MissionPurpose, signal?: AbortSignal) {
  const params = new URLSearchParams({ startAt, endAt })
  if (purpose) params.set('purpose', purpose)
  return apiRequest<AvailableDrone[]>(`${farmPath(farmId)}/drones/available?${params}`, { token, signal })
}
export const getAvailableDronesForOrder = (token: string, surveyOrderId: string, signal?: AbortSignal) =>
  apiRequest<AvailableDronesForOrder>(`/api/system-manager/survey-orders/${encodeURIComponent(surveyOrderId)}/drones/available`, { token, signal, cache: 'no-store' })

export const prepareMissionSet = (token: string, surveyOrderId: string, body: { droneId: string }, key: string) =>
  apiRequest<PrepareMissionSetResult>(`/api/system-manager/survey-orders/${encodeURIComponent(surveyOrderId)}/missions/prepare`, { method: 'POST', token, headers: { 'Idempotency-Key': key }, body })

export const getFarmDroneDetails = (token: string, farmId: string, droneId: string, signal?: AbortSignal) =>
  apiRequest<Drone>(`${farmPath(farmId)}/drones/${encodeURIComponent(droneId)}`, { token, signal })
export function getFarmMissions(token: string, farmId: string, pageNumber = 1, pageSize = 20, signal?: AbortSignal) {
  return apiRequest<Page<MissionListItem>>(`${farmPath(farmId)}/missions?${new URLSearchParams({ pageNumber: String(pageNumber), pageSize: String(pageSize) })}`, { token, signal })
}
// No single-mission GET exists for System Manager; find it by paging the farm's mission list (bounded).
export async function findMissionById(token: string, farmId: string, missionId: string, signal?: AbortSignal): Promise<MissionListItem | null> {
  for (let page = 1; page <= 25; page++) {
    const result = await getFarmMissions(token, farmId, page, 50, signal)
    const found = result.items.find(item => item.id === missionId)
    if (found) return found
    if (!result.hasNextPage) return null
  }
  return null
}
// No GET-by-surveyOrderId endpoint either. missionCode is deterministic from surveyOrderId
// (see PrepareMissionSetCommandHandler.BuildMissionCode: `ORD-{surveyOrderId:N}-{BASE|HEALTH|READY}`,
// surveyOrderId:N = lowercase, no dashes — under the 50-char cap for every purpose, so never truncated),
// so page through the farm's mission list and match by that prefix instead of mutating via prepare-mission-set.
export async function findMissionsBySurveyOrder(token: string, farmId: string, surveyOrderId: string, signal?: AbortSignal): Promise<MissionListItem[]> {
  const prefix = `ORD-${surveyOrderId.replace(/-/g, '')}-`
  const matches: MissionListItem[] = []
  for (let page = 1; page <= 25; page++) {
    const result = await getFarmMissions(token, farmId, page, 50, signal)
    matches.push(...result.items.filter(item => item.missionCode.startsWith(prefix)))
    if (!result.hasNextPage) break
  }
  return matches
}
export const getMissionVersion = (token: string, farmId: string, missionId: string, signal?: AbortSignal) =>
  apiRequest<{ id: string; version: number }>(`${missionPath(farmId, missionId)}/version`, { token, signal })
export const getActivePreflightChecklist = (token: string, farmId: string, missionId: string, signal?: AbortSignal) =>
  apiRequest<ActiveMissionChecklist>(`${missionPath(farmId, missionId)}/preflight/checklist`, { token, signal })
export const completeMissionPreflight = (token: string, farmId: string, missionId: string, body: { expectedMissionVersion: number; checklistDefinitionId: string; checklistVersion: number; answers: Record<string, boolean>; suitableForFlight: boolean; notes: string | null; deviceCompletedAt: string }, key: string) =>
  apiRequest<CompleteMissionPreflightResult>(`${missionPath(farmId, missionId)}/preflight`, { method: 'POST', token, headers: { 'Idempotency-Key': key }, body })
export const startMission = (token: string, farmId: string, missionId: string, expectedMissionVersion: number) =>
  apiRequest<MissionDetail>(`${missionPath(farmId, missionId)}/start`, { method: 'POST', token, body: { expectedMissionVersion } })
export const completeFlightMission = (token: string, farmId: string, missionId: string, expectedMissionVersion: number) =>
  apiRequest<MissionDetail>(`${missionPath(farmId, missionId)}/complete-flight`, { method: 'POST', token, body: { expectedMissionVersion } })
export const cancelMission = (token: string, farmId: string, missionId: string, expectedMissionVersion: number, reason: string) =>
  apiRequest<MissionDetail>(`${missionPath(farmId, missionId)}/cancel`, { method: 'POST', token, body: { expectedMissionVersion, reason } })
export const failFlightMission = (token: string, farmId: string, missionId: string, body: { expectedMissionVersion: number; reason: string; incidentType: string; incidentOutcome: string; recoveryDecision: string; evidenceReference: string }, key: string) =>
  apiRequest<MissionDetail>(`${missionPath(farmId, missionId)}/fail-flight`, { method: 'POST', token, headers: { 'Idempotency-Key': key }, body })
// Note: this endpoint's field is `expectedVersion`, unlike `expectedMissionVersion` used by every other mission transition route.
export const rescheduleMission = (token: string, farmId: string, missionId: string, body: { expectedVersion: number; scheduledDate: string; replacementDroneId?: string }) =>
  apiRequest<MissionDetail>(`${missionPath(farmId, missionId)}/reschedule`, { method: 'POST', token, body })
export const getMissionPlantGps = (token: string, farmId: string, missionId: string, signal?: AbortSignal) =>
  apiRequest<PlantGpsResult>(`${missionPath(farmId, missionId)}/plant-gps`, { token, signal })
// boundary: chỉ gửi kèm khi muốn set/đổi ranh giới farm trong cùng request (xem MissionPlantGpsBoundaryPoint) — BE tự so
// với ranh giới đã duyệt hiện tại của farm (operationalContext.Version lấy ngay tại thời điểm xử lý, FE không cần tự quản version).
export const replaceMissionPlantGps = (token: string, farmId: string, missionId: string, trees: PlantGpsTree[], processing: MappingProcessingMetadata & { clientOperationId: string }, boundary?: MissionPlantGpsBoundaryPoint[]) =>
  apiRequest<ReplacePlantGpsResult>(`${missionPath(farmId, missionId)}/plant-gps`, {
    method: 'POST', token, body: { trees, processing, ...(boundary?.length ? { boundary } : {}) },
  })
export const publishMissionPlantGps = (token: string, farmId: string, missionId: string, payload: PlantGpsPublishPayload, key: string) =>
  apiRequest<PlantGpsPublishResult>(`${missionPath(farmId, missionId)}/plant-gps/publish`, { method: 'POST', token, headers: { 'Idempotency-Key': key }, body: { payload } })

// Separate route prefix (api/missions/{missionId}/farms/{farmId}/...) — a different controller than SystemManagerMissionsController above.
const mediaPath = (farmId: string, missionId: string) => `/api/missions/${encodeURIComponent(missionId)}/farms/${encodeURIComponent(farmId)}/media`
export function uploadMissionMedia(token: string, farmId: string, missionId: string, files: File[]) {
  const form = new FormData()
  for (const file of files) form.append('files', file)
  return apiRequest<MediaUploadItemResult[]>(mediaPath(farmId, missionId), { method: 'POST', token, body: form })
}

const MiB = 1024 * 1024
export function canResumeMissionImage(file: File) {
  return Boolean(globalThis.crypto?.subtle) && ['image/jpeg', 'image/png'].includes(file.type)
    && file.size > 8 * MiB && file.size <= 50 * MiB
}

type MultipartUpload = { uploadSessionId: string; partSizeBytes: number; partCount: number; uploadedParts: { number: number; sizeBytes: number }[] }
type ImageUploadOperation = { path: string; key: string; sha256: string; readyToComplete?: string }
// Retain the operation while the selected File stays on this screen so a retry can resume it.
const imageUploadOperations = new WeakMap<File, ImageUploadOperation>()

export async function uploadResumableMissionImage(token: string, farmId: string, missionId: string, file: File): Promise<MediaUploadItemResult[]> {
  const path = mediaPath(farmId, missionId)
  let operation = imageUploadOperations.get(file)
  if (!operation || operation.path !== path) {
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    const sha256 = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('')
    operation = { path, sha256, key: crypto.randomUUID() }
    imageUploadOperations.set(file, operation)
  }
  const sessionPath = (id: string) => `${path}/upload-sessions/${encodeURIComponent(id)}`
  try {
    if (!operation.readyToComplete) {
      const { version } = await getMissionVersion(token, farmId, missionId)
      const session = await apiRequest<MultipartUpload>(`${path}/multipart-upload-sessions`, {
        method: 'POST', token, headers: { 'Idempotency-Key': operation.key },
        body: { fileName: file.name, mimeType: file.type, mediaType: 'IMAGE', fileSizeBytes: file.size, sha256Checksum: operation.sha256, expectedMissionVersion: version },
      })
      const uploadedSizes = new Map(session.uploadedParts.map(part => [part.number, part.sizeBytes]))
      for (let number = 1; number <= session.partCount; number++) {
        const start = (number - 1) * session.partSizeBytes
        const chunk = file.slice(start, start + session.partSizeBytes)
        if (uploadedSizes.get(number) === chunk.size) continue
        const { uploadUri } = await apiRequest<{ uploadUri: string }>(`${sessionPath(session.uploadSessionId)}/parts/${number}/url`, { token })
        const response = await fetch(uploadUri, { method: 'PUT', body: chunk, credentials: 'omit', redirect: 'error' }).catch(() => {
          throw new Error('Kết nối tải ảnh bị gián đoạn. Bấm Tải lên để tiếp tục.')
        })
        if (!response.ok) throw new Error(`Chưa tải được phần ${number} của ảnh. Bấm Tải lên để thử lại.`)
      }
      operation.readyToComplete = session.uploadSessionId
    }
    const media = await apiRequest<CompletedMediaUpload>(`${sessionPath(operation.readyToComplete)}/complete`, { method: 'POST', token })
    return [{ index: 0, fileName: file.name, status: 'Completed', media, errorCode: null, errorMessage: null }]
  } catch (error) {
    if (error instanceof ApiError && error.code === 'MediaUpload.ChecksumAlreadyActive') {
      return uploadMissionMedia(token, farmId, missionId, [file])
    }
    if (error instanceof ApiError && ['MediaUpload.NewOperationRequired', 'MediaUpload.SessionExpired', 'MediaUpload.SessionNotFound'].includes(error.code ?? '')) {
      imageUploadOperations.delete(file)
    }
    throw error
  }
}

export function getMissionMedia(token: string, farmId: string, missionId: string, pageNumber = 1, pageSize = 20, signal?: AbortSignal) {
  return apiRequest<Page<MissionMedia>>(`${mediaPath(farmId, missionId)}?${new URLSearchParams({ pageNumber: String(pageNumber), pageSize: String(pageSize) })}`, { token, signal })
}
export const deleteMissionMedia = (token: string, farmId: string, missionId: string, mediaAssetIds: string[]) =>
  apiRequest<DeleteMissionMediaResult>(mediaPath(farmId, missionId), { method: 'DELETE', token, body: { mediaAssetIds } })
export const getMissionMediaDownloadUrl =(token: string, farmId: string, missionId: string, mediaId: string, signal?: AbortSignal) =>
  apiRequest<MediaDownloadUrl>(`${mediaPath(farmId, missionId)}/${encodeURIComponent(mediaId)}/download-url`, { token, signal })

const telemetryPath = (farmId: string, missionId: string) => `/api/missions/${encodeURIComponent(missionId)}/farms/${encodeURIComponent(farmId)}/telemetry`
export function normalizeTelemetryLog(token: string, farmId: string, missionId: string, file: File) {
  const form = new FormData()
  form.append('File', file)
  return apiRequest<NormalizedTelemetryLog>(`${telemetryPath(farmId, missionId)}/normalize`, { method: 'POST', token, body: form })
}
export const importMissionTelemetry = (token: string, farmId: string, missionId: string, body: { sourceFileName: string; sourceChecksum: string; expectedMissionVersion: number; segments: { segmentIndex: number; points: ImportTelemetryPointInput[] }[] }, key: string) =>
  apiRequest<ImportTelemetryResult>(`${telemetryPath(farmId, missionId)}/imports`, { method: 'POST', token, headers: { 'Idempotency-Key': key }, body })

const uploadPath = (farmId: string, missionId: string) => `/api/missions/${encodeURIComponent(missionId)}/farms/${encodeURIComponent(farmId)}/upload`
export const getUploadReadiness = (token: string, farmId: string, missionId: string, signal?: AbortSignal) =>
  apiRequest<UploadReadiness>(`${uploadPath(farmId, missionId)}/readiness`, { token, signal })
export const finalizeMissionUpload = (token: string, farmId: string, missionId: string, expectedMissionVersion: number) =>
  apiRequest<FinalizeUploadResult>(`${uploadPath(farmId, missionId)}/finalize`, { method: 'POST', token, body: { expectedMissionVersion } })
export const resetMissionUpload = (token: string, farmId: string, missionId: string, expectedMissionVersion: number, resetTelemetry: boolean) =>
  apiRequest<ResetMissionUploadResult>(`${uploadPath(farmId, missionId)}/reset`, { method: 'POST', token, body: { expectedMissionVersion, resetTelemetry } })

const processingPath = (farmId: string, missionId: string) => `/api/missions/${encodeURIComponent(missionId)}/farms/${encodeURIComponent(farmId)}`
export const processMetashape = (token: string, farmId: string, missionId: string, options?: ProcessMetashapeOptions) =>
  apiRequest<ProcessMetashapeResult>(`${processingPath(farmId, missionId)}/process-metashape`, { method: 'POST', token, body: options ?? {} })
export const processOdm = (token: string, farmId: string, missionId: string, options?: ProcessMetashapeOptions) =>
  apiRequest<ProcessMetashapeResult>(`${processingPath(farmId, missionId)}/process-odm`, { method: 'POST', token, body: options ?? {} })
export const getOrthophotoStatus = (token: string, farmId: string, missionId: string, signal?: AbortSignal) =>
  apiRequest<OrthophotoStatus>(`${processingPath(farmId, missionId)}/orthophoto-status`, { token, signal })
export async function sliceMissionTiles(token: string, farmId: string, missionId: string, polygonGeoJson: GeoJsonPolygon, options: { tileSize?: number; overlap?: number; dualScale?: boolean } = {}) {
  const job = await apiRequest<MissionTilingJob>(`${processingPath(farmId, missionId)}/tiling-slice`, {
    method: 'POST', token, body: { tileSize: options.tileSize ?? 640, overlap: options.overlap ?? 64, dualScale: options.dualScale ?? true, polygonGeoJson },
  })
  if (!job?.jobId) throw new Error('Máy chủ không trả mã lượt cắt tiles. Hãy kiểm tra trạng thái cắt tiles.')
  return job
}
export async function getMissionTilingJob(token: string, farmId: string, missionId: string, jobId: string | undefined, signal?: AbortSignal) {
  const segment = jobId ? encodeURIComponent(jobId) : 'latest'
  try {
    return await apiRequest<MissionTilingJob>(`${processingPath(farmId, missionId)}/tiling-slice/jobs/${segment}`, { token, signal, cache: 'no-store' })
  } catch (error) {
    if (!jobId && error instanceof ApiError && error.status === 404 && error.code === 'Tiling.JobNotFound') return null
    throw error
  }
}
export async function detectMissionTrees(token: string, farmId: string, missionId: string, options: DetectMissionTreesOptions) {
  const job = await apiRequest<MissionYoloJob>(`${processingPath(farmId, missionId)}/yolo-detect`, { method: 'POST', token, body: options })
  if (!job?.jobId || job.missionId !== missionId || job.tilingJobId !== options.tilingJobId) {
    throw new Error('Máy chủ không trả mã lượt YOLO cho bộ tile đã chọn. Hãy kiểm tra trạng thái YOLO.')
  }
  return job
}
export async function getMissionYoloJob(token: string, farmId: string, missionId: string, jobId: string | undefined, signal?: AbortSignal) {
  const segment = jobId ? encodeURIComponent(jobId) : 'latest'
  try {
    return await apiRequest<MissionYoloJob>(`${processingPath(farmId, missionId)}/yolo-detect/jobs/${segment}`, { token, signal, cache: 'no-store' })
  } catch (error) {
    if (!jobId && error instanceof ApiError && error.status === 404 && error.code === 'Yolo.JobNotFound') return null
    throw error
  }
}
// Chuẩn hóa Hàng & Cột: tính lại hàng/cột + cây khuyết cho danh sách cây hiện tại (đã sửa tay) mà không quét YOLO lại.
export const recalculateMissionTreeGrid = (token: string, farmId: string, missionId: string, options: RecalculateTreeGridOptions) =>
  apiRequest<DetectMissionTreesResult>(`${processingPath(farmId, missionId)}/yolo-recalculate-grid`, { method: 'POST', token, body: options })
export const downloadMissionTreesCsv = (token: string, farmId: string, missionId: string) =>
  apiRequestFile(`${processingPath(farmId, missionId)}/yolo-csv`, { token, fallbackFileName: `trees_${missionId}.csv` })
