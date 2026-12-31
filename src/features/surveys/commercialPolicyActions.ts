import { text, type Action, type Field, type Values } from '../../management/actions'

import {
  bundleStream, getCommercialPolicies, serviceCodes, writeCommercialPolicy,
  type Bundle, type CommercialPolicies, type CommercialService, type Price, type Revision, type ServiceCode, type Version,
} from './commercialPoliciesApi'
import type { OperationalWindowsFields, ServicePricingFields } from './pricingApi'

export const serviceNames: Record<ServiceCode, string> = { MAP: 'Bản đồ nền', COMBO: 'Bản đồ nền và sàng lọc sức khỏe cây' }
const ZERO_GUID = '00000000-0000-0000-0000-000000000000'
const BOOTSTRAP_SERVICES: Record<ServiceCode, { name: string; description: string }> = {
  MAP: {
    name: 'Bản đồ nền (MAP)',
    description: 'Bay drone đo vẽ ranh giới vườn, đếm trụ và tạo bản đồ trực ảnh độ phân giải cao.',
  },
  COMBO: {
    name: 'Bản đồ nền & sàng lọc sức khỏe cây (COMBO)',
    description: 'Gói trọn gói lập bản đồ số hóa trụ kết hợp phân tích AI phát hiện sớm bệnh trên cây.',
  },
}

const auditFields: Field[] = [
  { key: 'reason', label: 'Lý do thay đổi', max: 100 },
  { key: 'evidence', label: 'Tham chiếu tài liệu', max: 500, optional: true },
]
const audit = (values: Values) => ({ reasonCode: text(values, 'reason'), evidenceReference: text(values, 'evidence') || null })
const detailsFields = (name: string, description: string, max: number): Field[] => [
  { key: 'name', label: 'Tên dịch vụ', value: name, max: 150 },
  { key: 'description', label: 'Mô tả', kind: 'multiline', value: description, max },
]
const details = (v: Values) => ({ name: text(v, 'name'), description: text(v, 'description') })

function integerField(key: string, label: string, value?: number | null): Field {
  return { key, label, kind: 'number', value: value?.toString() }
}
function integer(v: Values, key: string, label: string, min: number, max: number) {
  const value = text(v, key)
  const amount = Number(value)
  if (!/^\d+$/.test(value) || amount < min || amount > max) {
    throw new Error(`${label} phải là số nguyên từ ${min.toLocaleString('vi-VN')} đến ${max.toLocaleString('vi-VN')}.`)
  }
  return amount
}
const select = (key: string, label: string, options: NonNullable<Field['options']>, value?: string): Field =>
  ({ key, label, kind: 'select', options, value })

function boolField(key: string, label: string, value?: boolean, yes = 'Có', no = 'Không'): Field {
  return select(key, label, [{ label: yes, value: 'true' }, { label: no, value: 'false' }], value?.toString())
}
const checked = (v: Values, key: string) => text(v, key) === 'true'

export const isEffective = (version: Version | undefined, now: number) =>
  version != null && Date.parse(version.effectiveFrom) <= now && (version.effectiveTo == null || Date.parse(version.effectiveTo) > now)

export function createServiceAction(token: string, code: ServiceCode): Action {
  return {
    title: `Tạo dịch vụ ${code}`,
    fields: detailsFields(serviceNames[code], '', 4000),
    run: v => writeCommercialPolicy('services', token, { code, activateImmediately: true, ...details(v) }),
  }
}

export function revisionAction(token: string, service: CommercialService, revision?: Revision): Action {
  return {
    title: `Ban hành nội dung dịch vụ · ${service.code}`,
    description: 'Nội dung mới chỉ áp dụng sau khi bạn ban hành và kích hoạt gói chính sách mới. Trước đó, dịch vụ vẫn dùng nội dung của gói đang kích hoạt.',
    fields: [...detailsFields(revision?.name ?? service.name, (revision?.description ?? service.description).slice(0, 2000), 2000), ...auditFields],
    run: v => writeCommercialPolicy('revisions', token, {
      surveyServiceId: service.id,
      mapsPoles: true,
      screensDisease: service.code === 'COMBO',
      expectedLatestVersionNumber: revision?.versionNumber ?? 0,
      ...details(v), ...audit(v),
    }),
  }
}

