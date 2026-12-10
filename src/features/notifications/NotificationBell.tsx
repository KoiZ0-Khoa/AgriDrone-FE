import { BellOutlined } from '@ant-design/icons'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Badge, Button, Drawer, Empty, Segmented, Spin } from 'antd'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { useAuth } from '../auth/AuthContext'
import type { AuthSession } from '../auth/types'
import { matchesSurveyQuery, surveyQueryPrefixes, type SurveyChange } from '../surveys/surveyRealtime'
import { getNotifications, getUnreadNotificationCount, markAllNotificationsRead, markNotificationRead, type WebNotification } from './notificationApi'
import { adminNotificationHint, notificationDestination } from './notificationNavigation'
import { findSystemOrderByNumber } from '../surveys/systemOrderApi'
import { watchWebChanges } from './notificationRealtime'
import './notifications.css'

const mobileQuery = '(max-width: 900px)'
function subscribeToViewport(onChange: () => void) {
  const media = window.matchMedia(mobileQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
const isMobileViewport = () => window.matchMedia(mobileQuery).matches
const isDesktopSnapshot = () => false
const unavailable = (error: unknown) => error instanceof ApiError && [404, 501].includes(error.status)
const formatTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' })

export function NotificationBell({ mobile = false }: { mobile?: boolean }) {
  const { session } = useAuth()
  const isMobile = useSyncExternalStore(subscribeToViewport, isMobileViewport, isDesktopSnapshot)
  if (mobile !== isMobile || !session || !['OWNER', 'SYSTEM_MANAGER', 'SYSTEM_ADMIN'].includes(session.role)) return null
  const scope = [session.role, session.email, session.tenant?.id ?? null] as const
  return <NotificationCenter key={JSON.stringify(scope)} session={session} scope={scope} />
}

type ReadAction = { all: true } | { notificationId: string; destination: string | null }

function NotificationCenter({ session, scope }: { session: AuthSession; scope: readonly [AuthSession['role'], string, string | null] }) {
  const [open, setOpen] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const client = useQueryClient()
  const navigate = useNavigate()
  const token = session.accessToken
  const [role, email, tenantId] = scope
  const key = ['web-notifications', ...scope] as const
  const count = useQuery({
    queryKey: [...key, 'unread-count'],
    queryFn: ({ signal }) => getUnreadNotificationCount(token, signal),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const list = useInfiniteQuery({
    queryKey: [...key, 'list', unreadOnly],
    queryFn: ({ signal, pageParam }) => getNotifications(token, unreadOnly, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.nextCursor || undefined,
    enabled: open,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  useEffect(() => {
    function refreshNotifications() {
      void client.invalidateQueries({ queryKey: ['web-notifications', role, email, tenantId] })
    }
    function refreshSurveys(change?: SurveyChange) {
      const prefixes = surveyQueryPrefixes(role, email, tenantId, change)
      if (prefixes.length) void client.invalidateQueries({ predicate: query => matchesSurveyQuery(query.queryKey, prefixes) })
    }
    return watchWebChanges(token, {
      connected: () => { refreshNotifications(); refreshSurveys() },
      notificationsChanged: refreshNotifications,
      surveyChanged: refreshSurveys,
    })
  }, [client, token, role, email, tenantId])

  const read = useMutation({
    mutationFn: (action: ReadAction) => 'all' in action ? markAllNotificationsRead(token) : markNotificationRead(token, action.notificationId),
    onSuccess: (_response, action) => {
      void client.invalidateQueries({ queryKey: key })
      if ('destination' in action && action.destination) {
        setOpen(false)
        void navigate(action.destination)
      }
    },
  })
  function hasDestination(item: WebNotification) {
    if (notificationDestination(session.role, item.target)) return true
    return Boolean(adminNotificationHint(session.role, item).fallbackPath)
  }

  async function resolveDestination(item: WebNotification) {
    const direct = notificationDestination(session.role, item.target)
    if (direct) return direct
    const hint = adminNotificationHint(session.role, item)
    if (!hint.orderNumber) return hint.fallbackPath
    try {
      const order = await findSystemOrderByNumber(token, hint.orderNumber)
      if (order) return `/system/survey-orders/${encodeURIComponent(order.surveyOrderId)}${hint.anchor ?? ''}`
    } catch {
      // Fallback to orders list if lookup fails.
    }
    return hint.fallbackPath
  }

  async function openItem(item: WebNotification) {
    if (resolvingId) return
    setResolvingId(item.id)
    try {
      const destination = await resolveDestination(item)
      if (!item.isRead) {
        read.mutate({ notificationId: item.id, destination })
      } else if (destination) {
        setOpen(false)
        void navigate(destination)
      }
    } finally {
      setResolvingId(null)
    }
  }

  const unreadCount = count.isSuccess ? count.data.unreadCount : 0
  const items = Array.from(new Map(list.data?.pages.flatMap(page => page.items).map(item => [item.id, item])).values())
  const hasUnread = unreadCount > 0 || items.some(item => !item.isRead)

  return <div className="notification-bell">
    <Badge count={unreadCount} overflowCount={99} size="small">
      <Button icon={<BellOutlined aria-hidden="true" />} aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'}
        aria-haspopup="dialog" aria-expanded={open} title="Thông báo" onClick={() => { read.reset(); setOpen(true) }} />
    </Badge>
    <Drawer title="Thông báo" size="min(420px, 100vw)" open={open} onClose={() => setOpen(false)}>
      <div className="notification-toolbar">
        <Segmented aria-label="Lọc thông báo" options={[{ label: 'Tất cả', value: 'all' }, { label: 'Chưa đọc', value: 'unread' }]}
          value={unreadOnly ? 'unread' : 'all'} onChange={value => setUnreadOnly(value === 'unread')} />
        <Button type="link" size="small" disabled={!hasUnread || read.isPending || list.isError} onClick={() => read.mutate({ all: true })}>Đánh dấu tất cả đã đọc</Button>
      </div>
      {read.isError ? <Alert type="error" showIcon title="Chưa đánh dấu được thông báo. Hãy thử lại." /> : null}
      {list.isPending ? <div className="notification-state" role="status"><Spin /> Đang tải thông báo</div>
        : list.isError && !list.isFetchNextPageError ? <Alert type="warning" showIcon title={unavailable(list.error) ? 'Thông báo web chưa khả dụng.' : 'Chưa tải được thông báo.'}
          action={<Button size="small" loading={list.isFetching} onClick={() => { void list.refetch(); void count.refetch() }}>Tải lại</Button>} />
        : items.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={unreadOnly ? 'Không có thông báo chưa đọc.' : 'Chưa có thông báo.'} />
        : <ul className="notification-list">
          {items.map(item => <li key={item.id}>
            <button type="button" className={`notification-item${item.isRead ? '' : ' is-unread'}`} disabled={read.isPending || resolvingId !== null || (item.isRead && !hasDestination(item))}
              onClick={() => { void openItem(item) }}>
              <span className="notification-item__title">{item.title}{!item.isRead ? <span className="notification-item__unread">Chưa đọc</span> : null}</span>
              <span>{item.message}</span>
              <span className="notification-item__meta">{item.farmName ? `${item.farmName} · ` : ''}{Number.isFinite(Date.parse(item.createdAt)) ? <time dateTime={item.createdAt}>{formatTime.format(new Date(item.createdAt))}</time> : null}</span>
            </button>
          </li>)}
        </ul>}
      {list.isFetchNextPageError ? <Alert type="warning" showIcon title="Chưa tải được thông báo cũ hơn." /> : null}
      {list.hasNextPage && (!list.isError || list.isFetchNextPageError) ? <div className="notification-state"><Button loading={list.isFetchingNextPage} disabled={list.isFetching && !list.isFetchingNextPage} onClick={() => { void list.fetchNextPage() }}>Xem thông báo cũ hơn</Button></div> : null}
    </Drawer>
  </div>
}
