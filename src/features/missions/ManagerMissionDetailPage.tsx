import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Checkbox, Divider, Flex, Form, InputNumber, Modal, Popconfirm, Radio, Space, Steps, Table, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { CopyReference } from '../../components/RecordReference'
import { StatusNote } from '../../components/StatusNote'
import { ActionModal } from '../../management/ActionModal'
import { text, type Action } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { getCurrentBaseMapDraft } from '../surveys/baseMapApi'
import { getFarmContext } from '../surveys/farmOperationsApi'
import { getAssignedOrder } from '../surveys/orderApi'
import { ownerGuid, validOwnerVersion } from '../surveys/ownerOrderWorkflow'
import { mutationNeedsReload, SurveyMutationError } from '../surveys/SurveyMutationError'
import { freezeCaptureInput, getCaptureAttempts, markCaptureBoundary, recoverApprovedCaptureMission, rejectCaptureQuality } from '../surveys/v3Api'
import { canRejectCaptureQuality, captureAttemptStatusLabels, v3OperationFor, v3ServiceKind, type V3Operation } from '../surveys/v3Workflow'
import { operationFor } from '../surveys/workflow'
import * as api from './missionApi'
import type { DetectMissionTreesOptions, GeoJsonPolygon, ImportTelemetryResult, MediaUploadItemResult, MissionDetail, MissionMedia, MissionPlantGpsBoundaryPoint, MissionTilingJob, MissionTreeDetection, MissionYoloJob, NormalizedTelemetryLog, PlantGpsPublishResult, PlantGpsTree, ReplacePlantGpsResult, TelemetrySegment } from './missionTypes'
import { captureBoundaryVertices, completedMissionTiling, completedMissionYolo, dateTime, dateTimeRangeLabel, effectiveMissionStatus, fileSizeLabel, isBaselineMappingMissionCode, isMissionTilingActive, isMissionYoloActive, isNotFound, isOrthophotoTerminal, mappingGridSuggestions, mediaRoleLabels, mediaTypeLabels, mediaUploadStatusLabels, missionError, missionPurposeLabel, missionStatusLabel, orthophotoStatusLabel, publishPlantGpsError, surveyOrderIdFromMissionCode, toScreamingSnakeCase, uploadBlockerLabel, validateMappingProcessing, tilingMatchesBoundary } from './missionWorkflow'
import { BoundaryTilingPanel } from './BoundaryTilingPanel'
import { CaptureInputReview } from './CaptureInputReview'
import { PlantGpsPasteModal } from './PlantGpsPasteModal'
import { RescheduleMissionModal } from './RescheduleMissionModal'
import { StepSection } from './StepSection'
import { YoloDetectionPanel } from './YoloDetectionPanel'
import { PlantHealthProcessingPanel } from './PlantHealthProcessingPanel'
import { V3CaptureFlightActions } from './V3CaptureFlightActions'

const gridNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

function gridValue(value: number | null, unit: string) {
  return value === null ? 'Chưa có gợi ý' : `${gridNumber.format(value)}${unit}`
}

const missionStepTitles = ['Kiểm tra trước bay', 'Thực hiện bay', 'Tải ảnh & nhật ký bay', 'Ghép bản đồ', 'Ranh giới, nhận diện cây & xuất tọa độ']
const diseaseCaptureStepTitles = ['Kiểm tra trước bay', 'Thực hiện bay', 'Tải ảnh & nhật ký bay', 'Chốt & duyệt dữ liệu', 'Nhận diện bệnh']
const v3MissionStepTitles = ['Kiểm tra trước bay', 'Thực hiện bay', 'Tải ảnh & nhật ký bay', 'Chốt & duyệt dữ liệu', 'Ghép bản đồ', 'Ranh giới & nhận diện cây']
const plantHealthStepTitles = ['Kiểm tra trước bay', 'Thực hiện bay', 'Tải ảnh & nhật ký bay', 'Nhận diện bệnh', 'Chuyển kết quả kiểm duyệt']
function missionStepIndex(status: string, preflightDone: boolean) {
  if (status === 'DRAFT') return 0
  if (status === 'SCHEDULED') return preflightDone ? 1 : 0
  if (status === 'IN_FLIGHT' || status === 'FLIGHT_FAILED') return 1
  if (status === 'FLIGHT_COMPLETED' || status === 'UPLOADING' || status === 'UPLOAD_FAILED') return 2
  if (status === 'READY_FOR_PROCESSING' || status === 'PROCESSING' || status === 'PROCESSING_FAILED') return 3
  if (status === 'AWAITING_REVIEW' || status === 'COMPLETED') return 4
  return 0
}

const incidentTypeOptions = [
  { value: 'SIGNAL_LOSS', label: 'Mất tín hiệu điều khiển' },
  { value: 'LOW_BATTERY', label: 'Pin yếu' },
  { value: 'INTERRUPTION', label: 'Gián đoạn khác' },
  { value: 'FLIGHT_FAILURE', label: 'Lỗi chuyến bay' },
]
const recoveryDecisionOptions = [
  { value: 'ABORT', label: 'Hủy, không bay lại' },
  { value: 'RESCHEDULE_REQUIRED', label: 'Cần lên lịch lại' },
]
// Backend caps requests at 20 files (UploadMissionMediaRequest.Files has [MaxLength(20)]) and 5 GiB total — split by both.
const maxUploadBatchBytes = 5 * 1024 * 1024 * 1024
const maxUploadBatchFiles = 20
function batchFilesBySize(files: File[], maxBytes: number, maxFiles: number, isolate: (file: File) => boolean): File[][] {
  const batches: File[][] = []
  let current: File[] = [], currentBytes = 0
  for (const file of files) {
    if (isolate(file)) {
      if (current.length) batches.push(current)
      batches.push([file])
      current = []
      currentBytes = 0
      continue
    }
    if (current.length > 0 && (current.length >= maxFiles || currentBytes + file.size > maxBytes)) { batches.push(current); current = []; currentBytes = 0 }
    current.push(file)
    currentBytes += file.size
  }
  if (current.length > 0) batches.push(current)
  return batches
}

// Kéo-thả cả thư mục vào vùng upload: trình duyệt chỉ trao FileSystemEntry (không phải File) cho
// thư mục, nên phải tự đọc đệ quy. Dùng khi kéo-thả thay vì input[webkitdirectory] để nút "Chọn
// tệp" chỉ cần làm đúng 1 việc (mở hộp thoại chọn file) — không cần hỏi trước người dùng muốn chọn
// file hay thư mục.
async function readDirectoryFiles(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return [await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))]
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const files: File[] = []
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (batch.length === 0) break
      for (const child of batch) files.push(...await readDirectoryFiles(child))
    }
    return files
  }
  return []
}
async function filesFromDrop(dataTransfer: DataTransfer): Promise<File[]> {
  const entries = Array.from(dataTransfer.items).map(item => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => entry != null)
  if (entries.length === 0) return Array.from(dataTransfer.files)
  return (await Promise.all(entries.map(readDirectoryFiles))).flat()
}

