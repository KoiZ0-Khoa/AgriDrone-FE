import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = dataUrl(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const api = await import(dataUrl(compile('../src/features/notifications/notificationApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const { notificationDestination } = await import(dataUrl(compile('../src/features/notifications/notificationNavigation.ts')))

test('notification navigation opens the exact refund case for each viewer and protects owner result routes', () => {
  const refund = { type: 'QUALITY_REFUND', orderId: 'order-1', caseId: 'CASE-1' }
  assert.equal(notificationDestination('OWNER', refund), '/survey-payments/order-1/result#refund-case-case-1')
  assert.equal(notificationDestination('SYSTEM_MANAGER', refund), '/manager/orders/order-1#refund-case-case-1')
  assert.equal(notificationDestination('SYSTEM_ADMIN', refund), '/system/survey-orders/quality-refunds/order-1#refund-case-case-1')
  assert.equal(notificationDestination('MEMBER', refund), null)
  assert.equal(notificationDestination('SYSTEM_MANAGER', { type: 'SURVEY_RESULT', orderId: 'order-1' }), null)
  assert.equal(notificationDestination('OWNER', { type: 'SURVEY_RESULT', orderId: 'order-1' }), '/survey-payments/order-1/result')
  assert.equal(notificationDestination('OWNER', { type: 'EXTERNAL', orderId: 'https://example.test' }), null)
  assert.equal(notificationDestination('OWNER', null), null)
})

test('survey request and order notifications open the route for the receiving role', () => {
  const request = { type: 'SURVEY_REQUEST', requestId: 'request-1' }
  assert.equal(notificationDestination('SYSTEM_ADMIN', request), '/system/survey-requests/request-1')
  assert.equal(notificationDestination('SYSTEM_ADMIN', { ...request, requestId: '' }), null)
  assert.equal(notificationDestination('SYSTEM_MANAGER', request), null)
  assert.equal(notificationDestination('OWNER', request), null)

  const order = { type: 'SURVEY_ORDER', orderId: 'order-1' }
  assert.equal(notificationDestination('OWNER', order), '/survey-payments/order-1')
  assert.equal(notificationDestination('SYSTEM_MANAGER', order), '/manager/orders/order-1')
  assert.equal(notificationDestination('SYSTEM_ADMIN', order), null)
})

test('notification API pages unread records and stores read status through authorized endpoints', async t => {
  const page = { items: [{ id: 'notice-1', isRead: false }], nextCursor: 'next' }
  const requests = []
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input)
    const method = options.method ?? 'GET'
    assert.equal(url.origin, 'http://test.local')
    assert.equal(options.headers.Authorization, 'Bearer token')
    if (method === 'GET') {
      assert.equal(options.signal, signal)
      assert.equal(options.cache, 'no-store')
    }
    requests.push([method, url.pathname, Object.fromEntries(url.searchParams)])
    if (url.pathname.endsWith('/unread-count')) return Response.json({ unreadCount: 1 })
    return method === 'GET' ? Response.json(page) : new Response(null, { status: 204 })
  })

  assert.deepEqual(await api.getNotifications('token', false, null, signal), page)
  await api.getNotifications('token', true, 'opaque/+=', signal)
  assert.deepEqual(await api.getUnreadNotificationCount('token', signal), { unreadCount: 1 })
  await api.markNotificationRead('token', 'notice-1')
  await api.markAllNotificationsRead('token')

  assert.deepEqual(requests, [
    ['GET', '/api/notifications', { pageSize: '20', unreadOnly: 'false' }],
    ['GET', '/api/notifications', { pageSize: '20', unreadOnly: 'true', cursor: 'opaque/+=' }],
    ['GET', '/api/notifications/unread-count', {}],
    ['PATCH', '/api/notifications/notice-1/read', {}],
    ['POST', '/api/notifications/read-all', {}],
  ])
})
