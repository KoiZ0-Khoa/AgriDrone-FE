import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BrandMark } from '../../components/BrandMark'

// Khung chung cho các trang xác thực công khai (quên/đặt lại mật khẩu, nhận lời mời).
export function AuthPageShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="login-page">
      <a className="skip-link" href="#auth-form">Chuyển đến biểu mẫu</a>
      <section className={`login-main ${wide ? 'has-wide-card' : ''}`} id="auth-form">
        <div className="login-brand"><Link to="/" aria-label="AgriDrone - Trang chủ"><BrandMark /></Link></div>
        <div className={`login-card auth-action-card ${wide ? 'is-wide' : ''}`}>
          {children}
        </div>
      </section>
    </main>
  )
}
