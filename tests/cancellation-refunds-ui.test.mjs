import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from 'antd'
import { createServer } from 'vite'

const orderId = '809340af-0243-46a8-ad75-383c0217569b'

test('Admin cancellation refunds: list obligations, offer transfer only while pending, and post the exact amount', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const originalFetch = globalThis.fetch
  try {
    const api = await server.ssrLoadModule('/src/features/surveys/systemOrderApi.ts')
    const ui = await server.ssrLoadModule('/src/features/surveys/CancellationRefundsPanel.tsx')
    const seen = []
    globalThis.fetch = async (input, options = {}) => {
      seen.push({ path: new URL(input).pathname, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null })
      return Response.json(options.method === 'POST' ? { refundObligationId: 'r1', operationId: 'op', amount: 2_200_000, recordedAt: '2026-12-13T00:00:00Z' } : [])
    }
    await api.getCancellationRefunds('admin', orderId)
    await api.recordCancellationRefundTransfer('admin', orderId, 'r1', { operationId: 'op-1', transferReference: 'FT123', amount: 2_200_000 })
    assert.deepEqual(seen.map(item => [item.method, item.path]), [
      ['GET', `/api/v3/system-admin/survey-orders/${orderId}/cancellation-refunds`],
      ['POST', `/api/v3/system-admin/survey-orders/${orderId}/cancellation-refunds/r1/record-transfer`],
    ])
    assert.deepEqual(seen[1].body, { operationId: 'op-1', transferReference: 'FT123', amount: 2_200_000 })

    assert.equal(ui.canRecordCancellationRefund({ status: 'PENDING' }), true)
    assert.equal(ui.canRecordCancellationRefund({ status: 'EXECUTING' }), true)
    assert.equal(ui.canRecordCancellationRefund({ status: 'COMPLETED' }), false)
    assert.equal(ui.canRecordCancellationRefund({ status: 'CANCELLED' }), false)

    const render = (refunds, cancelled = true) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
      client.setQueryData(['system-survey-order-cancellation-refunds', orderId], refunds)
      const page = renderToStaticMarkup(h(QueryClientProvider, { client }, h(App, null, h(ui.CancellationRefundsPanel, { token: 'admin', orderId, orderNumber: 'SO-1', cancelled }))))
      client.clear()
      return page
    }
    const page = render([
      { refundObligationId: 'r1', amount: 2_200_000, currency: 'VND', status: 'PENDING', completedAt: null },
      { refundObligationId: 'r2', amount: 3_556_000, currency: 'VND', status: 'COMPLETED', completedAt: '2026-12-13T02:00:00Z' },
    ])
    for (const text of ['Hoàn tiền sau hủy đơn', 'Còn 1 khoản cần chuyển khoản', 'chưa lưu tài khoản nhận', '2\\.200\\.000', 'Chờ chuyển khoản', '3\\.556\\.000', 'Đã hoàn tiền'])
      assert.match(page, new RegExp(text), text)
    assert.equal(page.match(/Ghi nhận chuyển khoản/g)?.length, 1, 'only the pending refund has the action')
    assert.match(render([]), /Đơn không có khoản hoàn tiền/)
    assert.doesNotMatch(render([], false), /Hoàn tiền sau hủy đơn/, 'hidden while the order is not cancelled')
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
})
