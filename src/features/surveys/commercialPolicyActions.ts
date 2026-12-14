import { text, type Action, type Field, type Values } from '../../management/actions'

import {
  bundleStream, serviceCodes, writeCommercialPolicy,
  type Bundle, type CommercialPolicies, type CommercialService, type Price, type Revision, type ServiceCode, type Version,
} from './commercialPoliciesApi'

export const serviceNames: Record<ServiceCode, string> = { MAP: 'Bản đồ nền', COMBO: 'Bản đồ nền và sàng lọc sức khỏe cây' }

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

export function revisionAction(token: string, service: CommercialService, revision?: Revision, usedByActiveBundle = false): Action {
  return {
    title: `Ban hành nội dung dịch vụ · ${service.code}`,
    description: usedByActiveBundle ? 'Bản mới sẽ thay thế bản mà gói đang kích hoạt sử dụng. Hãy tạo và kích hoạt gói mới để cập nhật danh mục đăng ký.' : undefined,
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

export function policyActions(token: string, { deposits: [deposit], claims: [claim], cancellations: [cancellation] }: CommercialPolicies) {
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
      // BE vẫn yêu cầu đủ các cờ. Các cờ hoàn tiền ở đây chỉ để khởi tạo bundle: khi hủy, BE tính số giữ/hoàn theo
      // CancellationSettlementCalculator (hủy trước hạn hoàn T(d), lỗi AgriDrone hoàn 100%) và tự cho phép hoàn bất kể cờ này.
      run: v => writeCommercialPolicy('cancellation-policies', token, {
        refundableBeforeCapture: false, retainDepositAfterCapture: true,
        allowedFreeNoShowReschedules: integer(v, 'noShow', 'Số lần đổi lịch', 0, 100),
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
      expectedLastDecisionId: current?.lastDecisionId ?? '00000000-0000-0000-0000-000000000000',
      decisionReasonCode: text(v, 'reason'), decisionEvidenceReference: text(v, 'evidence') || null,
    }),
  }
}
