import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

// Cấu hình ngưỡng AI COMBO của System Admin (GET/POST /api/v3/system-admin/combo-inference-policy).
const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = dataUrl(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const api = await import(dataUrl(compile('../src/features/surveys/comboInferencePolicyApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const { ApiError } = await import(clientUrl)
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

const current = { policyVersion: 'combo-v2', confidence: 0.25, clusterRadiusMeters: 4.5, bufferMeters: 1.5, minClusterTrees: 3,
  matchingToleranceMeters: 2.5, boundaryReviewThresholdMeters: 0.3, maxSnapDistanceMeters: 5 }

test('suggests the next policy version', () => {
  assert.equal(api.nextComboPolicyVersion('combo-v2'), 'combo-v3')
  assert.equal(api.nextComboPolicyVersion('combo-v9'), 'combo-v10')
  assert.equal(api.nextComboPolicyVersion('baseline'), 'baseline-2')
})

test('changing any threshold requires a new policy version; ranges follow the BE validator', () => {
  const next = { ...current, maxSnapDistanceMeters: 4 }
  assert.throws(() => api.comboPolicyBody(current, next), /phiên bản cấu hình mới/)
  assert.deepEqual(api.comboPolicyBody(current, { ...next, policyVersion: ' combo-v3 ' }), { ...next, policyVersion: 'combo-v3' })
  assert.deepEqual(api.comboPolicyBody(current, current), current) // không đổi gì: giữ phiên bản
  for (const [key, value] of [['matchingToleranceMeters', 0], ['boundaryReviewThresholdMeters', 1000.5], ['maxSnapDistanceMeters', -1], ['confidence', 1.2], ['minClusterTrees', 2.5]]) {
    assert.throws(() => api.comboPolicyBody(current, { ...current, policyVersion: 'combo-v3', [key]: value }), Error, key)
  }
  assert.throws(() => api.comboPolicyBody(current, { ...current, policyVersion: ' ' }), /phiên bản/)
})

test('POST sends all eight fields and maps BE errors', async () => {
  const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url: url.toString(), method: options.method, body: JSON.parse(options.body) }); return Response.json({ ...current, policyVersion: 'combo-v3' }) }
  await api.saveComboInferencePolicy('tok', current, { ...current, policyVersion: 'combo-v3', matchingToleranceMeters: 3 })
  assert.equal(calls[0].url, 'http://test.local/api/v3/system-admin/combo-inference-policy')
  assert.equal(calls[0].method, 'POST')
  assert.deepEqual(Object.keys(calls[0].body).sort(), Object.keys(current).sort())
  assert.equal(calls[0].body.matchingToleranceMeters, 3)
  assert.match(api.comboPolicyError(new ApiError(409, 'x', 'ComboInferencePolicy.VersionMustAdvance')), /phiên bản mới/)
  assert.equal(api.comboPolicyError(new Error('x')), null)
})