export function ManagerMissionDetailPage() {
  const { message } = App.useApp()
  const token = useAuth().session!.accessToken
  const navigate = useNavigate()
  const { farmId = '', missionId = '' } = useParams()
  const [params] = useSearchParams()
  const orderIdParam = params.get('orderId') ?? ''
  const client = useQueryClient()
  const [answers, setAnswers] = useState<Record<string, boolean>>({})
  // null = chưa chọn kết luận; bắt người dùng chọn rõ thay vì mặc định "không phù hợp".
  const [suitableForFlight, setSuitableForFlight] = useState<boolean | null>(null)
  const [operation, setOperation] = useState<{ payload: string; key: string } | null>(null)
  // Tracks the freshest Mission snapshot across preflight/start/complete-flight/cancel/fail/reschedule responses, overriding the list-based fetch below.
  const [latest, setLatest] = useState<MissionDetail | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  const [rescheduling, setRescheduling] = useState(false)
  const [pastingPlantGps, setPastingPlantGps] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const uploadAnchor = useRef<HTMLDivElement>(null)
  const [mediaDropActive, setMediaDropActive] = useState(false)
  const [uploadResults, setUploadResults] = useState<MediaUploadItemResult[] | null>(null)
  const [confirmFreeze, setConfirmFreeze] = useState<{ missionVersion: number; orderVersion: number; attemptVersion: number } | null>(null)
  const freezeOperation = useRef<V3Operation | null>(null)
  const freezing = useRef(false)
  const [showAllMedia, setShowAllMedia] = useState(false)
  const [showUploadResults, setShowUploadResults] = useState(false)
  const [mediaPage, setMediaPage] = useState({ current: 1, pageSize: 20 })
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([])
  const [deletedMediaIds, setDeletedMediaIds] = useState<ReadonlySet<string>>(() => new Set())
  const [logFile, setLogFile] = useState<File | null>(null)
  const [normalized, setNormalized] = useState<NormalizedTelemetryLog | null>(null)
  const [selectedSegmentIndexes, setSelectedSegmentIndexes] = useState<number[]>([])
  const [telemetryOperation, setTelemetryOperation] = useState<{ payload: string; key: string } | null>(null)
  const [importResult, setImportResult] = useState<ImportTelemetryResult | null>(null)
  const [engine, setEngine] = useState<'metashape' | 'odm'>('metashape')
  const [tilingEditJobId, setTilingEditJobId] = useState<string | null>(null)
  const [jobDetection, setJobDetection] = useState<{ jobId: string; result: MissionTreeDetection } | null>(null)
  const [yoloRevision, setYoloRevision] = useState<{ jobId: string; version: number } | null>(null)
  const [rowSpacingOverride, setRowSpacingOverride] = useState<number | null>(null)
  const [plantSpacingOverride, setPlantSpacingOverride] = useState<number | null>(null)
  const [bearingOverride, setBearingOverride] = useState<number | null>(null)
  const gpsDraftOperation = useRef<(ReturnType<typeof operationFor> & { boundary?: MissionPlantGpsBoundaryPoint[] }) | null>(null)
  const publishOperation = useRef<ReturnType<typeof operationFor> | null>(null)
  const [publishResult, setPublishResult] = useState<PlantGpsPublishResult | null>(null)
  const [boundaryUpdateResult, setBoundaryUpdateResult] = useState<ReplacePlantGpsResult | null>(null)

  const missionQuery = useQuery({ queryKey: ['mission-detail', farmId, missionId], queryFn: ({ signal }) => api.findMissionById(token, farmId, missionId, signal) })
  const mission = missionQuery.data
  const v3Capture = !!mission && (toScreamingSnakeCase(latest?.purpose ?? '') === 'CAPTURE' || /^V3(?:CAP|DIS|R\d+)-/i.test(mission.missionCode))
  const status = latest?.status ?? mission?.status
  const version = latest?.version ?? mission?.version
  const draft = status === 'DRAFT'
  const scheduled = status === 'SCHEDULED'
  const inFlight = status === 'IN_FLIGHT'
  const flightFailed = status === 'FLIGHT_FAILED'
  // `latest` only exists after an action in this session; after a reload fall back to the list snapshot.
  const preflightDone = Boolean(latest?.preflightConfirmedAt ?? mission?.preflightConfirmedAt)
  const preflightSuitable = latest ? latest.preflightSuitableForFlight : mission?.preflightSuitableForFlight
  const droneQuery = useQuery({ queryKey: ['mission-drone', farmId, mission?.droneId], queryFn: ({ signal }) => api.getFarmDroneDetails(token, farmId, mission!.droneId, signal), enabled: Boolean(mission) })
  const checklistQuery = useQuery({ queryKey: ['mission-checklist', farmId, missionId], queryFn: ({ signal }) => api.getActivePreflightChecklist(token, farmId, missionId, signal), enabled: scheduled && !preflightDone })
  const currentAnswers = checklistQuery.data ? { ...Object.fromEntries(checklistQuery.data.items.map(item => [item.key, false])), ...answers } : answers
  const checklistItems = checklistQuery.data?.items ?? []
  const checkedCount = checklistItems.filter(item => currentAnswers[item.key] === true).length
  const allChecklistChecked = checkedCount === checklistItems.length
  // BE từ chối "phù hợp để bay" khi còn mục chưa đạt, nên bỏ chọn khi người dùng gỡ một mục.
  const flightDecision = suitableForFlight === true && !allChecklistChecked ? null : suitableForFlight
  // Dùng để quyết định có cần gửi kèm boundary trong lần publish GPS cây đầu tiên không (farm chưa có ranh giới nào) — cùng queryKey với ManagerFarmDetailPage/ManagerPlantHealthMapPage nên cache dùng chung.
  const farmContextQuery = useQuery({ queryKey: ['manager-farm-context', farmId], queryFn: ({ signal }) => getFarmContext(token, farmId, signal) })
  // latest.purpose chỉ có trong cùng phiên (giống surveyOrderId) — mất sau khi tải lại trang. Suy từ hậu tố missionCode
  // (luôn có sẵn từ GET .../missions) làm fallback, tránh im lặng không set được boundary vì isBaselineMapping sai thành false.
  const isBaselineMapping = latest?.purpose ? toScreamingSnakeCase(latest.purpose) === 'BASELINE_MAPPING' : Boolean(mission && isBaselineMappingMissionCode(mission.missionCode))
  const isPlantHealth = latest?.purpose ? toScreamingSnakeCase(latest.purpose) === 'PLANT_HEALTH' : Boolean(mission && /-HEALTH$/.test(mission.missionCode))
  const canDetectDiseases = isPlantHealth && ['READY_FOR_PROCESSING', 'AWAITING_REVIEW', 'PROCESSING_FAILED'].includes(status ?? '')
  const farmBoundaryMissing = farmContextQuery.data ? !farmContextQuery.data.approvedBoundary : false
  const postFlight = ['FLIGHT_COMPLETED', 'UPLOADING', 'READY_FOR_PROCESSING', 'PROCESSING', 'AWAITING_REVIEW', 'COMPLETED'].includes(status ?? '')
    || (v3Capture && ['UPLOAD_FAILED', 'PROCESSING_FAILED'].includes(status ?? ''))
  // Farm links omit orderId. Use the mission's order and verify the farm and attempt through the API.
  const captureOrderId = (latest?.id === missionId ? latest.surveyOrderId : null) ??
    (mission && surveyOrderIdFromMissionCode(mission.missionCode)) ?? orderIdParam
  const readCapture = v3Capture && (postFlight || scheduled || inFlight || flightFailed) && ownerGuid(captureOrderId)
  const captureOrder = useQuery({
    queryKey: ['manager-order-context', captureOrderId],
    queryFn: ({ signal }) => getAssignedOrder(token, captureOrderId, signal),
    enabled: readCapture,
    retry: false,
  })
  const captureAttempts = useQuery({
    queryKey: ['capture-attempts', captureOrderId],
    queryFn: ({ signal }) => getCaptureAttempts(token, captureOrderId, signal),
    enabled: readCapture,
    retry: false,
  })
  const captureAttempt = captureAttempts.data?.find(item => item.missionId === missionId)
  const diseaseCapture = !!captureAttempt?.mappingSourceAttemptId || /^V3DIS-/i.test(mission?.missionCode ?? '')
  const plantGpsQuery = useQuery({ queryKey: ['mission-plant-gps', farmId, missionId], queryFn: ({ signal }) => api.getMissionPlantGps(token, farmId, missionId, signal), enabled: !!mission && !isPlantHealth && !diseaseCapture && (!readCapture || captureAttempts.isSuccess) })
  const linkedCapture = captureOrder.data?.surveyOrderId === captureOrderId && captureOrder.data.farmId === farmId &&
    v3ServiceKind(captureOrder.data.surveyServiceCode) !== null && !!captureAttempt && ownerGuid(captureAttempt.captureAttemptId)
  const captureAwaitingUpload = linkedCapture && !captureOrder.isError && !captureAttempts.isError &&
    captureOrder.data?.status === 'AWAITING_CAPTURE_UPLOAD' && captureAttempt?.status === 'AWAITING_UPLOAD'
  const captureAwaitingReview = linkedCapture &&
    captureOrder.data?.status === 'AWAITING_INPUT_REVIEW' && captureAttempt?.status === 'UPLOADED'
  const captureCanProcess = linkedCapture && !captureOrder.isError && !captureAttempts.isError &&
    captureOrder.data?.status === 'PROCESSING' && captureAttempt?.status === 'PROCESSING'
  const diseaseReady = diseaseCapture && captureCanProcess && ['READY_FOR_PROCESSING', 'PROCESSING', 'AWAITING_REVIEW', 'PROCESSING_FAILED', 'COMPLETED'].includes(status ?? '')
  const diseaseInputApproved = diseaseReady || (diseaseCapture && captureAttempt?.status === 'ACCEPTED')
  const captureFrozen = linkedCapture && ['UPLOADED', 'PROCESSING', 'ACCEPTED'].includes(captureAttempt?.status ?? '')
  const captureAccepted = linkedCapture && captureAttempt?.status === 'ACCEPTED'
  const uploading = status === 'UPLOADING'
  const canResetUpload = !v3Capture && ['UPLOADING', 'UPLOAD_FAILED', 'READY_FOR_PROCESSING', 'PROCESSING_FAILED'].includes(status ?? '')
  const mediaQuery = useQuery({ queryKey: ['mission-media', farmId, missionId, mediaPage.current, mediaPage.pageSize], queryFn: ({ signal }) => api.getMissionMedia(token, farmId, missionId, mediaPage.current, mediaPage.pageSize, signal), enabled: postFlight, placeholderData: keepPreviousData })
  const mediaTotal = mediaQuery.data?.totalCount
  useEffect(() => {
    // After deleting the last items of the last page, fall back to the new last page.
    if (mediaTotal === undefined || mediaPage.current === 1 || (mediaPage.current - 1) * mediaPage.pageSize < mediaTotal) return
    setMediaPage(page => ({ ...page, current: Math.max(1, Math.ceil(mediaTotal / page.pageSize)) }))
  }, [mediaTotal, mediaPage])
  const readinessQuery = useQuery({ queryKey: ['mission-readiness', farmId, missionId], queryFn: ({ signal }) => api.getUploadReadiness(token, farmId, missionId, signal), enabled: v3Capture ? captureAwaitingUpload : uploading })
  const canStartOrthophoto = !diseaseCapture && !isPlantHealth && (!v3Capture || captureCanProcess) && (status === 'READY_FOR_PROCESSING' || status === 'AWAITING_REVIEW' || status === 'PROCESSING_FAILED')
  const orthophotoProcessing = !diseaseCapture && !isPlantHealth && (!v3Capture || captureCanProcess) && status === 'PROCESSING'
  const orthophotoEligible = canStartOrthophoto || orthophotoProcessing
  const orthophotoStatusQuery = useQuery({
    queryKey: ['mission-orthophoto-status', farmId, missionId],
    queryFn: ({ signal }) => api.getOrthophotoStatus(token, farmId, missionId, signal),
    enabled: orthophotoEligible,
    refetchInterval: query => { const current = query.state.data; return current && current.status !== 'NOT_STARTED' && !isOrthophotoTerminal(current.status) ? 60000 : false },
  })

  const canReadTiling = !diseaseCapture && !isPlantHealth && orthophotoStatusQuery.data?.status === 'COMPLETED'
  const tilingQueryKey = ['mission-tiling-job', farmId, missionId] as const
  const tilingQuery = useQuery({
    queryKey: tilingQueryKey,
    queryFn: ({ signal }) => {
      const current = client.getQueryData<MissionTilingJob | null>(tilingQueryKey)
      return api.getMissionTilingJob(token, farmId, missionId, isMissionTilingActive(current) ? current?.jobId : undefined, signal)
    },
    enabled: canReadTiling,
    refetchInterval: query => isMissionTilingActive(query.state.data) ? 3000 : false,
    retry: false,
  })
  const tilingJob = tilingQuery.data
  const editingTiling = tilingEditJobId !== null && tilingEditJobId === tilingJob?.jobId
  const completedTiling = canReadTiling && !editingTiling ? completedMissionTiling(tilingJob) : null
  const sliceResult = completedTiling?.result ?? null
  const boundaryPolygon = completedTiling?.polygon ?? null

  const yoloQueryKey = ['mission-yolo-job', farmId, missionId] as const
  const yoloQuery = useQuery({
    queryKey: yoloQueryKey,
    queryFn: ({ signal }) => {
      const current = client.getQueryData<MissionYoloJob | null>(yoloQueryKey)
      return api.getMissionYoloJob(token, farmId, missionId, isMissionYoloActive(current) ? current?.jobId : undefined, signal)
    },
    enabled: !!completedTiling,
    refetchInterval: query => isMissionYoloActive(query.state.data) ? 3000 : false,
    retry: false,
  })
  const yoloJob = yoloQuery.data
  const detectedTrees = completedMissionYolo(yoloJob, missionId, completedTiling?.jobId)
  const yoloResult: MissionTreeDetection | null = detectedTrees && yoloJob
    ? jobDetection?.jobId === yoloJob.jobId ? jobDetection.result : {
      ...detectedTrees,
      startedAt: yoloJob.startedAt ?? yoloJob.createdAt,
      sourceVersion: yoloRevision?.jobId === yoloJob.jobId ? yoloRevision.version : 1,
    }
    : null
  const suggestedGrid = mappingGridSuggestions(yoloResult)
  const rowSpacingM = rowSpacingOverride ?? suggestedGrid.rowSpacingM ?? 3
  const plantSpacingM = plantSpacingOverride ?? suggestedGrid.plantSpacingM ?? 2.5
  const gridBearingDeg = bearingOverride ?? suggestedGrid.gridBearingDeg ?? 0
  const baseMapDraftKey = ['manager-current-base-map-draft', farmId, captureOrderId] as const
  const detectMutation = useMutation({
    mutationFn: (options: DetectMissionTreesOptions) => api.detectMissionTrees(token, farmId, missionId, options),
    onSuccess: async job => {
      await client.cancelQueries({ queryKey: yoloQueryKey, exact: true })
      const previous = client.getQueryData<MissionYoloJob | null>(yoloQueryKey)
      if (previous?.jobId !== job.jobId) {
        setYoloRevision({ jobId: job.jobId, version: (yoloResult?.sourceVersion ?? 0) + 1 })
        setPublishResult(null)
        setBoundaryUpdateResult(null)
        publishPlantGpsMutation.reset()
      }
      client.setQueryData(yoloQueryKey, job)
    },
    onError: () => { void yoloQuery.refetch() },
  })

  const sliceMutation = useMutation({
    mutationFn: (polygon: GeoJsonPolygon) => api.sliceMissionTiles(token, farmId, missionId, polygon),
    onSuccess: async job => {
      await client.cancelQueries({ queryKey: tilingQueryKey, exact: true })
      client.setQueryData(tilingQueryKey, job)
      setTilingEditJobId(null)
    },
    onError: () => { void tilingQuery.refetch() },
  })

  async function refreshAfter(mission: MissionDetail) {
    setLatest(mission)
    await client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] })
  }

  const preflightMutation = useMutation({
    mutationFn: async () => {
      if (!mission || !checklistQuery.data || version === undefined) throw new Error('Chưa tải đủ dữ liệu nhiệm vụ hoặc checklist.')
      if (flightDecision === null) throw new Error('Chọn kết luận phù hợp hoặc không phù hợp để bay.')
      if (flightDecision && Object.values(currentAnswers).some(value => value === false)) throw new Error('Không thể đánh dấu phù hợp để bay khi còn câu trả lời "Không".')
      // Ô ghi chú đã ẩn khỏi giao diện (không có màn hình nào đọc lại), nên luôn gửi null.
      const body = { expectedMissionVersion: version, checklistDefinitionId: checklistQuery.data.definitionId, checklistVersion: checklistQuery.data.versionNumber, answers: currentAnswers, suitableForFlight: flightDecision, notes: null, deviceCompletedAt: new Date().toISOString() }
      const next = operationFor(operation, body)
      setOperation(next)
      return api.completeMissionPreflight(token, farmId, missionId, body, next.key)
    },
    onSuccess: async data => { await refreshAfter(data.mission); void message.success(data.reusedOperation ? 'Checklist đã được ghi nhận từ trước.' : 'Đã hoàn tất checklist preflight.') },
    // Checklist was already completed (e.g. stale page): reload the mission so the form gives way to "Bắt đầu bay".
    onError: error => { if ((error as { code?: string }).code === 'MissionPreflight.AlreadyCompleted') void missionQuery.refetch() },
  })
  const startMutation = useMutation({
    mutationFn: () => { if (version === undefined) throw new Error('Chưa tải được phiên bản nhiệm vụ.'); return api.startMission(token, farmId, missionId, version) },
    onSuccess: async data => { await refreshAfter(data); void message.success('Đã bắt đầu chuyến bay.') },
  })
  const completeFlightMutation = useMutation({
    mutationFn: () => { if (version === undefined) throw new Error('Chưa tải được phiên bản nhiệm vụ.'); return api.completeFlightMission(token, farmId, missionId, version) },
    onSuccess: async data => { await refreshAfter(data); void message.success('Đã ghi nhận kết thúc chuyến bay.') },
  })
  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (v3Capture && (!captureAwaitingUpload || freezing.current)) throw new Error('Lần bay đã chuyển bước. Tải lại trước khi tải ảnh.')
      const results: MediaUploadItemResult[] = []
      let offset = 0
      const resumable = (file: File) => v3Capture && api.canResumeMissionImage(file)
      for (const batch of batchFilesBySize(files, maxUploadBatchBytes, maxUploadBatchFiles, resumable)) {
        const batchResults = batch.length === 1 && resumable(batch[0])
          ? await api.uploadResumableMissionImage(token, farmId, missionId, batch[0])
          : await api.uploadMissionMedia(token, farmId, missionId, batch)
        results.push(...batchResults.map(item => ({ ...item, index: offset + item.index })))
        offset += batch.length
        if (batchResults.some(item => item.status !== 'Completed')) break
      }
      return results
    },
    onSuccess: results => { setUploadResults(results); setDeletedMediaIds(new Set()) },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] }),
        client.invalidateQueries({ queryKey: ['mission-media', farmId, missionId] }),
        client.invalidateQueries({ queryKey: ['mission-readiness', farmId, missionId] }),
      ])
    },
  })
  const deleteMediaMutation = useMutation({
    retry: false,
    mutationFn: async ({ ids }: { ids: string[]; source: 'library' | 'batch' }) => {
      if (!canDeleteMedia) throw new Error('Chỉ xoá được ảnh khi đang ở bước upload (chưa chốt bộ dữ liệu).')
      if (ids.length === 0) throw new Error('Chưa chọn ảnh nào để xoá.')
      return api.deleteMissionMedia(token, farmId, missionId, ids)
    },
    onSuccess: (result, { ids, source }) => {
      const removed = new Set(ids)
      setSelectedMediaIds(current => current.filter(id => !removed.has(id)))
      if (source === 'batch') setUploadResults(null)
      else setDeletedMediaIds(current => new Set([...current, ...ids]))
      void message.success(`Đã xoá ${result.deletedCount} tệp.`)
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] }),
        client.invalidateQueries({ queryKey: ['mission-media', farmId, missionId] }),
        client.invalidateQueries({ queryKey: ['mission-readiness', farmId, missionId] }),
      ])
    },
  })
  async function openMediaDownloadUrl(mediaId: string) {
    try {
      const result = await api.getMissionMediaDownloadUrl(token, farmId, missionId, mediaId)
      window.open(result.downloadUrl, '_blank', 'noopener,noreferrer')
    } catch (error) { void message.error(missionError(error)) }
  }
  // Sinh CSV ngay từ yoloResult hiện có (có thể đã sửa tay trong YoloDetectionPanel) thay vì gọi API yolo-csv,
  // vốn chỉ phản ánh lần yolo-detect cuối lưu trên server và sẽ lệch với các chỗ đã sửa tay trên FE.
  function downloadTreesCsv() {
    if (!yoloResult) return
    const header = 'tree_id,row,col,latitude,longitude,confidence,status,source'
    const rows = [...yoloResult.activeTrees, ...yoloResult.missingTrees].map(tree => [tree.id, tree.row, tree.col, tree.lat, tree.lon, tree.confidence, tree.status, tree.source].join(','))
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `trees_${missionId}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }
  const captureMappingReady = !diseaseCapture && v3Capture && captureCanProcess && orthophotoStatusQuery.data?.status === 'COMPLETED'
  const captureBoundaryBound = ownerGuid(captureOrder.data?.farmBoundaryVersionId ?? '')
  // Đơn Follow-up (requiresBaselineMapping === false): ranh giới đã được BE gắn sẵn khi duyệt đơn, không chấm 4 góc lại.
  const followUpCapture = v3Capture && !diseaseCapture && captureOrder.data?.requiresBaselineMapping === false
  const followUpBoundary = followUpCapture && farmContextQuery.data?.farmId === farmId ? farmContextQuery.data.approvedBoundary : null
  // Lượt cắt tiles cũ dùng vùng khác ranh giới đã duyệt (vd. đã chỉnh tay trước đây) → phải cắt lại trước khi gửi GPS.
  const followUpTilingStale = !!followUpBoundary?.geometry && !!tilingJob?.polygonGeoJson &&
    !tilingMatchesBoundary(tilingJob.polygonGeoJson, followUpBoundary.geometry.coordinates)
  const captureMappingRefreshing = captureOrder.isFetching || captureAttempts.isFetching || missionQuery.isFetching
  const captureMayMarkBoundary = captureMappingReady && captureOrder.data?.requiresBaselineMapping === true && !captureBoundaryBound
  const captureVertices = captureMayMarkBoundary ? captureBoundaryVertices(boundaryPolygon) : null
  const canPublishCaptureGps = captureMappingReady && captureBoundaryBound && !captureMappingRefreshing && !followUpTilingStale
  const canMarkCaptureBoundary = captureMayMarkBoundary && !!captureVertices && !captureMappingRefreshing &&
    farmContextQuery.isSuccess && !farmContextQuery.isFetching && farmContextQuery.data.farmId === farmId &&
    validOwnerVersion(captureOrder.data?.orderVersion ?? 0)

  const refreshCaptureBoundary = async () => {
    await Promise.all([refreshCaptureInput(), farmContextQuery.refetch()])
    setLatest(null)
  }
  const markCaptureBoundaryMutation = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!canMarkCaptureBoundary || !captureOrder.data || !captureAttempt || !captureVertices) {
        throw new Error('Cần ít nhất 3 điểm ranh giới khác nhau và đầy đủ thông tin lần bay để xác nhận.')
      }
      const currentMission = await api.getMissionVersion(token, farmId, missionId)
      if (currentMission.id !== missionId || !validOwnerVersion(currentMission.version)) {
        throw new Error('Chưa xác nhận được phiên bản nhiệm vụ. Tải lại để kiểm tra.')
      }
      const result = await markCaptureBoundary(token, captureOrderId, captureAttempt.captureAttemptId, {
        expectedOrderVersion: captureOrder.data.orderVersion,
        expectedMissionVersion: currentMission.version,
        expectedBoundaryVersionNumber: farmContextQuery.data.approvedBoundary?.versionNumber ?? null,
        corners: captureVertices,
      })
      if (result.surveyOrderId !== captureOrderId || !ownerGuid(result.farmBoundaryId)) {
        throw new Error('Máy chủ chưa xác nhận ranh giới của đơn này.')
      }
    },
    onSuccess: async () => {
      await refreshCaptureBoundary()
      void message.success('Đã xác nhận ranh giới của lần bay.')
    },
    onError: async error => { if (mutationNeedsReload(error)) await refreshCaptureBoundary() },
  })

  const publishPlantGpsMutation = useMutation({
    mutationFn: async () => {
      if (!yoloResult || yoloResult.missionId !== missionId) throw new Error('Chưa có kết quả nhận diện cây của nhiệm vụ này.')
      if (v3Capture && !canPublishCaptureGps) throw new Error('Cần xác nhận lần bay và ranh giới của đơn trước khi gửi GPS.')
      const modelName = import.meta.env.VITE_MAPPING_MODEL_NAME?.trim()
      const modelVersionId = import.meta.env.VITE_MAPPING_MODEL_VERSION_ID?.trim()
      const algorithmVersion = import.meta.env.VITE_MAPPING_ALGORITHM_VERSION?.trim()
      if (!modelName || !modelVersionId || !algorithmVersion) {
        throw new Error('Ứng dụng chưa được cấu hình phiên bản model và thuật toán nhận diện cây để lưu GPS.')
      }
      if (modelName !== yoloResult.modelName) {
        throw new Error(`Model nhận diện “${yoloResult.modelName}” không khớp model “${modelName}” đã cấu hình để lưu GPS.`)
      }
      const processing = validateMappingProcessing({
        modelVersionId, algorithmVersion, rowSpacingM, plantSpacingM, gridBearingDeg,
        startedAt: yoloResult.startedAt, sourceVersion: yoloResult.sourceVersion,
      })
      // latest.surveyOrderId chỉ có trong cùng phiên vừa hoàn tất chuyến bay/upload (MissionDetail không có API GET riêng).
      // Sau khi tải lại trang, suy ngược lại từ missionCode (luôn có sẵn từ GET .../missions) thay vì chặn hẳn thao tác publish.
      const surveyOrderId = v3Capture ? captureOrderId : latest?.surveyOrderId ?? (mission ? surveyOrderIdFromMissionCode(mission.missionCode) : null)
      if (!surveyOrderId) throw new Error('Thiếu mã đơn khảo sát (surveyOrderId) của nhiệm vụ — không suy ra được từ mã nhiệm vụ. Hãy publish trong cùng phiên vừa hoàn tất chuyến bay/upload, hoặc liên hệ dev kiểm tra.')
      const trees: PlantGpsTree[] = [
        ...yoloResult.activeTrees.map(tree => ({ treeId: tree.id, row: tree.row, col: tree.col, latitude: tree.lat, longitude: tree.lon, confidence: tree.confidence, status: 'DETECTED' as const, source: tree.source })),
        ...yoloResult.missingTrees.map(tree => ({ treeId: tree.id, row: tree.row, col: tree.col, latitude: tree.lat, longitude: tree.lon, confidence: tree.confidence, status: 'MISSING' as const, source: tree.source })),
      ]
      if (trees.length === 0) throw new Error('Không có cây nào trong kết quả nhận diện để đưa vào hệ thống chính thức.')
      // Chỉ gửi kèm boundary khi: đúng mission Khảo sát bản đồ nền (ranh giới vẽ trên ảnh mission này mới có ý nghĩa
      // là ranh giới chính thức farm) VÀ farm hiện chưa có ranh giới nào — tránh gửi lại mỗi lần publish, ghi đè
      // ranh giới farm đã đúng bằng polygon vẽ hơi khác ở lần chạy YOLO lại.
      const shouldSetFarmBoundary = !v3Capture && isBaselineMapping && farmBoundaryMissing && Boolean(boundaryPolygon)
      const boundary: MissionPlantGpsBoundaryPoint[] | undefined = shouldSetFarmBoundary
        ? boundaryPolygon!.coordinates[0].map(([longitude, latitude]) => ({ longitude, latitude }))
        : undefined
      // Use the same boundary on retry even after the farm query reflects the first save.
      const saveOperation = operationFor(gpsDraftOperation.current, { farmId, missionId, trees, processing, boundaryPolygon })
      if (saveOperation !== gpsDraftOperation.current) gpsDraftOperation.current = { ...saveOperation, boundary }
      const savedBoundary = gpsDraftOperation.current?.boundary
      const replaceResult = await api.replaceMissionPlantGps(
        token, farmId, missionId, trees, { ...processing, clientOperationId: saveOperation.key }, savedBoundary,
      )
      setBoundaryUpdateResult(replaceResult)
      await client.invalidateQueries({ queryKey: ['mission-plant-gps', farmId, missionId] })
      if (savedBoundary) await client.invalidateQueries({ queryKey: ['manager-farm-context', farmId] })
      if (!replaceResult.processingJobId) throw new Error('API đã lưu GPS nhưng chưa trả mã lần xử lý (processingJobId) để publish.')
      const payload = { surveyOrderId, processingJobId: replaceResult.processingJobId }
      publishOperation.current = operationFor(publishOperation.current, payload)
      const publishResult = await api.publishMissionPlantGps(token, farmId, missionId, payload, publishOperation.current.key)
      return { publishResult, replaceResult }
    },
    onSuccess: ({ publishResult, replaceResult }) => {
      setPublishResult(publishResult)
      if (v3Capture) void client.invalidateQueries({ queryKey: baseMapDraftKey })
      void message.success(v3Capture ? 'Đã gửi GPS cây để duyệt bản đồ.' :
        replaceResult.boundaryId ? 'Đã lưu nháp, set ranh giới nông trại và gửi yêu cầu đưa vào hệ thống chính thức.' : 'Đã lưu nháp và gửi yêu cầu đưa vào hệ thống chính thức.')
    },
  })
  const canReadDraftGrid = linkedCapture && !!yoloResult && (!!publishResult || (plantGpsQuery.data?.savedCount ?? 0) > 0)
  const draftGridQuery = useQuery({
    queryKey: baseMapDraftKey,
    queryFn: ({ signal }) => getCurrentBaseMapDraft(token, farmId, captureOrderId, signal),
    enabled: canReadDraftGrid && !publishPlantGpsMutation.isPending,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const draftGridError = draftGridQuery.error
  const draftGridMissing = draftGridError instanceof ApiError && draftGridError.status === 404 && draftGridError.code === 'FarmBaseMapDraft.NotFound'
  const currentMapDraft = canReadDraftGrid && !draftGridQuery.isError ? draftGridQuery.data : undefined
  const savedGrid = currentMapDraft?.sourceMissionId?.toLowerCase() === missionId.toLowerCase() ? currentMapDraft : undefined
  const displayedGrid = savedGrid ?? suggestedGrid
  const normalizeMutation = useMutation({
    mutationFn: () => { if (!logFile) throw new Error('Chọn file log bay (TXT/BBL).'); return api.normalizeTelemetryLog(token, farmId, missionId, logFile) },
    onSuccess: data => { setNormalized(data); setSelectedSegmentIndexes([]); setImportResult(null) },
  })
  const importMutation = useMutation({
    mutationFn: () => {
      if (v3Capture && (!captureAwaitingUpload || freezing.current)) throw new Error('Lần bay đã chuyển bước. Tải lại trước khi nhập telemetry.')
      if (!normalized || version === undefined) throw new Error('Chưa có dữ liệu log đã decode.')
      const segments = normalized.segments.filter(segment => selectedSegmentIndexes.includes(segment.segmentIndex))
      if (segments.length === 0) throw new Error('Chọn ít nhất 1 segment để import.')
      const totalPoints = segments.reduce((sum, segment) => sum + segment.points.length, 0)
      if (totalPoints < 2 || totalPoints > 50000) throw new Error('Tổng số điểm của các segment đã chọn phải từ 2 đến 50.000.')
      const body = {
        sourceFileName: normalized.sourceFileName, sourceChecksum: normalized.sourceChecksum, expectedMissionVersion: version,
        segments: segments.map(segment => ({
          segmentIndex: segment.segmentIndex,
          points: segment.points.map(point => ({ sequenceNumber: point.sequenceNumber, recordedAt: point.recordedAt, longitude: point.longitude, latitude: point.latitude, altitudeM: point.altitudeM, altitudeReference: null, headingDeg: point.headingDeg, speedMps: point.speedMps, horizontalAccuracyM: point.horizontalAccuracyM })),
        })),
      }
      const next = operationFor(telemetryOperation, body)
      setTelemetryOperation(next)
      return api.importMissionTelemetry(token, farmId, missionId, body, next.key)
    },
    onSuccess: async data => {
      setImportResult(data)
      setLatest(previous => previous ? { ...previous, version: data.missionVersion, status: 'UPLOADING' } : previous)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] }),
        client.invalidateQueries({ queryKey: ['mission-readiness', farmId, missionId] }),
      ])
      void message.success(data.reusedOperation ? 'Telemetry đã được ghi nhận từ trước.' : 'Đã import telemetry.')
    },
  })
  async function refreshCaptureInput() {
    await Promise.all([
      captureOrder.refetch(),
      captureAttempts.refetch(),
      missionQuery.refetch(),
      client.invalidateQueries({ queryKey: ['manager-order-scope', captureOrderId] }),
      client.invalidateQueries({ queryKey: ['manager-orders'] }),
      client.invalidateQueries({ queryKey: ['mission-readiness', farmId, missionId] }),
    ])
  }
  const canRecoverCaptureMission = captureCanProcess && uploading
  const canReplaceApprovedInput = v3Capture && captureCanProcess && status === 'READY_FOR_PROCESSING' &&
    v3ServiceKind(captureOrder.data?.surveyServiceCode) === 'COMBO' && ownerGuid(captureAttempt?.mappingSourceAttemptId ?? '')
  const captureRefreshing = missionQuery.isFetching || captureOrder.isFetching || captureAttempts.isFetching
  const qualityOrder = captureOrder.data
  const canRejectQuality = linkedCapture && captureOrder.isSuccess && captureAttempts.isSuccess && qualityOrder && captureAttempt &&
    validOwnerVersion(qualityOrder.orderVersion) && validOwnerVersion(captureAttempt.version) &&
    captureAttempt.orderVersion === qualityOrder.orderVersion && canRejectCaptureQuality(qualityOrder.status, captureAttempt.status)
  const recoverCaptureMutation = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!canRecoverCaptureMission || captureRefreshing || !captureAttempt) {
        throw new Error('Trạng thái lần bay đã thay đổi. Kiểm tra lại trước khi khôi phục.')
      }
      const result = await recoverApprovedCaptureMission(token, captureOrderId, captureAttempt.captureAttemptId)
      if (!result?.success || result.attemptId !== captureAttempt.captureAttemptId ||
          result.missionId !== missionId || !validOwnerVersion(result.missionVersion)) {
        throw new Error('Máy chủ chưa xác nhận khôi phục đúng nhiệm vụ.')
      }
      return result
    },
    onSuccess: async result => {
      await refreshCaptureInput()
      setLatest(null)
      void message.success(result.alreadyReady ? 'Nhiệm vụ đã sẵn sàng ghép bản đồ.' : 'Đã khôi phục trạng thái nhiệm vụ để ghép bản đồ.')
    },
  })
  const captureUploadsBusy = uploadMutation.isPending || importMutation.isPending
  const readiness = readinessQuery.data
  const canFreeze = captureAwaitingUpload && !captureOrder.isFetching && !captureAttempts.isFetching &&
    !captureUploadsBusy && readinessQuery.isSuccess && !readinessQuery.isFetching &&
    readiness?.missionId === missionId && readiness.rawImageCount > 0 &&
    readiness.telemetryPointCount >= 2 && !readiness.hasActiveUploadSessions &&
    readiness.missionVersion === version && validOwnerVersion(captureOrder.data!.orderVersion) && validOwnerVersion(captureAttempt!.version)
  const freezeSnapshotChanged = !!confirmFreeze && (confirmFreeze.missionVersion !== version ||
    confirmFreeze.orderVersion !== captureOrder.data?.orderVersion || confirmFreeze.attemptVersion !== captureAttempt?.version)
  const freezeMutation = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!canFreeze || freezeSnapshotChanged || !confirmFreeze || !captureAttempt) throw new Error('Dữ liệu lần bay đã thay đổi. Tải lại trước khi chốt.')
      const body = { missionId, expectedOrderVersion: confirmFreeze.orderVersion, expectedAttemptVersion: confirmFreeze.attemptVersion }
      const operation = await v3OperationFor(freezeOperation.current, body)
      freezeOperation.current = operation
      const result = await freezeCaptureInput(token, captureOrderId, captureAttempt.captureAttemptId, {
        ...body, operationId: operation.operationId, payloadFingerprint: operation.payloadFingerprint,
      })
      if (!result.success || result.attemptId !== captureAttempt.captureAttemptId) throw new Error('Máy chủ chưa xác nhận bộ dữ liệu của lần bay này.')
      return result
    },
    onSuccess: async () => {
      setConfirmFreeze(null)
      setSelectedFiles([])
      await refreshCaptureInput()
      setLatest(null)
    },
    onError: refreshCaptureInput,
    onSettled: () => { freezing.current = false },
  })
  const frozenInput = freezeMutation.data && freezeMutation.data.attemptId === captureAttempt?.captureAttemptId &&
    freezeMutation.data.version >= captureAttempt.version ? freezeMutation.data : undefined
  const canEditCaptureUpload = captureAwaitingUpload && !frozenInput && !freezeMutation.isPending
  const telemetryEligible = (status === 'FLIGHT_COMPLETED' || uploading) && (!v3Capture || canEditCaptureUpload)
  const canEditMedia = !v3Capture || (canEditCaptureUpload && ['FLIGHT_COMPLETED', 'UPLOADING', 'UPLOAD_FAILED'].includes(status ?? ''))
  // BE only deletes media while the mission is still in the upload phase (before freeze/finalize).
  const canDeleteMedia = canEditMedia && ['FLIGHT_COMPLETED', 'UPLOADING', 'UPLOAD_FAILED'].includes(status ?? '') && !uploadMutation.isPending
  async function refreshReplacementUpload() {
    setLatest(null)
    setSelectedFiles([])
    setUploadResults(null)
    setShowAllMedia(false)
    setSelectedMediaIds([])
    setDeletedMediaIds(new Set())
    setMediaPage(page => ({ ...page, current: 1 }))
    if (mediaInputRef.current) mediaInputRef.current.value = ''
    uploadMutation.reset()
    setLogFile(null)
    setNormalized(null)
    setSelectedSegmentIndexes([])
    setTelemetryOperation(null)
    setImportResult(null)
    normalizeMutation.reset()
    importMutation.reset()
    await Promise.all([
      refreshCaptureInput(),
      client.invalidateQueries({ queryKey: ['mission-media', farmId, missionId] }),
      client.invalidateQueries({ queryKey: ['mission-disease-job', farmId, missionId] }),
      client.invalidateQueries({ queryKey: ['result-review', captureOrderId] }),
    ])
    uploadAnchor.current?.scrollIntoView({ block: 'start' })
  }
  const finalizeMutation = useMutation({
    mutationFn: () => { if (version === undefined) throw new Error('Chưa tải được phiên bản nhiệm vụ.'); return api.finalizeMissionUpload(token, farmId, missionId, version) },
    onSuccess: async data => {
      // data.status is raw enum.ToString() (PascalCase) like the Prepare response — normalize before storing so later status === 'X' checks keep working.
      setLatest(previous => previous ? { ...previous, version: data.missionVersion, status: toScreamingSnakeCase(data.status) } : previous)
      await client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] })
      void message.success('Đã hoàn tất upload. Nhiệm vụ chuyển sang chờ xử lý — chưa phải đã hoàn tất.')
    },
  })
  const processMutation = useMutation({
    mutationFn: () => (engine === 'metashape' ? api.processMetashape : api.processOdm)(token, farmId, missionId),
    onSuccess: async () => {
      setLatest(previous => previous ? { ...previous, status: 'PROCESSING' } : previous)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] }),
        client.invalidateQueries({ queryKey: ['mission-orthophoto-status', farmId, missionId] }),
      ])
      void message.success('Đã gửi yêu cầu ghép bản đồ. Theo dõi tiến độ bên dưới.')
    },
  })

  function openRejectQuality() {
    if (!canRejectQuality || captureRefreshing || !qualityOrder || !captureAttempt) return
    const { captureAttemptId, version: attemptVersion } = captureAttempt
    const { orderVersion } = qualityOrder
    let operation: V3Operation | null = null
    setAction({
      title: 'Từ chối chất lượng',
      description: `Lần bay ${captureAttempt.attemptIndex} sẽ chuyển sang Cần bay lại. Ảnh và lịch sử lần bay được giữ để đối chiếu. Sau khi xác nhận, mở đơn khảo sát để tạo lần bay mới.`,
      danger: true,
      fields: [
        { key: 'reason', label: 'Lý do từ chối', kind: 'multiline', max: 500 },
        { key: 'evidence', label: 'Căn cứ kỹ thuật', kind: 'multiline', max: 500 },
      ],
      run: async values => {
        const body = {
          expectedOrderVersion: orderVersion,
          expectedAttemptVersion: attemptVersion,
          reason: text(values, 'reason'),
          technicalQualityEvidence: text(values, 'evidence'),
        }
        operation = await v3OperationFor(operation, body)
        const { operationId, payloadFingerprint } = operation
        const result = await rejectCaptureQuality(token, captureOrderId, captureAttemptId, { ...body, operationId, payloadFingerprint })
        if (!result?.success || result.attemptId !== captureAttemptId || toScreamingSnakeCase(result.status ?? '') !== 'REFLIGHT_REQUIRED' ||
            !validOwnerVersion(result.version) || !validOwnerVersion(result.orderVersion)) {
          throw new Error('Máy chủ chưa xác nhận chuyển lần bay sang Cần bay lại. Tải lại đơn để kiểm tra.')
        }
      },
      success: 'Đã từ chối chất lượng. Đơn đang chờ quyết định bay lại.',
      after: () => { void navigate(`/manager/orders/${encodeURIComponent(captureOrderId)}`) },
    })
  }

  function resetUploadAction(): Action {
    return {
      title: 'Reset upload', danger: true,
      description: 'Xóa toàn bộ ảnh/video đã tải lên của nhiệm vụ này (không thể hoàn tác) và đưa về lại trạng thái "Đang tải lên" để nạp lại từ đầu. Dùng khi lỡ upload nhầm ảnh khiến Geotag/ghép bản đồ lỗi.',
      fields: [{ key: 'resetTelemetry', label: 'Xóa luôn dữ liệu telemetry (log bay) đã nhập?', kind: 'select', value: 'false', options: [{ label: 'Không', value: 'false' }, { label: 'Có, xóa luôn', value: 'true' }] }],
      run: async values => {
        const result = await api.resetMissionUpload(token, farmId, missionId, version!, values.resetTelemetry === 'true')
        // result.status is raw enum.ToString() (PascalCase) like Finalize/Prepare — normalize so later status === 'X' checks keep working.
        setLatest(previous => previous ? { ...previous, version: result.missionVersion, status: toScreamingSnakeCase(result.status) } : previous)
        await Promise.all([
          client.invalidateQueries({ queryKey: ['mission-detail', farmId, missionId] }),
          client.invalidateQueries({ queryKey: ['mission-media', farmId, missionId] }),
          client.invalidateQueries({ queryKey: ['mission-readiness', farmId, missionId] }),
        ])
      },
      success: 'Đã xóa dữ liệu upload, nhiệm vụ quay về trạng thái Đang tải lên.',
    }
  }
  function cancelAction(): Action {
    return {
      title: 'Hủy nhiệm vụ bay', danger: true,
      description: 'Chỉ hủy được khi nhiệm vụ còn ở trạng thái Bản nháp hoặc Đã lên lịch.',
      fields: [{ key: 'reason', label: 'Lý do', kind: 'multiline', max: 1000 }],
      run: async values => { const result = await api.cancelMission(token, farmId, missionId, version!, text(values, 'reason')); await refreshAfter(result) },
      success: 'Đã hủy nhiệm vụ bay.',
    }
  }
  function failFlightAction(): Action {
    const key = crypto.randomUUID()
    return {
      title: 'Báo lỗi chuyến bay', danger: true,
      description: 'Ghi nhận sự cố khi nhiệm vụ đang bay. Drone sẽ chuyển sang bảo trì.',
      fields: [
        { key: 'reason', label: 'Lý do', kind: 'multiline', max: 1000 },
        { key: 'incidentType', label: 'Loại sự cố', kind: 'select', options: incidentTypeOptions },
        { key: 'incidentOutcome', label: 'Kết quả xử lý', kind: 'multiline', max: 1000 },
        { key: 'recoveryDecision', label: 'Quyết định khắc phục', kind: 'select', options: recoveryDecisionOptions },
        { key: 'evidenceReference', label: 'Tham chiếu bằng chứng', max: 500 },
      ],
      run: async values => {
        const result = await api.failFlightMission(token, farmId, missionId, {
          expectedMissionVersion: version!, reason: text(values, 'reason'), incidentType: values.incidentType,
          incidentOutcome: text(values, 'incidentOutcome'), recoveryDecision: values.recoveryDecision, evidenceReference: text(values, 'evidenceReference'),
        }, key)
        await refreshAfter(result)
      },
      success: 'Đã ghi nhận chuyến bay lỗi.',
    }
  }

  const nextCaptureStep = orthophotoEligible || diseaseInputApproved ? 4 : captureFrozen ? 3 : 2
  const stepTitles = diseaseCapture ? diseaseCaptureStepTitles : v3Capture ? v3MissionStepTitles : isPlantHealth ? plantHealthStepTitles : missionStepTitles
  // Lần bay đã được chấp nhận: mọi bước đã xong (current = số bước → tất cả hiện dấu tích).
  const currentStep = v3Capture && captureAccepted ? stepTitles.length
    : v3Capture && postFlight ? !diseaseCapture && orthophotoStatusQuery.data?.status === 'COMPLETED' ? 5 : nextCaptureStep
    : missionStepIndex(status ?? mission?.status ?? '', preflightDone)
  const displayStatus = effectiveMissionStatus(status ?? mission?.status ?? '', captureAccepted ? captureAttempt?.status : null)
  const back = ownerGuid(captureOrderId)
    ? <Link className="back-link" to={`/manager/orders/${encodeURIComponent(captureOrderId)}`}><ArrowLeftOutlined /> Quay lại đơn khảo sát</Link>
    : <Link className="back-link" to="/manager/orders"><ArrowLeftOutlined /> Đơn khảo sát được giao</Link>
  if (missionQuery.isPending) return <>{back}<CommonState type="loading" /></>
  if (missionQuery.isError) return <>{back}<CommonState type="error" description={missionError(missionQuery.error)} retry={() => missionQuery.refetch()} /></>
  if (!mission) return <>{back}<CommonState type="forbidden" description="Nhiệm vụ bay không còn trong phạm vi được phân công." /></>

  return <>
    {back}
    <section className="resource-page-heading">
      <div><span className="page-kicker">Nhiệm vụ bay</span><h1>{diseaseCapture ? 'Nhiệm vụ bay bệnh COMBO' : latest?.purpose ? missionPurposeLabel(latest.purpose) : 'Nhiệm vụ bay'}</h1>{droneQuery.data ? <p>{droneQuery.data.name}</p> : null}<CopyReference value={mission.missionCode} label="Sao chép mã nhiệm vụ" /></div>
      <Space wrap><Tag color={displayStatus === 'COMPLETED' ? 'success' : 'blue'}>{missionStatusLabel(displayStatus)}</Tag>
        {canRejectQuality ? <Button danger disabled={captureRefreshing} onClick={openRejectQuality}>Từ chối chất lượng</Button> : null}
        <Button icon={<ReloadOutlined />} onClick={() => {
        void missionQuery.refetch()
        if (scheduled && !preflightDone) void checklistQuery.refetch()
        if (readCapture) void refreshCaptureInput()
      }}>Tải lại</Button></Space>
    </section>
    <section className="resource-panel">
      <dl className="detail-list">
        <div><dt>Drone</dt><dd>{droneQuery.data ? `${droneQuery.data.name} · ${droneQuery.data.code}` : mission.droneId}</dd></div>
        <div><dt>Lịch bay</dt><dd>{mission.scheduledAt && mission.scheduledEndAt ? dateTimeRangeLabel(mission.scheduledAt, mission.scheduledEndAt) : 'Chưa lên lịch'}</dd></div>
        <div><dt>Phiên bản</dt><dd>v{version}</dd></div>
      </dl>
    </section>
    <Steps className="mission-steps" size="small" current={currentStep} items={stepTitles.map(title => ({ title }))} />
    {!draft && !scheduled && !inFlight && !flightFailed && !postFlight && !orthophotoEligible && !canResetUpload ? <StatusNote title={`Nhiệm vụ đang ở trạng thái "${missionStatusLabel(status ?? mission.status)}"`} description="Không có thao tác nào ở bước này." /> : null}
    {flightFailed ? <Alert className="workflow-notice" type="warning" showIcon message="Chuyến bay trước đã lỗi." description={v3Capture ? 'Xem quyết định bay lại trên đơn khảo sát.' : 'Chỉ lên lịch lại được nếu quyết định khắc phục khi báo lỗi là "Cần lên lịch lại".'} /> : null}
    {!draft ? <StepSection title="Kiểm tra trước khi bay" status={scheduled && !preflightDone ? 'active' : 'done'} summary={preflightDone ? `Phù hợp để bay: ${preflightSuitable ? 'Có' : 'Không'}.` : undefined}>
      {preflightDone ? <StatusNote tone={preflightSuitable ? 'success' : 'attention'} title="Đã hoàn tất kiểm tra trước khi bay" description={`Phù hợp để bay: ${preflightSuitable ? 'Có' : 'Không'}.`} />
        : checklistQuery.isPending ? <CommonState type="loading" />
        : checklistQuery.isError ? <CommonState type="error" description={missionError(checklistQuery.error)} retry={() => checklistQuery.refetch()} />
        : checklistQuery.data ? <div className="preflight-checklist">
          <div className="preflight-checklist-head">
            <span>Đánh dấu từng mục sau khi kiểm tra thực tế tại hiện trường.</span>
            <span className="preflight-checklist-count">{checkedCount}/{checklistItems.length} mục đạt<small> · v{checklistQuery.data.versionNumber}</small></span>
          </div>
          <ul className="preflight-checklist-items">
            {checklistItems.map(item => <li key={item.key} className={currentAnswers[item.key] === true ? 'is-checked' : undefined}>
              <Checkbox checked={currentAnswers[item.key] === true} disabled={preflightMutation.isPending} onChange={event => setAnswers(previous => ({ ...previous, [item.key]: event.target.checked }))}>{item.prompt}</Checkbox>
              {item.required ? <Tag className="preflight-required" bordered={false}>Bắt buộc</Tag> : null}
            </li>)}
          </ul>
          <div className="preflight-checklist-decision">
            <strong>Kết luận</strong>
            <Radio.Group optionType="button" buttonStyle="solid" value={flightDecision} disabled={preflightMutation.isPending} onChange={event => setSuitableForFlight(event.target.value as boolean)}
              options={[{ value: true, label: 'Phù hợp để bay', disabled: !allChecklistChecked }, { value: false, label: 'Không phù hợp, hoãn bay' }]} />
            {!allChecklistChecked ? <span className="preflight-checklist-note">Đánh dấu đủ các mục để chọn "Phù hợp để bay".</span> : null}
          </div>
          {preflightMutation.error ? <Alert type="error" showIcon title={missionError(preflightMutation.error)} /> : null}
          <Button type="primary" disabled={flightDecision === null} loading={preflightMutation.isPending} onClick={() => preflightMutation.mutate()}>Hoàn tất kiểm tra</Button>
        </div> : null}
    </StepSection> : null}
    {scheduled && !preflightDone ? <StatusNote tone="waiting" title="Chờ hoàn tất kiểm tra trước khi bay" description="Bước &quot;Bắt đầu bay&quot; sẽ mở sau khi hoàn tất kiểm tra trước bay." /> : null}
    {v3Capture && ((scheduled && preflightDone) || inFlight) ? <StepSection title={scheduled ? 'Bắt đầu bay' : 'Kết thúc chuyến bay'} status="active">
      <V3CaptureFlightActions key={`${captureOrderId}:${missionId}`} token={token} orderId={captureOrderId} farmId={farmId} missionId={missionId} missionVersion={version} scheduled={scheduled} preflightSuitable={preflightSuitable}
        refreshMission={async () => { await missionQuery.refetch(); setLatest(null) }} />
    </StepSection> : null}
    {!v3Capture && preflightDone ? <StepSection title="Bắt đầu bay" status={scheduled ? 'active' : 'done'} summary="Đã bắt đầu bay.">
      <p className="form-hint">Chỉ bắt đầu được trong khung giờ và lịch khảo sát đã được chốt, sau khi checklist preflight đã hoàn tất với kết quả phù hợp để bay.</p>
      {startMutation.error ? <Alert type="error" showIcon message={missionError(startMutation.error)} /> : null}
      <Button type="primary" loading={startMutation.isPending} onClick={() => startMutation.mutate()}>Bắt đầu bay</Button>
    </StepSection> : null}
    {!v3Capture && (inFlight || postFlight || orthophotoEligible || canResetUpload) ? <StepSection title="Kết thúc chuyến bay" status={inFlight ? 'active' : 'done'} summary="Đã kết thúc chuyến bay.">
      <p className="form-hint">Xác nhận chuyến bay đã kết thúc an toàn. Upload ảnh và dữ liệu bay được thực hiện ở bước riêng sau khi kết thúc.</p>
      {completeFlightMutation.error ? <Alert type="error" showIcon message={missionError(completeFlightMutation.error)} /> : null}
      <Button type="primary" loading={completeFlightMutation.isPending} onClick={() => completeFlightMutation.mutate()}>Kết thúc chuyến bay</Button>
    </StepSection> : null}
    {v3Capture && postFlight ? <div ref={uploadAnchor} /> : null}
    {postFlight ? <StepSection title="Tải ảnh & video bay" status={v3Capture ? canEditMedia ? 'active' : 'done' : status === 'FLIGHT_COMPLETED' || uploading || status === 'UPLOAD_FAILED' ? 'active' : 'done'} summary={mediaQuery.data ? `${mediaQuery.data.totalCount} tệp đã tải lên.` : 'Xem danh sách tệp'}>
      {v3Capture && !canEditMedia && (orthophotoEligible || diseaseInputApproved) ? <StatusNote tone="success"
        title="Bộ dữ liệu đã duyệt, không thể xoá hoặc thay ảnh trên lần bay này"
        description={canReplaceApprovedInput
          ? 'Nếu ảnh bị sai, dùng nút "Mở lại để tải ảnh" ở bước Chốt & duyệt dữ liệu đầu vào để tải bộ ảnh thay thế.'
          : canRejectQuality ? 'Nếu ảnh chụp không đạt và cần bay lại, chọn "Từ chối chất lượng" ở đầu trang.' : undefined} /> : null}
      {canEditMedia ? <>
      <p className="form-hint">Chọn ảnh/video từ drone, hoặc kéo-thả cả thư mục vào đây để lấy toàn bộ tệp bên trong.</p>
      <input ref={mediaInputRef} type="file" multiple accept="image/*,video/*" style={{ display: 'none' }} disabled={uploadMutation.isPending}
        onChange={event => setSelectedFiles(Array.from(event.target.files ?? []))} />
      <div
        style={{ border: `1px dashed ${mediaDropActive ? 'var(--mint)' : 'var(--line, #d9d9d9)'}`, borderRadius: 6, minHeight: 96, padding: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', background: mediaDropActive ? 'var(--mint-soft)' : undefined }}
        onDragOver={event => { event.preventDefault(); if (!uploadMutation.isPending) setMediaDropActive(true) }}
        onDragLeave={() => setMediaDropActive(false)}
        onDrop={event => {
          event.preventDefault()
          setMediaDropActive(false)
          if (uploadMutation.isPending) return
          void filesFromDrop(event.dataTransfer).then(setSelectedFiles)
        }}
      >
        <Space>
          <Button disabled={uploadMutation.isPending} onClick={() => mediaInputRef.current?.click()}>Chọn tệp</Button>
          <span className="inline-muted">{selectedFiles.length ? `${selectedFiles.length} tệp đã chọn` : 'Chưa chọn tệp nào'}</span>
        </Space>
      </div>
      <div><Button type="primary" disabled={selectedFiles.length === 0 || (v3Capture && importMutation.isPending)} loading={uploadMutation.isPending} onClick={() => uploadMutation.mutate(selectedFiles)}>Tải lên{selectedFiles.length ? ` (${selectedFiles.length} tệp)` : ''}</Button></div>
      {uploadMutation.error ? <Alert type="error" showIcon message={missionError(uploadMutation.error)} /> : null}
      </> : null}
      {uploadResults ? (() => {
        const completed = uploadResults.filter(item => item.status === 'Completed' && item.media && !deletedMediaIds.has(item.media.mediaAssetId))
        const failedCount = uploadResults.filter(item => item.status === 'Failed').length
        const deletedCount = uploadResults.filter(item => item.media && deletedMediaIds.has(item.media.mediaAssetId)).length
        return <>
          <div className="resource-panel-heading">
            <div><strong>Kết quả tải lên</strong><span>{completed.length + deletedCount}/{uploadResults.length} thành công{failedCount ? ` · ${failedCount} lỗi` : ''}{deletedCount ? ` · ${deletedCount} đã xoá` : ''}</span></div>
            <Space wrap>
              {canDeleteMedia && completed.length > 0 ? <Popconfirm title={`Xoá ${completed.length} tệp vừa tải lên?`} description="Tệp sẽ bị xoá vĩnh viễn khỏi nhiệm vụ và không khôi phục được."
                okText="Xoá" cancelText="Huỷ" okButtonProps={{ danger: true }}
                onConfirm={() => deleteMediaMutation.mutateAsync({ ids: completed.map(item => item.media!.mediaAssetId), source: 'batch' }).catch(() => undefined)}>
                <Button danger loading={deleteMediaMutation.isPending && deleteMediaMutation.variables?.source === 'batch'} disabled={deleteMediaMutation.isPending}>Xoá lô vừa tải</Button>
              </Popconfirm> : null}
              <Button onClick={() => setShowUploadResults(value => !value)}>{showUploadResults ? 'Ẩn danh sách' : 'Xem danh sách'}</Button>
            </Space>
          </div>
          {showUploadResults ? <Table<MediaUploadItemResult> size="small" rowKey="index" dataSource={uploadResults} pagination={false} columns={[
            { title: 'File', dataIndex: 'fileName' },
            { title: 'Kết quả', render: (_, item) => item.media && deletedMediaIds.has(item.media.mediaAssetId) ? <Tag>Đã xoá</Tag>
              : <Tag color={item.status === 'Completed' ? 'success' : item.status === 'Failed' ? 'error' : 'default'}>{mediaUploadStatusLabels[item.status] ?? item.status}</Tag> },
            { title: 'Chi tiết', render: (_, item) => item.media ? fileSizeLabel(item.media.fileSizeBytes) : item.errorMessage ?? '—' },
            ...(canDeleteMedia ? [{ title: 'Thao tác', render: (_: unknown, item: MediaUploadItemResult) => item.media && !deletedMediaIds.has(item.media.mediaAssetId)
              ? <Popconfirm title={`Xoá ${item.fileName}?`} description="Không khôi phục được." okText="Xoá" cancelText="Huỷ" okButtonProps={{ danger: true }}
                onConfirm={() => deleteMediaMutation.mutateAsync({ ids: [item.media!.mediaAssetId], source: 'library' }).catch(() => undefined)}>
                <Button size="small" danger disabled={deleteMediaMutation.isPending}>Xoá</Button>
              </Popconfirm> : null }] : []),
          ]} /> : null}
        </>
      })() : null}
      {deleteMediaMutation.error ? <Alert type="error" showIcon closable message={missionError(deleteMediaMutation.error)} onClose={() => deleteMediaMutation.reset()} /> : null}
      <Divider />
      <div className="resource-panel-heading">
        <div><strong>Ảnh & video đã tải lên</strong>{mediaQuery.data ? <span>{mediaQuery.data.totalCount} tệp</span> : null}</div>
        <Space wrap>
          {showAllMedia && canDeleteMedia && selectedMediaIds.length > 0 ? <Popconfirm title={`Xoá ${selectedMediaIds.length} tệp đã chọn?`} description="Tệp sẽ bị xoá vĩnh viễn khỏi nhiệm vụ và không khôi phục được."
            okText="Xoá" cancelText="Huỷ" okButtonProps={{ danger: true }}
            onConfirm={() => deleteMediaMutation.mutateAsync({ ids: selectedMediaIds, source: 'library' }).catch(() => undefined)}>
            <Button danger loading={deleteMediaMutation.isPending && deleteMediaMutation.variables?.source === 'library'} disabled={deleteMediaMutation.isPending}>Xoá đã chọn ({selectedMediaIds.length})</Button>
          </Popconfirm> : null}
          <Button onClick={() => setShowAllMedia(value => !value)}>{showAllMedia ? 'Ẩn danh sách' : 'Xem toàn bộ'}</Button>
        </Space>
      </div>
      {showAllMedia ? (mediaQuery.isError ? <CommonState type="error" description={missionError(mediaQuery.error)} retry={() => mediaQuery.refetch()} /> : <Table<MissionMedia> size="small" rowKey="mediaId" loading={mediaQuery.isPending || mediaQuery.isPlaceholderData} dataSource={mediaQuery.data?.items ?? []} locale={{ emptyText: 'Chưa có media nào.' }}
        rowSelection={canDeleteMedia ? { selectedRowKeys: selectedMediaIds, preserveSelectedRowKeys: true, onChange: keys => setSelectedMediaIds(keys as string[]), getCheckboxProps: () => ({ disabled: deleteMediaMutation.isPending }) } : undefined}
        pagination={{ current: mediaPage.current, pageSize: mediaPage.pageSize, total: mediaQuery.data?.totalCount ?? 0, showSizeChanger: true, pageSizeOptions: [20, 50, 100], size: 'small',
          onChange: (current, pageSize) => setMediaPage({ current: pageSize === mediaPage.pageSize ? current : 1, pageSize }) }}
        columns={[
        { title: 'Loại', render: (_, media) => mediaTypeLabels[media.mediaType] ?? media.mediaType },
        { title: 'Vai trò', render: (_, media) => mediaRoleLabels[media.mediaRole] ?? media.mediaRole },
        { title: 'Kích thước', render: (_, media) => fileSizeLabel(media.fileSizeBytes) },
        { title: 'Tải lên lúc', render: (_, media) => dateTime(media.createdAt) },
        { title: 'Thao tác', render: (_, media) => <Space size="small">
          <Button size="small" onClick={() => { void openMediaDownloadUrl(media.mediaId) }}>Xem / tải</Button>
          {canDeleteMedia ? <Popconfirm title="Xoá tệp này?" description="Không khôi phục được." okText="Xoá" cancelText="Huỷ" okButtonProps={{ danger: true }}
            onConfirm={() => deleteMediaMutation.mutateAsync({ ids: [media.mediaId], source: 'library' }).catch(() => undefined)}>
            <Button size="small" danger disabled={deleteMediaMutation.isPending}>Xoá</Button>
          </Popconfirm> : null}
        </Space> },
      ]} />) : null}
    </StepSection> : null}
    {telemetryEligible || orthophotoEligible ? <StepSection title="Giải mã & nhập nhật ký bay" status={telemetryEligible ? 'active' : 'done'} summary={importResult ? `${importResult.pointCount} điểm đã nhập.` : undefined}>
      <p className="form-hint">Giải mã tệp nhật ký bay hộp đen (TXT/BBL), chọn đoạn dữ liệu hợp lệ rồi nhập vào hệ thống. Lần nhập mới sẽ thay thế toàn bộ nhật ký bay hiện có của nhiệm vụ, không cộng dồn.</p>
      <Flex wrap align="center" gap="middle">
        <input type="file" accept=".txt,.bbl,.csv" disabled={normalizeMutation.isPending} onChange={event => setLogFile(event.target.files?.[0] ?? null)} />
        <Button disabled={!logFile} loading={normalizeMutation.isPending} onClick={() => normalizeMutation.mutate()}>Giải mã nhật ký bay</Button>
      </Flex>
      {normalizeMutation.error ? <Alert type="error" showIcon message={missionError(normalizeMutation.error)} /> : null}
      {normalized ? <>
        <Table<TelemetrySegment> size="small" rowKey="segmentIndex" dataSource={normalized.segments} pagination={false}
          rowSelection={{ selectedRowKeys: selectedSegmentIndexes, onChange: keys => setSelectedSegmentIndexes(keys as number[]), getCheckboxProps: segment => ({ disabled: !segment.fitsPointCountLimit }) }}
          columns={[
            { title: 'Đoạn bay', dataIndex: 'segmentIndex' },
            { title: 'Số điểm', render: (_, segment) => `${segment.pointCount} (gốc ${segment.sourcePointCount}, loại ${segment.rejectedPointCount})` },
            { title: 'Thời gian', render: (_, segment) => segment.firstRecordedAt && segment.lastRecordedAt ? dateTimeRangeLabel(segment.firstRecordedAt, segment.lastRecordedAt) : '—' },
            { title: 'Hợp lệ để nhập', render: (_, segment) => <Tag color={segment.fitsPointCountLimit ? 'success' : 'default'}>{segment.fitsPointCountLimit ? 'Đạt' : 'Không đạt (2–50.000 điểm)'}</Tag> },
          ]} />
        {importResult ? <StatusNote tone="success" title={importResult.reusedOperation ? 'Nhật ký bay đã được ghi nhận từ trước' : 'Đã nhập nhật ký bay'} description={`${importResult.pointCount} điểm · phiên bản nhiệm vụ mới: v${importResult.missionVersion}.`} /> : null}
        {importMutation.error ? <Alert type="error" showIcon message={missionError(importMutation.error)} /> : null}
        {!v3Capture || telemetryEligible ? <Button type="primary" disabled={selectedSegmentIndexes.length === 0 || (v3Capture && uploadMutation.isPending)} loading={importMutation.isPending} onClick={() => importMutation.mutate()}>Nhập nhật ký bay đã chọn</Button> : null}
      </> : null}
    </StepSection> : null}
    {v3Capture && postFlight ? <StepSection title="Chốt & duyệt dữ liệu đầu vào" status={orthophotoEligible || diseaseInputApproved || captureAccepted ? 'done' : 'active'} summary="Đã duyệt bộ dữ liệu đầu vào."
      actions={canReplaceApprovedInput && captureOrder.data && captureAttempt ? <CaptureInputReview key={captureAttempt.captureAttemptId}
        token={token} orderId={captureOrderId} orderVersion={captureOrder.data.orderVersion} attempt={captureAttempt} replaceApprovedInput
        refreshing={captureRefreshing} refresh={refreshReplacementUpload}
        onReopened={() => { setConfirmFreeze(null); freezeMutation.reset(); freezeOperation.current = null }} /> : null}>
      {!readCapture ? <StatusNote title="Chưa tải được dữ liệu lần bay" description="Mở nhiệm vụ từ đơn khảo sát để tải dữ liệu lần bay." extra={<Link to="/manager/orders">Đơn khảo sát được giao</Link>} />
        : captureOrder.isError || captureAttempts.isError ? <SurveyMutationError error={captureOrder.error ?? captureAttempts.error} />
        : captureOrder.isPending || captureAttempts.isPending ? <CommonState type="loading" />
        : !linkedCapture ? <Alert showIcon type="warning" title="Nhiệm vụ không thuộc lần bay của đơn này." />
        : captureAttempt?.status === 'UPLOADED' || (frozenInput && captureAwaitingUpload) ? <Flex vertical gap="middle">
          <StatusNote tone="waiting" title="Đã chốt bộ dữ liệu · Chờ duyệt đầu vào"
            description={frozenInput ? `${frozenInput.totalFileCount} tệp · ${fileSizeLabel(frozenInput.totalSizeBytes)}` : undefined} />
          {captureAwaitingReview && captureOrder.data && captureAttempt
            ? <CaptureInputReview key={captureAttempt.captureAttemptId} token={token} orderId={captureOrderId}
              orderVersion={captureOrder.data.orderVersion} attempt={captureAttempt}
              refreshing={freezeMutation.isPending || captureOrder.isFetching || captureAttempts.isFetching}
              refresh={async () => { await refreshCaptureInput(); setLatest(null) }}
              onReopened={() => {
                freezeMutation.reset(); freezeOperation.current = null
                setUploadResults(null); setSelectedMediaIds([]); setDeletedMediaIds(new Set()); setMediaPage(page => ({ ...page, current: 1 }))
                void client.invalidateQueries({ queryKey: ['mission-media', farmId, missionId] })
              }} />
            : <Space><Button icon={<ReloadOutlined />} loading={captureOrder.isFetching || captureAttempts.isFetching}
              onClick={() => { void refreshCaptureInput() }}>Kiểm tra lại</Button></Space>}
        </Flex>
        : captureFrozen ? <Flex vertical gap="middle">
          <StatusNote tone="success" title="Đã duyệt bộ dữ liệu đầu vào" />
          {captureAccepted ? <StatusNote tone="success" title="Lần bay đã được chấp nhận · Nhiệm vụ hoàn tất"
            description={diseaseCapture ? 'Kết quả nhận diện bệnh đã được chốt trên đơn khảo sát.' : 'Bản đồ của lần bay đã được duyệt. Quay lại đơn khảo sát để chốt kết quả và giải phóng lịch bay.'}
            extra={ownerGuid(captureOrderId) ? <Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(captureOrderId)}`}>Về đơn khảo sát →</Link> : undefined} /> : null}
          {captureCanProcess && !orthophotoEligible && !diseaseReady ? <>
            <StatusNote tone="waiting" title={diseaseCapture ? 'Chờ nhiệm vụ sẵn sàng nhận diện bệnh' : 'Chờ nhiệm vụ sẵn sàng ghép bản đồ'}
              description={`Trạng thái nhiệm vụ: ${missionStatusLabel(status ?? mission.status)}.`} />
            <Space wrap>
              {canRecoverCaptureMission ? <Button type="primary" loading={recoverCaptureMutation.isPending} disabled={captureRefreshing}
                onClick={() => recoverCaptureMutation.mutate()}>{diseaseCapture ? 'Khôi phục để nhận diện bệnh' : 'Khôi phục để ghép bản đồ'}</Button> : null}
              <Button icon={<ReloadOutlined />} loading={captureRefreshing} disabled={recoverCaptureMutation.isPending}
                onClick={async () => {
                  recoverCaptureMutation.reset()
                  await refreshCaptureInput()
                  setLatest(null)
                }}>Kiểm tra lại</Button>
            </Space>
            <SurveyMutationError error={recoverCaptureMutation.error} />
          </> : null}
        </Flex>
        : captureAwaitingUpload ? <Flex vertical gap="middle">
          {readinessQuery.isPending ? <CommonState type="loading" /> : null}
          {readinessQuery.isError ? <SurveyMutationError error={readinessQuery.error} /> : null}
          {readinessQuery.isSuccess && readiness ? <>
            <dl className="detail-list">
              <div><dt>Ảnh gốc</dt><dd>{readiness.rawImageCount}</dd></div>
              <div><dt>Video gốc</dt><dd>{readiness.rawVideoCount}</dd></div>
              <div><dt>Điểm telemetry</dt><dd>{readiness.telemetryPointCount}</dd></div>
            </dl>
            {readiness.hasActiveUploadSessions ? <Alert showIcon type="warning" title="Còn phiên tải tệp đang mở. Tải lại sau khi các tệp được xử lý." /> : null}
            {readiness.rawImageCount === 0 ? <p className="form-hint">{diseaseCapture ? 'Tải ảnh gốc của chuyến bay bệnh để chạy nhận diện.' : 'Tải ảnh gốc của lần bay để làm bản đồ.'}</p> : null}
            {readiness.telemetryPointCount < 2 ? <Alert showIcon type="warning" title="Cần nhập telemetry trước khi chốt"
              description="Giải mã log Blackbox của lần bay, chọn segment hợp lệ và bấm Import telemetry đã chọn." /> : null}
          </> : null}
          <Space wrap>
            <Button icon={<ReloadOutlined />} disabled={freezeMutation.isPending} onClick={() => { void refreshCaptureInput() }}>Kiểm tra lại</Button>
            <Button type="primary" disabled={!canFreeze} loading={freezeMutation.isPending} onClick={() => {
              if (canFreeze && readiness && captureOrder.data && captureAttempt) setConfirmFreeze({
                missionVersion: readiness.missionVersion, orderVersion: captureOrder.data.orderVersion, attemptVersion: captureAttempt.version,
              })
            }}>Chốt bộ dữ liệu</Button>
          </Space>
        </Flex> : <p className="form-hint">Lần bay đang ở bước {captureAttempt?.status ? captureAttemptStatusLabels[captureAttempt.status] : 'chưa xác định'}.</p>}
      {!confirmFreeze ? <SurveyMutationError error={freezeMutation.error} /> : null}
    </StepSection> : null}
    <Modal open={!!confirmFreeze} title="Chốt bộ dữ liệu đầu vào" okText="Chốt bộ dữ liệu" cancelText="Quay lại"
      confirmLoading={freezeMutation.isPending} closable={!freezeMutation.isPending} mask={{ closable: !freezeMutation.isPending }}
      cancelButtonProps={{ disabled: freezeMutation.isPending }} okButtonProps={{ disabled: !canFreeze || freezeSnapshotChanged }}
      onCancel={() => { if (!freezeMutation.isPending) setConfirmFreeze(null) }}
      onOk={() => {
        if (!canFreeze || freezeSnapshotChanged || freezing.current) return
        freezing.current = true
        freezeMutation.mutate()
      }}>
      <p>Kiểm tra ảnh và telemetry trước khi chốt danh sách tệp. Sau bước này, lần bay chuyển sang chờ duyệt.</p>
      {freezeSnapshotChanged ? <Alert showIcon type="warning" title="Dữ liệu vừa thay đổi. Đóng hộp thoại và kiểm tra lại." /> : null}
      <SurveyMutationError error={freezeMutation.error} />
    </Modal>
    {!v3Capture && (uploading || orthophotoEligible) ? <StepSection title="Hoàn tất upload" status={uploading ? 'active' : 'done'}>
      {!uploading ? <p className="form-hint">Đã hoàn tất upload.</p>
        : readinessQuery.isPending ? <CommonState type="loading" />
        : readinessQuery.isError ? <CommonState type="error" description={missionError(readinessQuery.error)} retry={() => readinessQuery.refetch()} />
        : readinessQuery.data ? <>
          <dl className="detail-list">
            <div><dt>Ảnh gốc</dt><dd>{readinessQuery.data.rawImageCount}</dd></div>
            <div><dt>Video gốc</dt><dd>{readinessQuery.data.rawVideoCount}</dd></div>
            <div><dt>Điểm telemetry</dt><dd>{readinessQuery.data.telemetryPointCount}</dd></div>
            <div><dt>Phiên upload đang mở</dt><dd>{readinessQuery.data.hasActiveUploadSessions ? 'Có' : 'Không'}</dd></div>
          </dl>
          {readinessQuery.data.blockers.length > 0 ? <Alert type="warning" showIcon message="Chưa thể hoàn tất upload" description={<ul>{readinessQuery.data.blockers.map(code => <li key={code}>{uploadBlockerLabel(code)}</li>)}</ul>} /> : null}
          {finalizeMutation.error ? <Alert type="error" showIcon message={missionError(finalizeMutation.error)} /> : null}
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => { void readinessQuery.refetch() }}>Kiểm tra lại</Button>
            <Button type="primary" disabled={!readinessQuery.data.canFinalize || readinessQuery.data.blockers.length > 0} loading={finalizeMutation.isPending} onClick={() => finalizeMutation.mutate()}>Hoàn tất upload</Button>
          </Space>
        </> : null}
    </StepSection> : null}
    {canResetUpload ? <section className="resource-panel">
      <div className="resource-panel-heading"><div><strong>Xóa & tải lại dữ liệu bay</strong><span>Xóa toàn bộ ảnh/video đã tải lên và đưa nhiệm vụ về lại "Đang tải lên" để nạp lại từ đầu. Dùng khi lỡ tải nhầm ảnh khiến gắn tọa độ/ghép bản đồ lỗi. Không thể hoàn tác.</span></div></div>
      <Button danger onClick={() => setAction(resetUploadAction())}>Xóa & tải lại từ đầu</Button>
    </section> : null}
    {orthophotoEligible ? <StepSection title="Ghép bản đồ trực giao" status={orthophotoStatusQuery.data?.status === 'COMPLETED' ? 'done' : 'active'} summary={orthophotoStatusQuery.data?.previewUrl ? 'Đã ghép xong.' : undefined}>
      {canStartOrthophoto ? <>
        <p className="form-hint">Gửi toàn bộ ảnh gốc đã upload sang Metashape (mặc định) hoặc OpenDroneMap để ghép thành bản đồ trực giao.</p>
        <Space direction="vertical">
          <Radio.Group disabled={processMutation.isPending} value={engine} onChange={event => setEngine(event.target.value)} options={[{ value: 'metashape', label: 'Metashape' }, { value: 'odm', label: 'OpenDroneMap (ODM)' }]} />
          {processMutation.error ? <Alert type="error" showIcon message={missionError(processMutation.error)} /> : null}
          <Button type="primary" loading={processMutation.isPending} onClick={() => processMutation.mutate()}>Ghép bản đồ</Button>
        </Space>
      </> : null}
      {orthophotoProcessing || orthophotoStatusQuery.data ? <>
        <Divider />
        {orthophotoStatusQuery.isPending ? <CommonState type="loading" />
          : orthophotoStatusQuery.isError ? <CommonState type="error" description={missionError(orthophotoStatusQuery.error)} retry={() => orthophotoStatusQuery.refetch()} />
          : orthophotoStatusQuery.data ? <>
            <Space><Tag color={orthophotoStatusQuery.data.status === 'COMPLETED' ? 'success' : orthophotoStatusQuery.data.status === 'ERROR' || orthophotoStatusQuery.data.status === 'FAILED' ? 'error' : 'processing'}>{orthophotoStatusLabel(orthophotoStatusQuery.data.status)}</Tag>
              {!isOrthophotoTerminal(orthophotoStatusQuery.data.status) ? <span className="form-hint">{orthophotoStatusQuery.data.progress}%{orthophotoStatusQuery.data.stage ? ` · ${orthophotoStatusQuery.data.stage}` : ''}</span> : null}
              <Button size="small" icon={<ReloadOutlined />} onClick={() => { void orthophotoStatusQuery.refetch() }}>Kiểm tra ngay</Button>
            </Space>
            {orthophotoStatusQuery.data.errorMessage ? <Alert type="error" showIcon message={orthophotoStatusQuery.data.errorMessage} /> : null}
            {orthophotoStatusQuery.data.status === 'COMPLETED' ? <>
              {orthophotoStatusQuery.data.previewUrl && orthophotoStatusQuery.data.bounds
                // Có bounds → bản đồ tương tác ở mục "Vẽ ranh giới vườn" bên dưới đã hiển thị chính ảnh này rồi, nên không hiện lại ảnh ở đây nữa (tránh lặp).
                ? <p className="form-hint">Xem ảnh đầy đủ và chọn ranh giới ở mục "Vẽ ranh giới vườn & chia mảnh ảnh" bên dưới.</p>
                : orthophotoStatusQuery.data.previewUrl ? <p><img src={orthophotoStatusQuery.data.previewUrl} alt="Bản đồ trực giao" style={{ maxWidth: '100%' }} /></p> : null}
              {orthophotoStatusQuery.data.tifUrl ? <div><Button onClick={() => window.open(orthophotoStatusQuery.data!.tifUrl!, '_blank', 'noopener,noreferrer')}>Tải GeoTIFF</Button></div> : null}
              {!orthophotoStatusQuery.data.bounds ? <Alert style={{ marginTop: 12 }} type="warning" showIcon message="Chưa thể vẽ ranh giới" description="Ảnh đã ghép xong nhưng dịch vụ xử lý ảnh không trả về tọa độ góc bản đồ (bounds) — thường do ảnh gốc thiếu dữ liệu GPS/telemetry hợp lệ để định vị. Không thể vẽ ranh giới chính xác nếu thiếu tọa độ thật. Kiểm tra lại telemetry đã import (nhiệm vụ 9), hoặc liên hệ đội BE kiểm tra kết quả xử lý ảnh của nhiệm vụ này." /> : null}
            </> : null}
          </> : null}
      </> : null}
    </StepSection> : null}
    {!diseaseCapture && !isPlantHealth && orthophotoStatusQuery.data?.status === 'COMPLETED' && orthophotoStatusQuery.data.previewUrl && orthophotoStatusQuery.data.bounds ? <StepSection title={followUpCapture ? 'Ranh giới vườn & chia mảnh ảnh' : 'Vẽ ranh giới vườn & chia mảnh ảnh'} status={sliceResult && !followUpTilingStale ? 'done' : 'active'} summary={sliceResult ? `${sliceResult.totalTiles} mảnh ảnh đã cắt.` : undefined}>
      <p className="form-hint">{followUpCapture ? 'Dùng ranh giới đã duyệt của vườn để chia mảnh ảnh. Ranh giới không chỉnh sửa ở bước này.' : 'Nhấn lên ảnh để thêm điểm ranh giới. Từ 3 điểm trở lên tự khép kín. Khóa viền trước khi chia mảnh ảnh.'}</p>
      <BoundaryTilingPanel key={`${missionId}:${tilingJob?.jobId ?? 'new'}:${followUpBoundary?.id ?? ''}`} previewUrl={orthophotoStatusQuery.data.previewUrl} bounds={orthophotoStatusQuery.data.bounds}
        job={tilingJob} editing={editingTiling} loading={tilingQuery.isPending}
        submitting={sliceMutation.isPending} submitError={sliceMutation.error}
        statusError={tilingQuery.error} checking={tilingQuery.isFetching} onRefresh={() => { sliceMutation.reset(); void tilingQuery.refetch() }}
        disabled={publishPlantGpsMutation.isPending || markCaptureBoundaryMutation.isPending || detectMutation.isPending || isMissionYoloActive(yoloJob)}
        approvedBoundary={v3Capture ? farmContextQuery.data?.approvedBoundary?.geometry?.coordinates : undefined}
        prefillFromApproved={followUpCapture && !farmContextQuery.isPending}
        onSlice={polygon => sliceMutation.mutate(polygon)}
        onUnlock={() => {
          setTilingEditJobId(tilingJob?.jobId ?? null)
          setJobDetection(null)
          setPublishResult(null)
          setBoundaryUpdateResult(null)
          sliceMutation.reset()
          publishPlantGpsMutation.reset()
          markCaptureBoundaryMutation.reset()
        }} />
      {sliceResult ? <p className="form-hint">Đã sẵn sàng {sliceResult.totalTiles} tile để nhận diện cây ở bước tiếp theo.</p> : null}
    </StepSection> : null}
    {completedTiling && orthophotoStatusQuery.data?.previewUrl && orthophotoStatusQuery.data.bounds ? <StepSection title={v3Capture ? 'Nhận diện cây tự động (AI)' : 'Nhận diện cây tự động & xuất tọa độ'} status={publishResult ? 'done' : 'active'} summary={publishResult ? `Đã gửi bản nháp bản đồ (${publishResult.status}).` : yoloResult ? `${yoloResult.totalUniqueTrees} cây đã nhận diện.` : undefined}>
      <p className="form-hint">Chạy nhận diện trong phạm vi ranh giới đã khóa. Có thể chọn lại cây neo (Hàng 1 - Cột 1) từ kết quả lần chạy trước rồi chạy lại để đánh số đúng theo thực địa.</p>
      <YoloDetectionPanel key={completedTiling.jobId} token={token} farmId={farmId} missionId={missionId} tilingJobId={completedTiling.jobId}
        previewUrl={orthophotoStatusQuery.data.previewUrl} bounds={orthophotoStatusQuery.data.bounds}
        boundaryPolygon={completedTiling.polygon} job={yoloJob} result={yoloResult}
        loading={yoloQuery.isPending} checking={yoloQuery.isFetching} starting={detectMutation.isPending}
        statusError={yoloQuery.error} startError={detectMutation.error}
        disabled={publishPlantGpsMutation.isPending || markCaptureBoundaryMutation.isPending}
        onRefresh={() => { detectMutation.reset(); void yoloQuery.refetch() }}
        onRun={options => detectMutation.mutate(options)}
        onEdit={result => { if (yoloJob) setJobDetection({ jobId: yoloJob.jobId, result }) }} />
      {yoloResult && !detectMutation.isPending ? <>
        <p className="form-hint">Kết quả gần nhất: {yoloResult.totalUniqueTrees} cây, {yoloResult.totalMissingTrees} vị trí thiếu — dùng ở bước lưu nháp GPS cây tiếp theo.</p>
        <Button onClick={downloadTreesCsv}>Tải CSV kết quả cây</Button>
        <Divider />
        <div className="resource-panel-heading"><div>
          <strong>{v3Capture ? 'Gửi GPS để duyệt bản đồ' : 'Đưa vào hệ thống chính thức'}</strong>
          <span>{v3Capture ? 'Lưu tọa độ từ kết quả nhận diện và gửi sang bước duyệt nội bộ bản đồ.' : 'Lưu nháp lại danh sách cây ở trên rồi gửi yêu cầu publish cho đơn khảo sát. Chỉ áp dụng cho nhiệm vụ Khảo sát bản đồ nền.'}</span>
        </div></div>
        {captureMayMarkBoundary ? <Flex vertical gap="middle">
          <StatusNote tone="waiting" title="Cần xác nhận ranh giới của đơn khảo sát lần đầu"
            description={captureVertices
              ? `Dùng ${captureVertices.length} điểm đã vẽ làm ranh giới chính thức của nông trại và lần bay.`
              : 'Quay lại bản đồ và vẽ ít nhất 3 điểm khác nhau theo thứ tự quanh vườn. Sau đó cắt tiles và chạy YOLO lại.'} />
          <Space wrap>
            <Popconfirm title="Dùng vùng đã vẽ làm ranh giới chính thức?" okText="Xác nhận" cancelText="Quay lại"
              disabled={!canMarkCaptureBoundary || markCaptureBoundaryMutation.isPending}
              onConfirm={() => markCaptureBoundaryMutation.mutate()}>
              <Button disabled={!canMarkCaptureBoundary} loading={markCaptureBoundaryMutation.isPending}>Xác nhận ranh giới</Button>
            </Popconfirm>
          </Space>
          <SurveyMutationError error={markCaptureBoundaryMutation.error ?? farmContextQuery.error} />
        </Flex> : null}
        {v3Capture && !captureMayMarkBoundary && !captureBoundaryBound ? <Alert showIcon type="warning" title="Đơn khảo sát chưa có ranh giới đã gắn với lần bay." /> : null}
        {followUpTilingStale ? <Alert showIcon type="warning" title="Kết quả YOLO đang dựa trên vùng cắt khác ranh giới đã duyệt"
          description="Cắt lại tiles theo ranh giới đã duyệt ở bước trên và chạy YOLO lại trước khi gửi GPS." /> : null}
        {followUpCapture && captureBoundaryBound ? <StatusNote tone="success" title="Đang dùng ranh giới đã duyệt của vườn"
          description={`Đơn khảo sát lần sau dùng ranh giới đã duyệt${followUpBoundary ? ` (phiên bản ${followUpBoundary.versionNumber})` : ''}, không cần xác nhận ranh giới mới. Gửi GPS để duyệt bản đồ.`} /> : null}
        <div className="gps-grid-card">
          <div className="gps-grid-card-head">
            <strong>{savedGrid ? 'Thông số đã lưu trên bản nháp' : 'Thông số gợi ý từ YOLO'}</strong>
            {canReadDraftGrid ? <Button size="small" icon={<ReloadOutlined />} loading={draftGridQuery.isFetching} disabled={publishPlantGpsMutation.isPending}
              onClick={() => { void draftGridQuery.refetch() }}>Kiểm tra bản nháp</Button> : null}
          </div>
          <div className="gps-grid-metrics">
            <span>Khoảng cách hàng <strong>{gridValue(displayedGrid.rowSpacingM, ' m')}</strong></span>
            <span>Khoảng cách cây <strong>{gridValue(displayedGrid.plantSpacingM, ' m')}</strong></span>
            <span>Góc lưới <strong>{gridValue(displayedGrid.gridBearingDeg, '°')}</strong></span>
          </div>
          {currentMapDraft?.sourceMissionId && !savedGrid ? <p className="form-hint">Bản nháp đang mở thuộc lần bay khác.</p> : null}
          {savedGrid && publishResult && boundaryUpdateResult?.processingJobId !== savedGrid.jobId
            ? <p className="form-hint">Các số trên thuộc lần gửi GPS đã tạo bản nháp đang mở.</p> : null}
          {canReadDraftGrid && draftGridMissing ? <p className="form-hint">Chưa có bản nháp để đọc thông số đã lưu.</p> : null}
          {canReadDraftGrid && draftGridError && !draftGridMissing ? <SurveyMutationError error={draftGridError} /> : null}
          <details><summary>Chỉnh thông số dự phòng</summary>
            <p className="form-hint">Máy chủ dùng mỗi giá trị dự phòng khi dữ liệu tọa độ chưa đủ để tính thông số tương ứng.</p>
            <Form layout="inline" className="workflow-toolbar">
              <Form.Item label="Khoảng cách hàng (m)" htmlFor="gps-row-spacing"><InputNumber id="gps-row-spacing" min={0.1} step={0.1} value={rowSpacingM} disabled={publishPlantGpsMutation.isPending} onChange={setRowSpacingOverride} /></Form.Item>
              <Form.Item label="Khoảng cách cây (m)" htmlFor="gps-plant-spacing"><InputNumber id="gps-plant-spacing" min={0.1} step={0.1} value={plantSpacingM} disabled={publishPlantGpsMutation.isPending} onChange={setPlantSpacingOverride} /></Form.Item>
              <Form.Item label="Góc lưới (độ)" htmlFor="gps-grid-bearing"><InputNumber id="gps-grid-bearing" min={0} max={359.9} step={1} value={gridBearingDeg} disabled={publishPlantGpsMutation.isPending} onChange={setBearingOverride} /></Form.Item>
            </Form>
          </details>
        </div>
        {!v3Capture && !isBaselineMapping ? <Alert type="warning" showIcon message="Nhiệm vụ này không phải Khảo sát bản đồ nền — yêu cầu sẽ bị từ chối." /> : null}
        {!v3Capture && isBaselineMapping && farmBoundaryMissing ? <StatusNote title="Nông trại này chưa có ranh giới nào" description="Ranh giới đã vẽ ở bước trên sẽ được dùng để set luôn ranh giới chính thức của nông trại khi bấm nút bên dưới." /> : null}
        {publishPlantGpsMutation.error ? <Alert type="error" showIcon message={publishPlantGpsError(publishPlantGpsMutation.error)} /> : null}
        {publishResult ? <StatusNote tone="success" title={v3Capture ? 'Đã gửi GPS để duyệt bản đồ' : `Đã gửi yêu cầu (${publishResult.status})`}
          description={v3Capture ? <Link to={`/manager/farms/${encodeURIComponent(farmId)}/base-map-drafts?surveyOrderId=${encodeURIComponent(captureOrderId)}`}>Mở trang duyệt bản đồ →</Link> :
            `messageId: ${publishResult.messageId} — hệ thống xử lý không đồng bộ, kiểm tra lại sau ít phút.`} /> : null}
        {boundaryUpdateResult?.boundaryId ? <StatusNote tone="success" title="Đã set ranh giới nông trại" description={`boundaryId: ${boundaryUpdateResult.boundaryId} · phiên bản ${boundaryUpdateResult.boundaryVersionNumber} · ${boundaryUpdateResult.boundaryPointCount} điểm.`} /> : null}
        <div className="gps-publish-actions">
          {v3Capture && savedGrid && !publishResult ? (
            <Link className="primary-action-link" to={`/manager/farms/${encodeURIComponent(farmId)}/base-map-drafts?surveyOrderId=${encodeURIComponent(captureOrderId)}`}>
              Mở trang duyệt bản đồ →
            </Link>
          ) : null}
          <Button
            type={v3Capture && (savedGrid || publishResult) ? 'default' : 'primary'}
            disabled={v3Capture && (!canPublishCaptureGps || markCaptureBoundaryMutation.isPending)}
            loading={publishPlantGpsMutation.isPending}
            onClick={() => publishPlantGpsMutation.mutate()}
          >
            {v3Capture ? (savedGrid || publishResult ? 'Gửi lại GPS' : 'Gửi GPS để duyệt') : 'Đưa vào hệ thống chính thức'}
          </Button>
        </div>
      </> : null}
    </StepSection> : null}
    {diseaseReady ? <StepSection title="Nhận diện bệnh" status="active">
      <p className="form-hint">Dùng ảnh đã duyệt của chuyến bay bệnh và bản đồ từ chuyến bay map.</p>
      <Link className="workflow-detail-link" to={`/manager/orders/${encodeURIComponent(captureOrderId)}/result-review`}>Mở bước nhận diện và duyệt bệnh →</Link>
    </StepSection> : null}
    {!diseaseCapture && !isPlantHealth ? <section className="resource-panel workflow-section">
      <div className="resource-panel-heading"><div><strong>GPS cây</strong><span>Lưu sẽ thay toàn bộ danh sách hiện có, không cộng dồn.</span></div>
        <Button disabled={publishPlantGpsMutation.isPending} onClick={() => setPastingPlantGps(true)}>Dán danh sách cây</Button>
      </div>
      {plantGpsQuery.isError && isNotFound(plantGpsQuery.error) ? <CommonState type="empty" title="Nhiệm vụ này không áp dụng GPS cây" />
        : plantGpsQuery.isError ? <CommonState type="error" description={missionError(plantGpsQuery.error)} retry={() => plantGpsQuery.refetch()} />
        : <details>
          <summary>{plantGpsQuery.isPending ? 'Đang tải danh sách cây…' : `Xem danh sách (${plantGpsQuery.data?.trees.length ?? 0} cây)`}</summary>
          <Table<PlantGpsTree> size="small" rowKey="treeId" loading={plantGpsQuery.isPending} dataSource={plantGpsQuery.data?.trees ?? []} pagination={false} locale={{ emptyText: 'Chưa có cây nào được lưu.' }} columns={[
          { title: 'Mã cây', dataIndex: 'treeId' },
          { title: 'Hàng · Cột', render: (_, tree) => `${tree.row} · ${tree.col}` },
          { title: 'Tọa độ', render: (_, tree) => `${tree.latitude.toFixed(6)}, ${tree.longitude.toFixed(6)}` },
          { title: 'Độ tin cậy', render: (_, tree) => tree.confidence.toFixed(2) },
          { title: 'Trạng thái', render: (_, tree) => <Tag color={tree.status === 'DETECTED' ? 'success' : 'default'}>{tree.status === 'DETECTED' ? 'Phát hiện' : 'Thiếu'}</Tag> },
          { title: 'Nguồn', dataIndex: 'source' },
        ]} />
        </details>}
    </section> : null}
    {canDetectDiseases && status !== 'COMPLETED' ? <PlantHealthProcessingPanel key={missionId} token={token} farmId={farmId} missionId={missionId} missionCode={mission.missionCode} surveyOrderId={latest?.surveyOrderId} boundary={farmContextQuery.data?.approvedBoundary?.geometry ?? null} disabled={farmContextQuery.isPending || farmContextQuery.isFetching || farmContextQuery.isError} /> : null}
    {!v3Capture && (draft || scheduled || inFlight || flightFailed) ? <section className="resource-panel">
      <h2>Thao tác khác</h2>
      <Space wrap>
        {draft || scheduled ? <Button danger onClick={() => setAction(cancelAction())}>Hủy nhiệm vụ</Button> : null}
        {scheduled || flightFailed ? <Button onClick={() => setRescheduling(true)}>Lên lịch lại</Button> : null}
        {inFlight ? <Button danger onClick={() => setAction(failFlightAction())}>Báo lỗi chuyến bay</Button> : null}
      </Space>
    </section> : null}
    {rescheduling && version !== undefined ? <RescheduleMissionModal token={token} farmId={farmId} missionId={missionId} currentVersion={version} currentDroneId={mission.droneId}
      close={() => setRescheduling(false)} onRescheduled={async result => { await refreshAfter(result); void message.success('Đã lên lịch lại nhiệm vụ bay.') }} /> : null}
    {!diseaseCapture && !isPlantHealth && pastingPlantGps ? <PlantGpsPasteModal token={token} farmId={farmId} missionId={missionId} close={() => setPastingPlantGps(false)}
      onSaved={async result => { gpsDraftOperation.current = null; await client.invalidateQueries({ queryKey: ['mission-plant-gps', farmId, missionId] }); void message.success(`Đã lưu ${result.savedCount} cây.`) }} /> : null}
    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}
  </>
}
