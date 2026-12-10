import * as api from './api'
export type Values = Record<string, string>
export type Field = { key: string; label: string; value?: string; optional?: boolean; max?: number; placeholder?: string; kind?: 'password' | 'email' | 'tel' | 'number' | 'multiline' | 'select' | 'datetime-local'; options?: { label: string; value: string }[] }
export type Action = { title: string; description?: string; fields: Field[]; danger?: boolean; submitLabel?: string; success?: string; run: (values: Values) => Promise<unknown>; after?: () => void | Promise<void> }
export const text = (v: Values, key: string) => (v[key] ?? '').trim()
export const VN_PHONE_MAX_RAW_LENGTH = 15
export const VN_PHONE_ERROR = 'Số điện thoại phải là số Việt Nam hợp lệ (10–11 chữ số, bắt đầu bằng 0, +84 hoặc 84, tối đa 15 ký tự).'
export function isValidVietnamesePhone(raw: string | null | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > VN_PHONE_MAX_RAW_LENGTH) return false
  let digits = ''
  let hasLeadingPlus = false
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (ch >= '0' && ch <= '9') { digits += ch; continue }
    if (ch === '+' && i === 0) { hasLeadingPlus = true; continue }
    if (' -().'.includes(ch)) continue
    return false
  }
  if (!digits) return false
  if ((digits.length === 11 || digits.length === 12) && digits.startsWith('84')) {
    digits = `0${digits.slice(2)}`
  } else if (hasLeadingPlus) {
    return false
  }
  return (digits.length === 10 || digits.length === 11) && digits[0] === '0' && digits[1] !== '0'
}
export function validate(fields: Field[], v: Values) {
  for (const f of fields) {
    const value = f.kind === 'password' ? v[f.key] ?? '' : text(v, f.key)
    if (!f.optional && !value.trim()) throw new Error('Vui lòng nhập ' + f.label.toLowerCase() + '.')
    if (f.max && value.length > f.max) throw new Error(f.label + ' tối đa ' + f.max + ' ký tự.')
    if (f.kind === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error('Email chưa đúng định dạng.')
    if (f.kind === 'tel' && value && !isValidVietnamesePhone(value)) throw new Error(VN_PHONE_ERROR)
  }
}
export const emailField: Field = { key: 'email', label: 'Email', kind: 'email', max: 254 }
export function profileAction(token: string, current: api.Profile, save: (profile: api.Profile) => void | Promise<void>): Action {
  return { title: 'Chỉnh sửa hồ sơ', fields: [{ key: 'name', label: 'Họ và tên', value: current.fullName, max: 150 }, { key: 'phone', label: 'Số điện thoại', value: current.phone ?? '', max: VN_PHONE_MAX_RAW_LENGTH, kind: 'tel', placeholder: '0901 234 567 hoặc +84901234567' }], run: async v => save(await api.updateProfile(token, { name: text(v, 'name'), phone: text(v, 'phone') })) }
}
export function passwordAction(token: string, logout: () => void | Promise<void>): Action {
  return { title: 'Đổi mật khẩu', description: 'Sau khi đổi mật khẩu, hãy đăng nhập lại bằng mật khẩu mới.', fields: [{ key: 'oldPassword', label: 'Mật khẩu hiện tại', kind: 'password' }, { key: 'newPassword', label: 'Mật khẩu mới', kind: 'password' }, { key: 'confirm', label: 'Nhập lại mật khẩu mới', kind: 'password' }], run: v => {
    if (v.newPassword.length < 8) throw new Error('Mật khẩu mới cần ít nhất 8 ký tự.')
    if (v.newPassword !== v.confirm) throw new Error('Xác nhận mật khẩu chưa khớp.')
    return api.changePassword(token, { oldPassword: v.oldPassword, newPassword: v.newPassword })
  }, after: logout }
}
export function inviteAction(token: string): Action {
  return { title: 'Mời quản trị viên', description: 'Gửi lời mời tham gia đơn vị với vai trò Tenant Admin qua email.', fields: [emailField], run: v => api.inviteAdmin(token, text(v, 'email')), success: 'Đã tạo lời mời. Người nhận cần chấp nhận qua email.' }
}
export function inviteMemberAction(token: string): Action {
  return { title: 'Mời thành viên', description: 'Gửi lời mời qua email. Sau khi chấp nhận, thành viên cần được phân công vào Farm để có quyền làm việc.', fields: [emailField], run: v => api.inviteMember(token, text(v, 'email')), success: 'Đã tạo lời mời thành viên. Người nhận cần chấp nhận qua email.' }
}
export const farmRoleLabel = (role: api.FarmRole) => role === 'MANAGER' ? 'Quản lý' : 'Nhân viên'
export function canRevokeFarmMember(actorRole: string, member: api.FarmMember) {
  return member.status === 'ACTIVE' && (actorRole === 'OWNER' || (actorRole === 'TENANT_ADMIN' && member.tenantRole === 'MEMBER'))
}
export function revokeFarmAction(token: string, member: api.FarmMember, actorRole: string): Action {
  return {
    title: 'Thu hồi phân công',
    description: `Thu hồi quyền làm việc của ${member.fullName} (${member.email}) tại nông trại này. Tài khoản và tư cách thành viên đơn vị vẫn được giữ lại.`,
    fields: [{ key: 'reason', label: 'Lý do (không bắt buộc)', optional: true, max: 500, kind: 'multiline' }],
    danger: true,
    run: v => {
      if (!canRevokeFarmMember(actorRole, member)) throw new Error('Bạn không có quyền thu hồi phân công này.')
      if (!Number.isSafeInteger(member.version) || member.version <= 0) throw new Error('Hãy tải lại danh sách thành viên.')
      const reason = text(v, 'reason')
      if (reason.length > 500) throw new Error('Lý do tối đa 500 ký tự.')
      return api.revokeFarmAssignment(token, member.farmId, member.userId, { expectedVersion: member.version, reason: reason || null })
    },
    success: 'Đã thu hồi phân công tại nông trại.',
  }
}
export function acceptAction(token: string, preview: api.InvitationPreview | api.SystemManagerInvitationPreview, onAccepted?: () => void, kind: api.InvitationKind = 'tenant'): Action {
  const createAccount = preview.requiresAccountCreation
  const presetFullName = 'presetFullName' in preview ? preview.presetFullName?.trim() || null : null
  const presetPhone = 'presetPhone' in preview ? preview.presetPhone?.trim() || null : null
  const requiresFullName = 'requiresFullName' in preview && typeof preview.requiresFullName === 'boolean'
    ? preview.requiresFullName
    : createAccount && !presetFullName
  const requiresPhone = typeof preview.requiresPhone === 'boolean'
    ? preview.requiresPhone
    : createAccount && !presetPhone
  const context = kind === 'system-manager' ? 'Vai trò System Manager' : 'tenantName' in preview ? preview.tenantName : ''
  const invitationPurpose = kind === 'system-manager' ? 'nhận vai trò System Manager' : 'tham gia đơn vị'
  const fields: Field[] = []
  if (createAccount) {
    fields.push({ key: 'fullName', label: 'Họ và tên', value: presetFullName ?? '', optional: !requiresFullName, max: 150 })
    fields.push({ key: 'phone', label: 'Số điện thoại', value: presetPhone ?? '', optional: !requiresPhone, max: VN_PHONE_MAX_RAW_LENGTH, kind: 'tel', placeholder: '0901 234 567' })
    fields.push({ key: 'password', label: 'Mật khẩu mới', kind: 'password' })
    fields.push({ key: 'confirm', label: 'Nhập lại mật khẩu mới', kind: 'password' })
  } else if (requiresPhone) {
    fields.push({ key: 'phone', label: 'Số điện thoại', value: presetPhone ?? '', optional: false, max: VN_PHONE_MAX_RAW_LENGTH, kind: 'tel', placeholder: '0901 234 567' })
  }
  const accountHint = createAccount
    ? (!requiresFullName && !requiresPhone
      ? 'Thông tin họ tên và số điện thoại đã được điền sẵn từ yêu cầu khảo sát. Bạn chỉ cần đặt mật khẩu để kích hoạt tài khoản.'
      : `Email này chưa có tài khoản. Điền thông tin để tạo tài khoản và ${invitationPurpose}.`)
    : requiresPhone
      ? `Email này đã có tài khoản nhưng chưa có số điện thoại. Bổ sung số điện thoại Việt Nam hợp lệ để ${invitationPurpose}.`
      : `Email này đã có tài khoản. Bạn chỉ cần xác nhận ${invitationPurpose}, không cần đăng ký hoặc đặt lại mật khẩu.`
  return {
    title: createAccount ? 'Tạo tài khoản và nhận lời mời' : 'Chấp nhận lời mời',
    description: context + ' · ' + preview.maskedEmail + '. ' + accountHint,
    fields,
    run: async v => {
      validate(fields, v)
      if (createAccount && v.password.length < 8) throw new Error('Mật khẩu cần ít nhất 8 ký tự.')
      if (createAccount && v.password !== v.confirm) throw new Error('Xác nhận mật khẩu chưa khớp.')
      const enteredFullName = createAccount ? text(v, 'fullName') : ''
      const enteredPhone = createAccount || requiresPhone ? text(v, 'phone') : ''
      const sendFullName = createAccount ? (enteredFullName && enteredFullName !== presetFullName ? enteredFullName : (!presetFullName ? enteredFullName || null : null)) : null
      const sendPhone = createAccount || requiresPhone
        ? (enteredPhone && enteredPhone !== presetPhone ? enteredPhone : (!presetPhone ? enteredPhone || null : null))
        : null
      const accept = kind === 'system-manager' ? api.acceptSystemManagerInvitation : api.acceptInvitation
      await accept({
        token: token.trim(),
        fullName: sendFullName,
        phone: sendPhone,
        password: createAccount ? v.password : null,
      })
      onAccepted?.()
    },
    success: kind === 'system-manager' ? 'Đã chấp nhận lời mời System Manager.' : 'Đã chấp nhận lời mời. Đăng nhập bằng tài khoản của email được mời để chọn đơn vị.',
  }
}
export function confirmation(title: string, description: string, run: () => Promise<unknown>, after?: Action['after']): Action {
  return { title, description, fields: [], danger: true, run, after }
}
function optionalNumber(v: string, label: string, min: number, max = Infinity) {
  if (!v.trim()) return null
  const normalized = v.trim().replace(',', '.')
  const n = Number(normalized)
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized) || !Number.isFinite(n) || n < min || n > max) throw new Error(label + ' không hợp lệ.')
  return n
}
export function farmBody(v: Values, farm: api.FarmUpdate): api.FarmUpdate {
  const longitude = optionalNumber(v.longitude ?? '', 'Kinh độ', -180, 180)
  const latitude = optionalNumber(v.latitude ?? '', 'Vĩ độ', -90, 90)
  if ((longitude === null) !== (latitude === null)) throw new Error('Nhập đủ kinh độ và vĩ độ, hoặc để trống cả hai.')
  if (!Number.isSafeInteger(farm.expectedVersion) || farm.expectedVersion < 1) throw new Error('Hãy tải lại thông tin nông trại.')
  return { name: text(v, 'name'), address: text(v, 'address') || null, areaHectares: optionalNumber(v.area ?? '', 'Diện tích', 0), boundary: farm.boundary, centerPoint: longitude === null || latitude === null ? null : { type: 'Point', coordinates: [longitude, latitude] }, expectedVersion: farm.expectedVersion }
}
export function farmAction(token: string, farmId: string, farm: api.FarmUpdate): Action {
  return { title: 'Chỉnh sửa nông trại', description: 'Mã nông trại và ranh giới đã lưu được giữ nguyên.', fields: [
    { key: 'name', label: 'Tên nông trại', value: farm.name, max: 150 },
    { key: 'address', label: 'Địa chỉ', value: farm.address ?? '', optional: true, max: 200 },
    { key: 'area', label: 'Diện tích (ha)', value: farm.areaHectares == null ? '' : String(farm.areaHectares), optional: true, kind: 'number' },
    { key: 'longitude', label: 'Kinh độ', value: String(farm.centerPoint?.coordinates[0] ?? ''), optional: true, kind: 'number' },
    { key: 'latitude', label: 'Vĩ độ', value: String(farm.centerPoint?.coordinates[1] ?? ''), optional: true, kind: 'number' },
  ], run: v => api.updateFarm(token, farmId, farmBody(v, farm)) }
}
export const isActive = (status: api.Status) => status === 0 || status === 'ACTIVE' || status === 'Active'
export const isOwnerRole = (role?: api.MemberRole) => role === 0 || role === 'OWNER' || role === 'Owner'
export const isAdminRole = (role?: api.MemberRole) => role === 1 || role === 'TENANT_ADMIN' || role === 'TenantAdmin'
export const roleLabel = (role?: api.MemberRole) => isOwnerRole(role) ? 'Owner' : isAdminRole(role) ? 'Quản trị viên' : role === 2 || role === 'MEMBER' || role === 'Member' ? 'Thành viên' : 'Chưa xác định'
