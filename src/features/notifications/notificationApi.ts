import { apiRequest } from '../../api/client'

export type NotificationTarget =
  | { type: 'SURVEY_RESULT'; orderId: string }
  | { type: 'QUALITY_REFUND'; orderId: string; caseId: string }
  | { type: 'SURVEY_REQUEST'; requestId: string }
  | { type: 'SURVEY_ORDER'; orderId: string }

export type WebNotification = {
  id: string
  title: string
  message: string
  farmName: string | null
  createdAt: string
  isRead: boolean
  target: NotificationTarget | null
}

type NotificationPage = { items: WebNotification[]; nextCursor: string | null }

const root = '/api/notifications'

export function getNotifications(token: string, unreadOnly: boolean, cursor: string | null, signal?: AbortSignal) {
  const params = new URLSearchParams({ pageSize: '20', unreadOnly: String(unreadOnly) })
  if (cursor) params.set('cursor', cursor)
  return apiRequest<NotificationPage>(`${root}?${params}`, { token, signal, cache: 'no-store' })
}

export const getUnreadNotificationCount = (token: string, signal?: AbortSignal) =>
  apiRequest<{ unreadCount: number }>(`${root}/unread-count`, { token, signal, cache: 'no-store' })

export const markNotificationRead = (token: string, notificationId: string) =>
  apiRequest<void>(`${root}/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH', token })

export const markAllNotificationsRead = (token: string) =>
  apiRequest<void>(`${root}/read-all`, { method: 'POST', token })