export function priceAction(token: string, service: CommercialService, price?: Price): Action {
  const combo = service.code === 'COMBO'
  const maxPrice = 1_000_000_000
  const fields = combo ? [
    integerField('mappingPrice', 'Đơn giá bản đồ (VND/trụ)', price?.mappingPricePerPole),
    integerField('plantHealthPrice', 'Đơn giá sàng lọc bệnh (VND/trụ)', price?.plantHealthPricePerPole),
  ] : [integerField('price', 'Đơn giá (VND/trụ)', price?.pricePerPole)]

  return {
    title: `Đơn giá khởi tạo · ${service.code}`,
    description: combo ? `${bundleOnlyNote} Hệ thống cộng hai đơn giá để lưu tổng đơn giá COMBO.` : bundleOnlyNote,
    fields: [...fields, ...auditFields],
    run: v => {
      const request = { surveyServiceId: service.id, currency: 'VND' as const, expectedLatestPriceVersion: price?.versionNumber ?? 0, ...audit(v) }
      if (!combo) {
        return writeCommercialPolicy('prices', token, { ...request, pricePerPole: integer(v, 'price', 'Đơn giá', 1, maxPrice) })
      }
      const mappingPricePerPole = integer(v, 'mappingPrice', 'Đơn giá bản đồ', 1, maxPrice)
      const plantHealthPricePerPole = integer(v, 'plantHealthPrice', 'Đơn giá sàng lọc bệnh', 1, maxPrice)
      const pricePerPole = mappingPricePerPole + plantHealthPricePerPole
      if (pricePerPole > maxPrice) throw new Error('Tổng đơn giá COMBO tối đa 1.000.000.000 VND/trụ.')
      return writeCommercialPolicy('prices', token, { ...request, pricePerPole, mappingPricePerPole, plantHealthPricePerPole })
    },
  }
}

// Bảng giá V3 (pricing-config) là nguồn sự thật; các API cũ chỉ còn để có đủ id khi khởi tạo bundle.
export const bundleOnlyNote = 'Chỉ dùng để khởi tạo gói chính sách (bundle). Số tiền thực tế lấy từ Bảng giá & phí di chuyển.'
const policyDescription = `${bundleOnlyNote} Phiên bản mới cần được đưa vào một gói chính sách mới và kích hoạt.`

export function policyActions(
  token: string,
  { deposits: [deposit], claims: [claim], cancellations: [cancellation] }: CommercialPolicies,
  cancellationCutoffHours = 24,
) {
  const cutoffHours = Math.min(168, Math.max(0, Math.round(cancellation?.ownerCancellationCutoffHours ?? cancellationCutoffHours)))
  return {
    deposit: {
      title: 'Ban hành chính sách cọc',
      description: policyDescription,
      fields: [integerField('amount', 'Tiền cọc cố định (VND)', deposit?.amount), ...auditFields],
      run: v => writeCommercialPolicy('deposit-policies', token, {
        amount: integer(v, 'amount', 'Tiền cọc', 1, 1_000_000_000), currency: 'VND', expectedLatestVersion: deposit?.versionNumber ?? 0, ...audit(v),
      }),
    },
    claim: {
      title: 'Ban hành chính sách khiếu nại',
      description: policyDescription,
      fields: [
        integerField('days', 'Thời hạn (ngày lịch)', claim?.calendarWindowDays),
        { key: 'timeZone', label: 'Múi giờ IANA', value: claim?.timeZoneId ?? 'Asia/Ho_Chi_Minh', max: 100 },
        boolField('excludeNoticeDate', 'Bỏ qua ngày gửi thông báo khi tính hạn', claim?.excludeNoticeDate),
        ...auditFields,
      ],
      run: v => writeCommercialPolicy('claim-policies', token, {
        calendarWindowDays: integer(v, 'days', 'Thời hạn', 1, 365), timeZoneId: text(v, 'timeZone'),
        excludeNoticeDate: checked(v, 'excludeNoticeDate'), expectedLatestVersion: claim?.versionNumber ?? 0, ...audit(v),
      }),
    },
    cancellation: {
      title: 'Ban hành chính sách hủy đơn & giữ cọc',
      description: `Số tiền hoàn/giữ khi hủy tính theo Bảng giá & phí di chuyển (hủy trước hạn hoàn phí di chuyển, giữ phần cọc trên phí sàn). ${policyDescription}`,
      fields: [
        integerField('noShow', 'Số lần đổi lịch miễn phí khi khách vắng mặt', cancellation?.allowedFreeNoShowReschedules),
        ...auditFields,
      ],
      // BE vẫn yêu cầu đủ các cờ và mốc giờ hủy (OwnerCancellationCutoffHours). Các trường này chỉ để khởi tạo bundle;
      // khi hủy đơn thực tế, BE tính số giữ/hoàn theo Bảng giá & phí di chuyển.
      run: v => writeCommercialPolicy('cancellation-policies', token, {
        refundableBeforeCapture: false, retainDepositAfterCapture: true,
        allowedFreeNoShowReschedules: integer(v, 'noShow', 'Số lần đổi lịch', 0, 100),
        ownerCancellationCutoffHours: cutoffHours,
        operationalPostponementRefundable: false, serviceFailureRefundable: false,
        expectedLatestVersion: cancellation?.versionNumber ?? 0, ...audit(v),
      }),
    },
  } satisfies Record<string, Action>
}

