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
    assert.deepEqual(action.fields.find(field => field.key === 'violation').options.map(option => option.value),
      ['CUSTOMER_TERMS_VIOLATION', 'CUSTOMER_NO_ACCESS', 'CUSTOMER_OTHER_VIOLATION'])
    const values = { violation: 'CUSTOMER_NO_ACCESS', reason: '  Chủ vườn không cho đội bay vào vườn.  ' }
    await action.run(values)
    await action.run(values)
    await action.run({ ...values, violation: 'CUSTOMER_TERMS_VIOLATION' })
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
    await assert.rejects(action.run({ ...values, violation: 'SERVICE_FAILURE' }), /chọn vi phạm/)
    assert.equal(requests.length, 3)
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
})
