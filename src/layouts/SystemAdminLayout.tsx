import { CloseOutlined, DownOutlined, LogoutOutlined, MenuOutlined, UserOutlined } from '@ant-design/icons'
import { Avatar, Dropdown, type MenuProps } from 'antd'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { NotificationBell } from '../features/notifications/NotificationBell'
import { BrandMark } from '../components/BrandMark'
import { useAuth } from '../features/auth/AuthContext'
import { WorkspaceTheme } from '../components/WorkspaceTheme'
import { SidebarToggle, useMobileDrawer, useSidebarCollapsed } from './SidebarToggle'
import { SidebarNav, resolvePageTitle } from './navigation'
import { systemAdminExtraTitles, systemAdminNavigation } from './systemAdminNav'

export function SystemAdminLayout() {
  const { menuOpen, openMenu, closeMenu, asideRef } = useMobileDrawer()
  const { collapsed, toggleSidebar } = useSidebarCollapsed()
  const { session, logout } = useAuth()
  const { pathname } = useLocation()
  if (!session) return null

  const accountMenu: MenuProps['items'] = [
    { key: 'account', icon: <UserOutlined />, label: <NavLink to="/system/account">Tài khoản</NavLink> },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: 'Đăng xuất', onClick: logout },
  ]

  return <WorkspaceTheme><div className={`app-shell system-admin-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <a className="skip-link" href="#main-content">Chuyển đến nội dung chính</a>
    <aside className={`app-sidebar system-admin-sidebar ${menuOpen ? 'is-open' : ''}`} id="system-admin-sidebar" ref={asideRef} role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen || undefined}>
      <div className="sidebar-brand">
        <NavLink to="/" aria-label="AgriDrone - Trang chủ" onClick={closeMenu}><BrandMark /></NavLink>
        <button className="sidebar-close" type="button" aria-label="Đóng menu" onClick={closeMenu}><CloseOutlined aria-hidden="true" /></button>
      </div>
      <div className="workspace-context system-workspace-context">
        <span>Phạm vi quản trị</span>
        <strong>Toàn hệ thống</strong>
        <small>Quản trị hệ thống</small>
      </div>
      <SidebarNav groups={systemAdminNavigation} ariaLabel="Điều hướng quản trị hệ thống" onNavigate={closeMenu} />
      <div className="sidebar-footer">
        <Dropdown menu={{ items: accountMenu }} trigger={['click']} placement="topLeft">
          <button className="account-button" type="button" aria-label="Mở menu tài khoản" aria-haspopup="menu">
            <Avatar shape="square">{session.fullName.slice(0, 1).toUpperCase()}</Avatar>
            <span className="account-copy"><strong>{session.fullName}</strong><small>Quản trị hệ thống</small></span>
            <DownOutlined aria-hidden="true" />
          </button>
        </Dropdown>
      </div>
    </aside>
    {menuOpen ? <button className="sidebar-backdrop" type="button" aria-label="Đóng menu" onClick={closeMenu} /> : null}
    <div className="app-main-column">
      <header className="app-topbar"><div className="app-topbar-heading"><SidebarToggle collapsed={collapsed} onToggle={toggleSidebar} controls="system-admin-sidebar" /><strong>{resolvePageTitle(systemAdminNavigation, pathname, 'Tổng quan hệ thống', systemAdminExtraTitles)}</strong></div><div className="topbar-scope"><span>Phạm vi</span><strong>Toàn hệ thống</strong><NotificationBell /></div></header>
      <header className="mobile-header" inert={menuOpen || undefined}>
        <button className="mobile-menu-button" type="button" aria-label="Mở menu" aria-controls="system-admin-sidebar" aria-expanded={menuOpen} onClick={openMenu}><MenuOutlined aria-hidden="true" /></button>
        <Link to="/" aria-label="AgriDrone - Trang chủ" onClick={closeMenu}><BrandMark /></Link>
        <NotificationBell mobile />
      </header>
      <main className="app-content" id="main-content" inert={menuOpen || undefined}><div className="page-container"><Outlet /></div></main>
    </div>
  </div></WorkspaceTheme>
}