export function bundleAction(token: string, data: CommercialPolicies, now: number): Action | null {
  const [deposit] = data.deposits
  const [claim] = data.claims
  const [cancellation] = data.cancellations
  if (!deposit || !claim || !cancellation || ![deposit, claim, cancellation].every(version => isEffective(version, now))) return null

  const ready = serviceCodes.flatMap(code => {
    const service = data.services.find(item => item.code === code && item.status === 'ACTIVE')
    const revision = data.revisions.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    const price = data.prices.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    return revision && price ? [{ code, revision }] : []
  })
  if (!ready.length) return null

  const choices = ready.map(({ code, revision }) => ({ label: `${code} · v${revision.versionNumber}`, value: revision.id }))
  if (ready.length > 1) choices.push({ label: 'Cả MAP và COMBO', value: 'both' })

  return {
    title: 'Ban hành gói chính sách',
    description: `Gói gồm chính sách cọc v${deposit.versionNumber}, khiếu nại v${claim.versionNumber} và hủy đơn v${cancellation.versionNumber}. Số tiền thực tế lấy từ Bảng giá & phí di chuyển. Sau khi lưu, hãy kích hoạt gói để áp dụng.`,
    fields: [select('services', 'Dịch vụ đưa vào gói', choices, choices.length === 1 ? choices[0].value : undefined), ...auditFields],
    run: v => writeCommercialPolicy('bundle-versions', token, {
      streamKey: bundleStream,
      serviceRevisionIds: text(v, 'services') === 'both' ? ready.map(item => item.revision.id) : [text(v, 'services')],
      depositPolicyId: deposit.id, claimPolicyId: claim.id, cancellationPolicyId: cancellation.id, pricingCurrency: 'VND',
      expectedLatestVersion: data.bundles[0]?.versionNumber ?? 0, ...audit(v),
    }),
  }
}

export function activationAction(token: string, bundle: Bundle, current: CommercialPolicies['activation']): Action {
  return {
    title: `Kích hoạt gói chính sách v${bundle.versionNumber}`,
    description: 'Trang đăng ký nhận yêu cầu mới khi cả ba mục bên dưới được bật.',
    fields: [
      boolField('intake', 'Đăng ký khảo sát công khai', current?.publicIntakeEnabled ?? false, 'Bật', 'Tắt'),
      boolField('capture', 'Thu thập dữ liệu', current?.captureEnabled ?? false, 'Bật', 'Tắt'),
      boolField('release', 'Phát hành kết quả', current?.releaseEnabled ?? false, 'Bật', 'Tắt'),
      ...auditFields,
    ],
    run: v => writeCommercialPolicy('activations', token, {
      targetPolicyVersionId: bundle.id,
      publicIntakeEnabled: checked(v, 'intake'), captureEnabled: checked(v, 'capture'), releaseEnabled: checked(v, 'release'),
      expectedLastDecisionId: current?.lastDecisionId ?? ZERO_GUID,
      decisionReasonCode: text(v, 'reason'), decisionEvidenceReference: text(v, 'evidence') || null,
    }),
  }
}

