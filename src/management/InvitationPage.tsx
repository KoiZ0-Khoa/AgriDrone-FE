import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Form, Input } from 'antd'
import { ApiError } from '../api/client'
import { useAuth } from '../features/auth/AuthContext'
import { AuthPageShell } from '../features/auth/AuthPageShell'
import { previewInvitation, previewSystemManagerInvitation, type InvitationKind, type InvitationPreview, type SystemManagerInvitationPreview } from './api'
import { acceptAction, isValidVietnamesePhone, VN_PHONE_ERROR, type Values } from './actions'

type Preview = InvitationPreview | SystemManagerInvitationPreview

const fieldAutoComplete: Record<string, string> = { fullName: 'name', phone: 'tel', password: 'new-password', confirm: 'new-password' }

export function InvitationPage({ kind = 'tenant' }: { kind?: InvitationKind }) {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  return <InvitationContent key={`${kind}:${token}`} initialToken={token} kind={kind} />
}

function tenantNameOf(preview: Preview) {
  return 'tenantName' in preview ? preview.tenantName : ''
}

function formatExpiry(value: string) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return null
  return new Date(time).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
}

function invitationErrorMessage(error: Error) {
  if (error instanceof TypeError) return 'Không kết nối được tới máy chủ. Kiểm tra mạng rồi thử lại.'
  if (error instanceof ApiError) {
    if (error.code?.endsWith('InvalidOrExpired') || error.status === 404 || error.status === 410) {
      return 'Lời mời đã hết hạn, đã được dùng hoặc không đúng. Hãy nhờ quản trị viên gửi lại lời mời mới.'
    }
    const messages: Record<string, string> = {
      'TenantInvitation.RegistrationDetailsRequired': 'Cần nhập đầy đủ họ tên và mật khẩu (tối thiểu 8 ký tự).',
      'TenantInvitation.PhoneNumberRequired': 'Vui lòng nhập số điện thoại Việt Nam hợp lệ để kích hoạt tài khoản.',
      'TenantInvitation.InvalidPhoneNumber': VN_PHONE_ERROR,
      'TenantInvitation.UserInactive': 'Tài khoản tương ứng đang bị khóa hoặc ngừng hoạt động.',
      'SystemManagerInvitation.PhoneNumberRequired': 'Vui lòng nhập số điện thoại Việt Nam hợp lệ để kích hoạt tài khoản System Manager.',
      'SystemManagerInvitation.InvalidPhoneNumber': VN_PHONE_ERROR,
    }
    if (error.code && messages[error.code]) return messages[error.code]
  }
  return error.message || 'Không thể xử lý lời mời. Vui lòng thử lại.'
}

