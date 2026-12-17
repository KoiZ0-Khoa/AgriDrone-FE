import { CalendarOutlined, CloseOutlined, DownOutlined, EnvironmentOutlined, LogoutOutlined, MenuOutlined, ScheduleOutlined, UserOutlined } from '@ant-design/icons'
import { Avatar, Dropdown, type MenuProps } from 'antd'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'
import { useAuth } from '../features/auth/AuthContext'
import { NotificationBell } from '../features/notifications/NotificationBell'
import { WorkspaceTheme } from '../components/WorkspaceTheme'
import { SidebarToggle, useMobileDrawer, useSidebarCollapsed } from './SidebarToggle'
import { SidebarNav, resolvePageTitle, type ExtraTitle, type NavGroup } from './navigation'

const managerNavigation: NavGroup[] = [
  { label: 'Vận hành', items: [
    { to: '/manager', end: true, alsoActive: ['/manager/farms'], label: 'Nông trại phụ trách', icon: <EnvironmentOutlined aria-hidden="true" /> },
    { to: '/manager/orders', label: 'Đơn khảo sát được giao', icon: <ScheduleOutlined aria-hidden="true" /> },
    { to: '/manager/schedule', label: 'Lịch của tôi', icon: <CalendarOutlined aria-hidden="true" /> },
  ] },
]
const managerExtraTitles: ExtraTitle[] = [{ to: '/manager/account', title: 'Tài khoản' }]

export function SystemManagerLayout() {
  const { session, logout } = useAuth()
  const { menuOpen, openMenu, closeMenu, asideRef } = useMobileDrawer()
  const { collapsed, toggleSidebar } = useSidebarCollapsed()
  const { pathname } = useLocation()
  if (!session) return null

  const accountMenu: MenuProps['items'] = [
    { key: 'account', icon: <UserOutlined />, label: <NavLink to="/manager/account" onClick={closeMenu}>Tài khoản</NavLink> },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: 'Đăng xuất', onClick: logout },
  ]

  return <WorkspaceTheme><div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <a className="skip-link" href="#main-content">Chuyển đến nội dung chính</a>
    <aside className={`app-sidebar ${menuOpen ? 'is-open' : ''}`} id="manager-sidebar" ref={asideRef} role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen || undefined}>
      <div className="sidebar-brand"><NavLink to="/" aria-label="AgriDrone - Trang chủ" onClick={closeMenu}><BrandMark /></NavLink><button className="sidebar-close" type="button" aria-label="Đóng menu" onClick={closeMenu}><CloseOutlined aria-hidden="true" /></button></div>
      <div className="workspace-context"><span>Phạm vi làm việc</span><strong>Nông trại được phân công</strong><small>Quản lý vận hành</small></div>
      <SidebarNav groups={managerNavigation} ariaLabel="Điều hướng Quản lý vận hành" onNavigate={closeMenu} />
      <div className="sidebar-footer">
        <Dropdown menu={{ items: accountMenu }} trigger={['click']} placement="topLeft">
          <button className="account-button" type="button" aria-label="Mở menu tài khoản" aria-haspopup="menu">
            <Avatar shape="square">{session.fullName.slice(0, 1).toUpperCase()}</Avatar>
            <span className="account-copy"><strong>{session.fullName}</strong><small>Quản lý vận hành</small></span>
            <DownOutlined aria-hidden="true" />
          </button>
        </Dropdown>
      </div>
    </aside>
    {menuOpen ? <button className="sidebar-backdrop" type="button" aria-label="Đóng menu" onClick={closeMenu} /> : null}
    <div className="app-main-column">
      <header className="app-topbar">
        <div className="app-topbar-heading"><SidebarToggle collapsed={collapsed} onToggle={toggleSidebar} controls="manager-sidebar" /><strong>{resolvePageTitle(managerNavigation, pathname, 'Không gian Quản lý vận hành', managerExtraTitles)}</strong></div>
        <div className="topbar-scope"><span>Phạm vi</span><strong>Nông trại được phân công</strong><NotificationBell /></div>
      </header>
      <header className="mobile-header" inert={menuOpen || undefined}>
        <button className="mobile-menu-button" type="button" aria-label="Mở menu" aria-controls="manager-sidebar" aria-expanded={menuOpen} onClick={openMenu}><MenuOutlined aria-hidden="true" /></button>
        <Link to="/" aria-label="AgriDrone - Trang chủ" onClick={closeMenu}><BrandMark /></Link>
        <NotificationBell mobile />
      </header>
      <main className="app-content" id="main-content" inert={menuOpen || undefined}><div className="page-container"><Outlet /></div></main>
    </div>
  </div></WorkspaceTheme>
}