export function evaluateCommercialState(data: CommercialPolicies | undefined, now: number) {
  if (!data) {
    return {
      latestBundle: undefined,
      activeBundle: undefined,
      activeServiceCodes: [] as ServiceCode[],
      usable: false,
      bookingOpen: false,
      unsyncedCodes: [] as ServiceCode[],
      pendingSync: false,
      canSyncNow: false,
    }
  }
  const latestBundle = data.bundles[0]
  const activeBundle = data.bundles.find(item => item.id === data.activation?.activeBusinessPolicyVersionId)
  const bundleServices = (bundle: Bundle) => bundle.serviceRevisionIds.flatMap(id => {
    const revision = data.revisions.find(item => item.id === id && isEffective(item, now))
    const service = data.services.find(item => item.id === revision?.surveyServiceId && item.status === 'ACTIVE')
    const price = data.prices.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    return service && price ? [service.code as ServiceCode] : []
  })
  const activeServiceCodes = activeBundle ? bundleServices(activeBundle) : []
  const usable = activeBundle != null && isEffective(activeBundle, now)
    && activeServiceCodes.length > 0
    && isEffective(data.deposits.find(item => item.id === activeBundle.surveyDepositPolicyId), now)
    && isEffective(data.claims.find(item => item.id === activeBundle.claimPolicyId), now)
    && isEffective(data.cancellations.find(item => item.id === activeBundle.cancellationPolicyId), now)
  const bookingOpen = Boolean(usable && data.activation?.publicIntakeEnabled && data.activation.captureEnabled && data.activation.releaseEnabled)

  const readyRevisions = serviceCodes.flatMap(code => {
    const service = data.services.find(item => item.code === code && item.status === 'ACTIVE')
    const revision = data.revisions.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    const price = data.prices.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    return revision && price ? [{ code, revision }] : []
  })
  const unsyncedCodes = activeBundle
    ? serviceCodes.filter(code => {
      const service = data.services.find(item => item.code === code && item.status === 'ACTIVE')
      const latestRevision = data.revisions.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
      return latestRevision != null && !activeBundle.serviceRevisionIds.includes(latestRevision.id)
    })
    : []
  const hasEffectivePolicies = data.deposits.some(item => isEffective(item, now))
    && data.claims.some(item => isEffective(item, now))
    && data.cancellations.some(item => isEffective(item, now))
  const pendingSync = activeBundle != null && unsyncedCodes.length > 0
  const canSyncNow = Boolean(pendingSync && data.activation && readyRevisions.length > 0 && hasEffectivePolicies)

  return { latestBundle, activeBundle, activeServiceCodes, usable, bookingOpen, unsyncedCodes, pendingSync, canSyncNow }
}