function InvitationContent({ initialToken, kind }: { initialToken: string; kind: InvitationKind }) {
  const auth = useAuth()
  const navigate = useNavigate()
  const [input, setInput] = useState(initialToken)
  const [token, setToken] = useState(initialToken.trim())
  const [acceptedPreview, setAcceptedPreview] = useState<Preview | null>(null)
  const preview = useQuery<Preview>({
    queryKey: ['invitation-preview', kind, token],
    queryFn: ({ signal }) => kind === 'system-manager' ? previewSystemManagerInvitation(token, signal) : previewInvitation(token, signal),
    enabled: Boolean(token) && !acceptedPreview,
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const accept = useMutation({
    mutationFn: ({ data, values }: { data: Preview; values: Values }) => acceptAction(token, data, undefined, kind).run(values),
    onSuccess: (_, { data }) => setAcceptedPreview(data),
  })
  const goToLogin = () => { auth.logout(); navigate('/login', { replace: true }) }
  const isSystemManager = kind === 'system-manager'
  const kicker = isSystemManager ? 'Lời mời System Manager' : 'Lời mời tham gia đơn vị'

  if (acceptedPreview) {
    const tenantName = tenantNameOf(acceptedPreview)
    const created = acceptedPreview.requiresAccountCreation
    return <AuthPageShell>
      <div className="invitation-success" aria-live="polite">
        <span className="invitation-success-icon" aria-hidden="true">✓</span>
        <h1>Chào mừng bạn đến AgriDrone</h1>
        <p>
          <strong>{acceptedPreview.maskedEmail}</strong>{' '}
          {isSystemManager ? 'đã nhận vai trò System Manager.' : `đã tham gia ${tenantName || 'đơn vị'}.`}{' '}
          {created ? 'Đăng nhập bằng email này và mật khẩu vừa tạo để bắt đầu.' : 'Đăng nhập bằng tài khoản của email này để bắt đầu.'}
        </p>
      </div>
      <Button type="primary" block onClick={goToLogin}>Đăng nhập ngay</Button>
      <ol className="invitation-steps">
        <li>Đăng nhập bằng email được mời</li>
        {isSystemManager
          ? <><li>Xem các nông trại được phân công</li><li>Theo dõi đơn khảo sát và nhiệm vụ bay</li></>
          : <><li>Chọn đơn vị {tenantName || 'vừa tham gia'}</li><li>Bắt đầu làm việc cùng đơn vị</li></>}
      </ol>
    </AuthPageShell>
  }

  const data = preview.data && !preview.isError ? preview.data : null
  const action = data ? acceptAction(token, data, undefined, kind) : null
  const createAccount = Boolean(data?.requiresAccountCreation)
  const presetFullName = data && 'presetFullName' in data ? data.presetFullName : null
  const presetPhone = data && 'presetPhone' in data ? data.presetPhone : null
  const presetOnlyPassword = Boolean(createAccount && data && 'requiresFullName' in data && data.requiresFullName === false && data.requiresPhone === false)
  const initialFormValues = action ? Object.fromEntries(action.fields.map(field => [field.key, field.value ?? ''])) : undefined
  const expiry = data ? formatExpiry(data.expiresAt) : null
  const tenantName = data ? tenantNameOf(data) : ''
  // Chỉ ẩn ô nhập mã khi đang đọc mã có sẵn trên link; kiểm tra mã nhập tay thì giữ form (nút hiện loading).
  const checkingLink = Boolean(token) && token === initialToken.trim() && preview.isPending
  const checkToken = () => {
    const next = input.trim()
    if (!next) return
    accept.reset()
    if (next === token) void preview.refetch()
    else setToken(next)
  }

  return <AuthPageShell wide={createAccount}>
    <div className="form-heading">
      <span className="step-label">{kicker}</span>
      <h1>{data ? (isSystemManager ? 'Bạn được mời làm System Manager' : `Tham gia ${tenantName || 'đơn vị'}`) : 'Nhận lời mời'}</h1>
      <p>{data
        ? createAccount
          ? presetOnlyPassword
            ? 'Thông tin liên hệ đã được điền sẵn từ yêu cầu khảo sát. Bạn chỉ cần đặt mật khẩu để kích hoạt tài khoản.'
            : 'Email này chưa có tài khoản AgriDrone. Tạo tài khoản để nhận lời mời.'
          : data.requiresPhone
            ? `Email này đã có tài khoản nhưng chưa có số điện thoại. Bổ sung số điện thoại để ${isSystemManager ? 'nhận vai trò' : 'tham gia đơn vị'}.`
            : `Email này đã có tài khoản AgriDrone. Xác nhận để ${isSystemManager ? 'nhận vai trò' : 'tham gia đơn vị'}, không cần đăng ký lại.`
        : 'Mở liên kết trong email, hoặc dán mã lời mời bên dưới.'}</p>
    </div>

    {checkingLink ? <p className="form-hint" role="status">Đang kiểm tra lời mời…</p> : null}
    {preview.isError ? <Alert type="error" showIcon title="Không mở được lời mời" description={invitationErrorMessage(preview.error)} /> : null}

    {data && action ? <>
      <dl className="invitation-summary">
        <div><dt>{isSystemManager ? 'Vai trò' : 'Đơn vị'}</dt><dd>{isSystemManager ? 'System Manager' : tenantName || '—'}</dd></div>
        <div><dt>Email được mời</dt><dd>{data.maskedEmail}</dd></div>
        {presetFullName ? <div><dt>Họ và tên đăng ký</dt><dd>{presetFullName}</dd></div> : null}
        {presetPhone ? <div><dt>Số điện thoại đăng ký</dt><dd>{presetPhone}</dd></div> : null}
        {expiry ? <div><dt>Hết hạn</dt><dd>{expiry}</dd></div> : null}
      </dl>
      {accept.error ? <Alert type="error" showIcon title="Chưa nhận được lời mời" description={invitationErrorMessage(accept.error)} /> : null}
      <Form<Values> key={`${kind}:${token}:${data.expiresAt}`} initialValues={initialFormValues} layout="vertical" requiredMark={false} disabled={accept.isPending} onFinish={values => accept.mutate({ data, values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v ?? ''])) })}>
        {action.fields.length ? <div className="auth-form-grid">
          {action.fields.map(field => <Form.Item key={field.key} name={field.key} label={field.optional ? `${field.label} (có thể giữ nguyên hoặc chỉnh sửa)` : field.label}
            className={field.kind === 'password' ? undefined : 'auth-grid-full'}
            dependencies={field.key === 'confirm' ? ['password'] : undefined}
            rules={[
              ...(field.optional ? [] : [{ required: true, whitespace: true, message: field.key === 'confirm' ? 'Vui lòng nhập lại mật khẩu.' : `Vui lòng nhập ${field.label.toLowerCase()}.` }]),
              ...(field.key === 'phone' ? [{ validator: (_: unknown, value: string) => !value?.trim() || isValidVietnamesePhone(value) ? Promise.resolve() : Promise.reject(new Error(VN_PHONE_ERROR)) }] : []),
              ...(field.key === 'password' ? [{ min: 8, message: 'Mật khẩu cần ít nhất 8 ký tự.' }] : []),
              ...(field.key === 'confirm' ? [({ getFieldValue }: { getFieldValue: (name: string) => unknown }) => ({ validator: (_: unknown, value: string) => !value || getFieldValue('password') === value ? Promise.resolve() : Promise.reject(new Error('Mật khẩu xác nhận chưa khớp.')) })] : []),
            ]}>
            {field.kind === 'password'
              ? <Input.Password autoComplete={fieldAutoComplete[field.key]} placeholder={field.key === 'password' ? 'Ít nhất 8 ký tự…' : 'Nhập lại mật khẩu…'} />
              : <Input maxLength={field.max} autoComplete={fieldAutoComplete[field.key]} type={field.key === 'phone' ? 'tel' : 'text'} placeholder={field.key === 'phone' ? '0901 234 567 hoặc +84901234567' : 'Nguyễn Văn An'} />}
          </Form.Item>)}
        </div> : null}
        <Button type="primary" htmlType="submit" block loading={accept.isPending}>{createAccount ? 'Tạo tài khoản và nhận lời mời' : 'Chấp nhận lời mời'}</Button>
      </Form>
    </> : null}

    {!data && !checkingLink ? <Form layout="vertical" requiredMark={false} onFinish={checkToken}>
      <Form.Item label="Mã lời mời" htmlFor="invitation-token">
        <Input id="invitation-token" value={input} maxLength={512} autoComplete="off" spellCheck={false} placeholder="Dán mã trong email lời mời…" onChange={e => setInput(e.target.value)} />
      </Form.Item>
      <Button type="primary" htmlType="submit" block disabled={!input.trim()} loading={preview.isFetching}>Kiểm tra lời mời</Button>
    </Form> : null}

    <div className="login-card-footer">
      <span>{data ? 'Không phải email của bạn? Bỏ qua lời mời này.' : 'Đã có tài khoản?'}</span>
      <a href="/login" onClick={event => { event.preventDefault(); goToLogin() }}>Đăng nhập</a>
    </div>
  </AuthPageShell>
}
