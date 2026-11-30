import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = dataUrl(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const client = await import(clientUrl)
const api = await import(dataUrl(compile('../src/features/notifications/notificationApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const { notificationDestination } = await import(dataUrl(compile('../src/features/notifications/notificationNavigation.ts')))
const mapWorkflowUrl = dataUrl(compile('../src/features/surveys/baseMapWorkflow.ts'))
const surveyRealtimeUrl = dataUrl(compile('../src/features/surveys/surveyRealtime.ts').replace("'./baseMapWorkflow'", JSON.stringify(mapWorkflowUrl)))
const { matchesSurveyQuery, surveyQueryPrefixes } = await import(surveyRealtimeUrl)
const { watchWebChanges } = await import(dataUrl(compile('../src/features/notifications/notificationRealtime.ts')
  .replace("'../../api/client'", JSON.stringify(clientUrl))
  .replace("'../surveys/surveyRealtime'", JSON.stringify(surveyRealtimeUrl))))

const requestId = '10000000-0000-4000-8000-000000000001'
const orderId = '10000000-0000-4000-8000-000000000002'
const farmId = '10000000-0000-4000-8000-000000000003'
const otherOrderId = '10000000-0000-4000-8000-000000000004'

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

test('one authenticated stream dispatches notification and survey changes and aborts on cleanup', { timeout: 3000 }, async t => {
  const encoder = new TextEncoder()
  let writer
  const body = new ReadableStream({ start(controller) { writer = controller } })
  let signal
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'http://test.local/api/notifications/stream')
    assert.equal(options.headers.Accept, 'text/event-stream')
    assert.equal(options.headers.Authorization, 'Bearer token')
    assert.equal(options.cache, 'no-store')
    signal = options.signal
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
  })

  const connected = Promise.withResolvers()
  const surveyChanged = Promise.withResolvers()
  let notificationUpdates = 0
  const surveyUpdates = []
  const stop = watchWebChanges('token', {
    connected: connected.resolve,
    notificationsChanged: () => { notificationUpdates++ },
    surveyChanged: change => { surveyUpdates.push(change); surveyChanged.resolve() },
  })
  try {
    await connected.promise
    writer.enqueue(encoder.encode(': heartbeat\r\n\r\nevent: ignored\ndata: {}\n\nevent: notificat'))
    writer.enqueue(encoder.encode('ions.changed\r\ndata: {}\r'))
    writer.enqueue(encoder.encode('\n\r\n'))
    writer.enqueue(encoder.encode('event: survey.changed\ndata: invalid\n\nevent: survey.changed\ndata: {"type":"SURVEY_ORDER","orderId":"not-a-guid"}\n\n'))
    writer.enqueue(encoder.encode(`event: survey.changed\ndata: {"type":"SURVEY_PAYMENT",\ndata: "orderId":"${orderId}","farmId":"${farmId}"}\n\n`))
    await surveyChanged.promise
    assert.equal(notificationUpdates, 1)
    assert.deepEqual(surveyUpdates, [{ type: 'SURVEY_PAYMENT', orderId, farmId }])
  } finally {
    stop()
    writer.close()
  }
  assert.equal(signal.aborted, true)
})

test('survey change refreshes only queries for the matching role, resource and tenant', () => {
  const email = 'account@agridrone.test'
  const tenantId = 'tenant-1'
  const request = { type: 'SURVEY_REQUEST', requestId }
  const adminRequests = surveyQueryPrefixes('SYSTEM_ADMIN', email, null, request)
  assert.equal(matchesSurveyQuery(['survey-requests', 1, {}], adminRequests), true)
  assert.equal(matchesSurveyQuery(['survey-request', requestId], adminRequests), true)
  assert.equal(matchesSurveyQuery(['survey-request', otherOrderId], adminRequests), false)
  assert.deepEqual(surveyQueryPrefixes('OWNER', email, tenantId, request), [])

  const order = { type: 'SURVEY_ORDER', orderId, farmId }
  const managerOrders = surveyQueryPrefixes('SYSTEM_MANAGER', email, null, order)
  assert.equal(matchesSurveyQuery(['manager-orders', 1, ''], managerOrders), true)
  assert.equal(matchesSurveyQuery(['manager-order-context', orderId], managerOrders), true)
  assert.equal(matchesSurveyQuery(['capture-attempts', otherOrderId], managerOrders), false)
  assert.equal(matchesSurveyQuery(['quality-refunds', 'manager', email, orderId], managerOrders), false)

  const payments = surveyQueryPrefixes('OWNER', email, tenantId, { ...order, type: 'SURVEY_PAYMENT' })
  assert.equal(matchesSurveyQuery(['owner-survey-invoice', tenantId, orderId], payments), true)
  assert.equal(matchesSurveyQuery(['owner-payment-history', 'other-tenant', orderId], payments), false)
  assert.equal(matchesSurveyQuery(['owner-payment-history', tenantId, otherOrderId], payments), false)
  assert.equal(matchesSurveyQuery(['owner-published-result', tenantId, orderId], payments), false)

  const results = surveyQueryPrefixes('OWNER', email, tenantId, { ...order, type: 'SURVEY_RESULT' })
  assert.equal(matchesSurveyQuery(['owner-published-result', tenantId, orderId], results), true)
  assert.equal(matchesSurveyQuery(['farm-map-versions', `OWNER:${tenantId}:${email}`, farmId, false], results), true)
  assert.equal(matchesSurveyQuery(['farm-map-version', `OWNER:${tenantId}:other@agridrone.test`, farmId, requestId], results), false)

  const refunds = surveyQueryPrefixes('SYSTEM_ADMIN', email, null, { ...order, type: 'QUALITY_REFUND' })
  assert.equal(matchesSurveyQuery(['quality-refunds', 'admin', email, 'queue', 1], refunds), true)
  assert.equal(matchesSurveyQuery(['quality-refunds', 'admin', email, orderId], refunds), true)
  assert.equal(matchesSurveyQuery(['quality-refunds', 'admin', email, otherOrderId], refunds), false)
  assert.equal(matchesSurveyQuery(['quality-refunds', 'manager', email, orderId], refunds), false)
  const afterReconnect = surveyQueryPrefixes('OWNER', email, tenantId)
  assert.equal(matchesSurveyQuery(['quality-refunds', 'owner', tenantId, otherOrderId, 'cases'], afterReconnect), true)
  assert.equal(matchesSurveyQuery(['quality-refunds', 'owner', 'other-tenant', otherOrderId, 'cases'], afterReconnect), false)
})

test('missing or non-streaming endpoint leaves notification polling available', async t => {
  const responses = [
    new Response(null, { status: 404 }),
    new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const signal = new AbortController().signal
  assert.equal(await client.openApiEventStream('/api/notifications/stream', 'token', signal), null)
  assert.equal(await client.openApiEventStream('/api/notifications/stream', 'token', signal), null)
  assert.deepEqual(responses, [])
})
