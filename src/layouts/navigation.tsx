import type { ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'

export type NavTab = { to: string; label: string; title?: string }
export type NavItem = {
  to: string
  label: string
  icon: ReactNode
  /** Chỉ active khi URL khớp chính xác `to`. */
  end?: boolean
  /** Tiêu đề topbar; mặc định là `label`. */
  title?: string
  /** Các tiền tố URL khác cũng làm mục này active (ví dụ trang chi tiết). */
  alsoActive?: string[]
  tabs?: NavTab[]
}
export type NavGroup = { label?: string; items: NavItem[] }
export type ExtraTitle = { to: string; title: string }

function matches(pathname: string, to: string, end = false) {
  return pathname === to || (!end && pathname.startsWith(to.endsWith('/') ? to : to + '/'))
}

function isItemActive(item: NavItem, pathname: string) {
  return matches(pathname, item.to, item.end) || (item.alsoActive ?? []).some(prefix => matches(pathname, prefix))
}

/** Tab có tiền tố dài nhất khớp với URL (để "/orders/quality-refunds" thắng "/orders"). */
function activeTab(tabs: NavTab[], pathname: string) {
  return tabs.filter(tab => matches(pathname, tab.to)).sort((a, b) => b.to.length - a.to.length)[0]
}

export function resolvePageTitle(groups: NavGroup[], pathname: string, fallback: string, extra: ExtraTitle[] = []) {
  const extraMatch = extra.find(entry => matches(pathname, entry.to))
  if (extraMatch) return extraMatch.title
  for (const item of groups.flatMap(group => group.items)) {
    if (!isItemActive(item, pathname)) continue
    const tab = item.tabs ? activeTab(item.tabs, pathname) : undefined
    return tab?.title ?? tab?.label ?? item.title ?? item.label
  }
  return fallback
}

export function SidebarNav({ groups, ariaLabel, onNavigate }: { groups: NavGroup[]; ariaLabel: string; onNavigate: () => void }) {
  const { pathname } = useLocation()
  return <nav className="sidebar-navigation sidebar-navigation-grouped" aria-label={ariaLabel}>
    {groups.map((group, index) => {
      const labelId = group.label ? `sidebar-group-${index}` : undefined
      return <div className="sidebar-group" role="group" aria-labelledby={labelId} key={group.label ?? index}>
        {group.label ? <span className="sidebar-group-label" id={labelId}>{group.label}</span> : null}
        {group.items.map(item => {
          const active = isItemActive(item, pathname)
          return <NavLink key={item.to} to={item.to} end={item.end} title={item.label} aria-label={item.label}
            className={() => (active ? 'active' : '')} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
            {item.icon}<span>{item.label}</span>
          </NavLink>
        })}
      </div>
    })}
  </nav>
}

/**
 * Layout route gom nhiều trang cùng chức năng dưới một mục menu.
 * Thanh tab chỉ hiện ở trang danh sách (URL khớp đúng một tab); trang chi tiết giữ nguyên bố cục.
 */
export function SectionTabs({ tabs, ariaLabel }: { tabs: NavTab[]; ariaLabel: string }) {
  const { pathname } = useLocation()
  const current = tabs.find(tab => tab.to === pathname)
  return <>
    {current ? <nav className="section-tabs" aria-label={ariaLabel}>
      {tabs.map(tab => <Link key={tab.to} to={tab.to} className={tab === current ? 'active' : undefined} aria-current={tab === current ? 'page' : undefined}>{tab.label}</Link>)}
    </nav> : null}
    <Outlet />
  </>
}