export async function syncServiceContentBundle(token: string, data: CommercialPolicies, now = Date.now()) {
  const activation = data.activation
  if (!activation) throw new Error('Chưa có gói chính sách đang kích hoạt để đồng bộ.')
  const deposit = data.deposits.find(item => isEffective(item, now))
  const claim = data.claims.find(item => isEffective(item, now))
  const cancellation = data.cancellations.find(item => isEffective(item, now))
  if (!deposit || !claim || !cancellation) {
    throw new Error('Thiếu chính sách dùng chung còn hiệu lực để ban hành gói mới.')
  }
  const serviceRevisionIds = serviceCodes.flatMap(code => {
    const service = data.services.find(item => item.code === code && item.status === 'ACTIVE')
    const revision = data.revisions.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    const price = data.prices.find(item => item.surveyServiceId === service?.id && isEffective(item, now))
    return revision && price ? [revision.id] : []
  })
  if (!serviceRevisionIds.length) {
    throw new Error('Chưa có dịch vụ nào đủ nội dung và đơn giá khởi tạo để ban hành gói mới.')
  }

  await writeCommercialPolicy('bundle-versions', token, {
    streamKey: bundleStream,
    serviceRevisionIds,
    depositPolicyId: deposit.id,
    claimPolicyId: claim.id,
    cancellationPolicyId: cancellation.id,
    pricingCurrency: 'VND',
    expectedLatestVersion: data.bundles[0]?.versionNumber ?? 0,
    reasonCode: 'SYNC_SERVICE_METADATA',
    evidenceReference: null,
  })

  const refreshed = await getCommercialPolicies(token, new AbortController().signal)
  const latestBundle = refreshed.bundles[0]
  const latestActivation = refreshed.activation ?? activation
  if (!latestBundle) throw new Error('Không tìm thấy gói chính sách vừa ban hành.')

  await writeCommercialPolicy('activations', token, {
    targetPolicyVersionId: latestBundle.id,
    publicIntakeEnabled: latestActivation.publicIntakeEnabled,
    captureEnabled: latestActivation.captureEnabled,
    releaseEnabled: latestActivation.releaseEnabled,
    expectedLastDecisionId: latestActivation.lastDecisionId,
    decisionReasonCode: 'ACTIVATE_UPDATED_SERVICE_CONTENT',
    decisionEvidenceReference: null,
  })
}

export type QuickBootstrapPreview = {
  mapPricePerPole: number
  comboPricePerPole: number
  depositAmount: number
  depositRatePercent: number
  mapFloorDeposit: number
  comboFloorDeposit: number
  claimWindowDays: number
  cancellationCutoffHours: number
}

export function computeQuickBootstrapPreview(
  servicePricing: Pick<ServicePricingFields, 'pricePerPole' | 'minTripFeeMap' | 'minTripFeeCombo' | 'depositRateOnFloor'>,
  operationalWindows: Pick<OperationalWindowsFields, 'healthClaimWindowDays' | 'mapClaimWindowDays' | 'cancellationCutoffHours'>,
): QuickBootstrapPreview {
  const mapPricePerPole = Math.min(500_000_000, Math.max(1, Math.round(servicePricing.pricePerPole)))
  const mapFloorDeposit = Math.round(servicePricing.minTripFeeMap * servicePricing.depositRateOnFloor)
  const comboFloorDeposit = Math.round(servicePricing.minTripFeeCombo * servicePricing.depositRateOnFloor)
  const depositRatePercent = Math.round(servicePricing.depositRateOnFloor * 10_000) / 100
  return {
    mapPricePerPole,
    comboPricePerPole: mapPricePerPole * 2,
    depositAmount: Math.min(1_000_000_000, Math.max(1, mapFloorDeposit)),
    depositRatePercent,
    mapFloorDeposit,
    comboFloorDeposit,
    claimWindowDays: Math.min(365, Math.max(1, Math.round(Math.max(operationalWindows.healthClaimWindowDays, operationalWindows.mapClaimWindowDays)))),
    cancellationCutoffHours: Math.min(168, Math.max(0, Math.round(operationalWindows.cancellationCutoffHours))),
  }
}

type ActivationWriteResponse = {
  lastDecisionId?: string
  publicIntakeEnabled?: boolean
  captureEnabled?: boolean
  releaseEnabled?: boolean
}

