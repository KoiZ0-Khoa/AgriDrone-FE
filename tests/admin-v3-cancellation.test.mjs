import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

test('Admin cancel decision uses the V3 route, order version and replay key', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalFetch = globalThis.fetch
  try {
    const { readAuthUserId } = await server.ssrLoadModule('/src/features/auth/authStorage.ts')
    const { systemOrderCancellationAction } = await server.ssrLoadModule('/src/features/surveys/systemOrderActions.ts')
    const orderId = '809340af-0243-46a8-ad75-383c0217569b'
    const userId = '8394b473-54c7-44b9-84c7-b25f95127d2a'
    const token = 'header.' + Buffer.from(JSON.stringify({ sub: userId })).toString('base64url') + '.signature'
    assert.equal(readAuthUserId(token), userId)
    assert.equal(readAuthUserId('bad-token'), null)

    const requests = []
    globalThis.fetch = async (input, options) => {
      assert.equal(new URL(input).pathname, `/api/v3/system-admin/survey-orders/${orderId}/cancellation-decisions`)
      assert.equal(options.method, 'POST')
      assert.equal(options.headers.Authorization, `Bearer ${token}`)
      requests.push(JSON.parse(options.body))
      return Response.json({ success: true, orderId })
    }

    const order = { surveyOrderId: orderId, serviceCode: 'MAP', status: 'AWAITING_REFLIGHT_DECISION', orderVersion: 52, farmName: 'Hàm Thuận' }
    const action = systemOrderCancellationAction(token, readAuthUserId(token), order)
    assert.match(action.description, /giữ lại và không hoàn tiền/)
    assert.match(action.description, /Lỗi phía AgriDrone.*hoàn toàn bộ/)
    assert.match(action.description, /dời lịch hẹn/)
    const cause = action.fields.find(field => field.key === 'cause')
    assert.deepEqual(cause.options.map(option => option.value),
      ['CUSTOMER_TERMS_VIOLATION', 'CUSTOMER_NO_ACCESS', 'CUSTOMER_OTHER_VIOLATION', 'AGRIDRONE_SERVICE_FAILURE'])
    assert.equal(cause.options.at(-1).label, 'Lỗi phía AgriDrone · hoàn toàn bộ')
    assert.equal(action.fields.find(field => field.key === 'reason').optional, undefined, 'reason is required')
    const values = { cause: 'CUSTOMER_NO_ACCESS', reason: '  Chủ vườn không cho đội bay vào vườn.  ' }
    await action.run(values)
    await action.run(values)
    await action.run({ ...values, cause: 'CUSTOMER_TERMS_VIOLATION' })
    const [submitted, retry, newDecision] = requests
    const { operationId, payloadFingerprint, ...body } = submitted
    assert.deepEqual(body, {
      requesterId: userId, decisionKind: 'CUSTOMER_VIOLATION', requestedRetentionAmount: 0,
      reasonCode: 'CUSTOMER_NO_ACCESS', reasonDescription: 'Chủ vườn không cho đội bay vào vườn.', expectedOrderVersion: 52,
    })
    assert.equal(newDecision.decisionKind, 'CUSTOMER_VIOLATION')
    assert.equal(newDecision.reasonCode, 'CUSTOMER_TERMS_VIOLATION')
    assert.match(operationId, /^[0-9a-f-]{36}$/)
    assert.match(payloadFingerprint, /^[0-9a-f]{64}$/)
    assert.deepEqual(retry, submitted)
    assert.notEqual(newDecision.operationId, operationId)
    await assert.rejects(action.run({ ...values, cause: 'SERVICE_FAILURE' }), /chọn loại hủy/)
    await assert.rejects(action.run({ ...values, cause: 'AGRIDRONE_SERVICE_FAILURE', reason: '   ' }), /nhập lý do hủy/)
    assert.equal(requests.length, 3)
    assert.equal(action.success, 'Đã hủy đơn khảo sát', 'BE response without amounts keeps the generic message')

    // T11: xem trước theo quy tắc BE (khách vi phạm giữ toàn bộ cọc đã thu) và số thực tế BE trả về.
    globalThis.fetch = async () => Response.json({ success: true, orderId, status: 'CANCELLED', refundAmount: 0, retainedAmount: 3_556_000 })
    const paid = systemOrderCancellationAction(token, userId, { ...order, depositAmount: 3_556_000, depositServicePart: 1_356_000, paidAmount: 3_556_000, currency: 'VND' })
    assert.match(paid.description, /Tiền cọc đã thu 3\.556\.000\s₫ sẽ được giữ lại và không hoàn tiền/)
    await paid.run(values)
    assert.match(paid.success, /Giữ lại 3\.556\.000\s₫, hoàn 0\s₫/)
    const unpaid = systemOrderCancellationAction(token, userId, { ...order, depositAmount: 3_556_000, depositServicePart: 1_356_000, paidAmount: 0, currency: 'VND' })
    assert.match(unpaid.description, /chưa thu tiền cọc/)
    const overpaid = systemOrderCancellationAction(token, userId, { ...order, depositAmount: 3_556_000, depositServicePart: 1_356_000, paidAmount: 5_000_000, currency: 'VND' })
    assert.match(overpaid.description, /thu nhiều hơn tiền cọc/)

    // Lỗi phía AgriDrone: decisionKind SERVICE_FAILURE, xem trước hoàn toàn bộ, thông báo theo số BE trả.
    const sent = []
    globalThis.fetch = async (input, options) => { sent.push(JSON.parse(options.body)); return Response.json({ success: true, orderId, status: 'CANCELLED', refundAmount: 3_556_000, retainedAmount: 0 }) }
    assert.match(paid.description, /Hoàn toàn bộ 3\.556\.000\s₫ đã thu/)
    const failure = systemOrderCancellationAction(token, userId, { ...order, depositAmount: 3_556_000, depositServicePart: 1_356_000, paidAmount: 3_556_000, currency: 'VND' })
    await failure.run({ cause: 'AGRIDRONE_SERVICE_FAILURE', reason: 'Drone hỏng, không thể bay trong thời hạn.' })
    assert.equal(sent[0].decisionKind, 'SERVICE_FAILURE')
    assert.equal(sent[0].reasonCode, 'AGRIDRONE_SERVICE_FAILURE')
    assert.equal(sent[0].requestedRetentionAmount, 0)
    assert.match(failure.success, /Giữ lại 0\s₫, hoàn 3\.556\.000\s₫/)
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
})