export async function quickBootstrapCommercialPolicies(
  token: string,
  preview: QuickBootstrapPreview,
  onProgress?: (label: string) => void,
) {
  const fetchFresh = () => getCommercialPolicies(token, new AbortController().signal)
  const runStep = async <T>(stepLabel: string, fn: () => Promise<T>): Promise<T> => {
    onProgress?.(stepLabel)
    try {
      return await fn()
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Không thể xử lý yêu cầu.'
      throw new Error(`${stepLabel} thất bại: ${detail}`)
    }
  }

  let current = await fetchFresh()
  let createdAnyService = false

  for (const code of serviceCodes) {
    if (!current.services.find(item => item.code === code)) {
      await runStep(`Tạo dịch vụ ${code}`, () => writeCommercialPolicy('services', token, {
        code,
        name: BOOTSTRAP_SERVICES[code].name,
        description: BOOTSTRAP_SERVICES[code].description,
        activateImmediately: true,
      }))
      createdAnyService = true
    }
  }

  if (createdAnyService) current = await fetchFresh()

  for (const code of serviceCodes) {
    const service = current.services.find(item => item.code === code)
    if (!service) throw new Error(`Không tìm thấy dịch vụ ${code} sau khi khởi tạo.`)
    const now = Date.now()
    const revisions = current.revisions.filter(item => item.surveyServiceId === service.id)
    if (!revisions.some(item => isEffective(item, now))) {
      await runStep(`Ban hành nội dung dịch vụ ${code}`, () => writeCommercialPolicy('revisions', token, {
        surveyServiceId: service.id,
        name: service.name || BOOTSTRAP_SERVICES[code].name,
        description: (service.description || BOOTSTRAP_SERVICES[code].description).slice(0, 2000),
        mapsPoles: true,
        screensDisease: code === 'COMBO',
        expectedLatestVersionNumber: revisions[0]?.versionNumber ?? 0,
        reasonCode: 'QUICK_BOOTSTRAP',
        evidenceReference: null,
      }))
    }
    const prices = current.prices.filter(item => item.surveyServiceId === service.id)
    if (!prices.some(item => isEffective(item, now))) {
      await runStep(`Thiết lập đơn giá khởi tạo ${code}`, () => writeCommercialPolicy('prices', token, code === 'COMBO'
        ? {
          surveyServiceId: service.id,
          mappingPricePerPole: preview.mapPricePerPole,
          plantHealthPricePerPole: preview.mapPricePerPole,
          pricePerPole: preview.comboPricePerPole,
          currency: 'VND',
          expectedLatestPriceVersion: prices[0]?.versionNumber ?? 0,
          reasonCode: 'QUICK_BOOTSTRAP',
          evidenceReference: null,
        }
        : {
          surveyServiceId: service.id,
          pricePerPole: preview.mapPricePerPole,
          currency: 'VND',
          expectedLatestPriceVersion: prices[0]?.versionNumber ?? 0,
          reasonCode: 'QUICK_BOOTSTRAP',
          evidenceReference: null,
        }))
    }
  }

  const nowPolicies = Date.now()
  if (!current.deposits.some(item => isEffective(item, nowPolicies))) {
    await runStep('Khởi tạo chính sách tiền cọc', () => writeCommercialPolicy('deposit-policies', token, {
      amount: preview.depositAmount,
      currency: 'VND',
      expectedLatestVersion: current.deposits[0]?.versionNumber ?? 0,
      reasonCode: 'QUICK_BOOTSTRAP',
      evidenceReference: null,
    }))
  }
  if (!current.claims.some(item => isEffective(item, nowPolicies))) {
    await runStep('Khởi tạo chính sách khiếu nại', () => writeCommercialPolicy('claim-policies', token, {
      calendarWindowDays: preview.claimWindowDays,
      timeZoneId: 'Asia/Ho_Chi_Minh',
      excludeNoticeDate: true,
      expectedLatestVersion: current.claims[0]?.versionNumber ?? 0,
      reasonCode: 'QUICK_BOOTSTRAP',
      evidenceReference: null,
    }))
  }
  if (!current.cancellations.some(item => isEffective(item, nowPolicies))) {
    await runStep('Khởi tạo chính sách hủy đơn', () => writeCommercialPolicy('cancellation-policies', token, {
      refundableBeforeCapture: false,
      retainDepositAfterCapture: true,
      allowedFreeNoShowReschedules: 1,
      ownerCancellationCutoffHours: preview.cancellationCutoffHours,
      operationalPostponementRefundable: false,
      serviceFailureRefundable: false,
      expectedLatestVersion: current.cancellations[0]?.versionNumber ?? 0,
      reasonCode: 'QUICK_BOOTSTRAP',
      evidenceReference: null,
    }))
  }

  current = await fetchFresh()
  const nowBundle = Date.now()
  const deposit = current.deposits.find(item => isEffective(item, nowBundle))
  const claim = current.claims.find(item => isEffective(item, nowBundle))
  const cancellation = current.cancellations.find(item => isEffective(item, nowBundle))
  if (!deposit || !claim || !cancellation) {
    throw new Error('Chưa đủ 3 chính sách dùng chung còn hiệu lực để ban hành gói.')
  }
  const revisionIds = serviceCodes.flatMap(code => {
    const service = current.services.find(item => item.code === code && item.status === 'ACTIVE')
    const revision = current.revisions.find(item => item.surveyServiceId === service?.id && isEffective(item, nowBundle))
    return revision ? [revision.id] : []
  })
  if (!revisionIds.length) {
    throw new Error('Chưa có dịch vụ MAP/COMBO hợp lệ để đưa vào gói chính sách.')
  }

  const existingLatestBundle = current.bundles[0]
  const latestBundleCoversAll = existingLatestBundle != null
    && isEffective(existingLatestBundle, nowBundle)
    && existingLatestBundle.surveyDepositPolicyId === deposit.id
    && existingLatestBundle.claimPolicyId === claim.id
    && existingLatestBundle.cancellationPolicyId === cancellation.id
    && revisionIds.every(id => existingLatestBundle.serviceRevisionIds.includes(id))

  if (!latestBundleCoversAll) {
    await runStep('Ban hành gói chính sách', () => writeCommercialPolicy('bundle-versions', token, {
      streamKey: bundleStream,
      serviceRevisionIds: revisionIds,
      depositPolicyId: deposit.id,
      claimPolicyId: claim.id,
      cancellationPolicyId: cancellation.id,
      pricingCurrency: 'VND',
      expectedLatestVersion: existingLatestBundle?.versionNumber ?? 0,
      reasonCode: 'QUICK_BOOTSTRAP',
      evidenceReference: null,
    }))
    current = await fetchFresh()
  }

  const targetBundle = current.bundles[0]
  if (!targetBundle) throw new Error('Không tìm thấy gói chính sách để kích hoạt.')

  const firstActivation = await runStep('Kích hoạt gói chính sách', () => writeCommercialPolicy('activations', token, {
    targetPolicyVersionId: targetBundle.id,
    publicIntakeEnabled: true,
    captureEnabled: true,
    releaseEnabled: true,
    expectedLastDecisionId: current.activation?.lastDecisionId ?? ZERO_GUID,
    decisionReasonCode: 'QUICK_BOOTSTRAP',
    decisionEvidenceReference: null,
  })) as ActivationWriteResponse | null | undefined

  // BE CreateInitial luôn khởi tạo 3 cờ ở trạng thái false khi DB chưa có bản ghi activation.
  // Gọi chuyển trạng thái lần 2 với lastDecisionId mới để mở thực sự cả 3 công tắc vận hành.
  const allEnabled = Boolean(
    firstActivation?.publicIntakeEnabled && firstActivation?.captureEnabled && firstActivation?.releaseEnabled,
  )
  if (!current.activation && !allEnabled) {
    let nextDecisionId = firstActivation?.lastDecisionId
    if (!nextDecisionId) {
      const afterInit = await fetchFresh()
      if (afterInit.activation?.publicIntakeEnabled && afterInit.activation.captureEnabled && afterInit.activation.releaseEnabled) {
        return
      }
      nextDecisionId = afterInit.activation?.lastDecisionId
    }
    if (nextDecisionId) {
      await runStep('Mở 3 công tắc vận hành & đăng ký công khai', () => writeCommercialPolicy('activations', token, {
        targetPolicyVersionId: targetBundle.id,
        publicIntakeEnabled: true,
        captureEnabled: true,
        releaseEnabled: true,
        expectedLastDecisionId: nextDecisionId,
        decisionReasonCode: 'QUICK_BOOTSTRAP',
        decisionEvidenceReference: null,
      }))
    }
  }
}
