import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const urlFor = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`

const clientUrl = urlFor(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const v3Workflow = await import(urlFor(compile('../src/features/surveys/v3Workflow.ts')))
const fieldCheckinWorkflow = await import(urlFor(compile('../src/features/surveys/fieldCheckinWorkflow.ts')))
const fieldCheckinApi = await import(urlFor(compile('../src/features/surveys/fieldCheckinApi.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const notifNav = await import(urlFor(compile('../src/features/notifications/notificationNavigation.ts')))
const mapWorkflowUrl = urlFor(compile('../src/features/surveys/baseMapWorkflow.ts'))
const surveyRealtime = await import(urlFor(compile('../src/features/surveys/surveyRealtime.ts').replace("'./baseMapWorkflow'", JSON.stringify(mapWorkflowUrl))))

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('Field Check-in policy validation enforces BE bounds and reuse <= TTL', () => {
  const valid = { ...fieldCheckinWorkflow.FIELD_CHECKIN_POLICY_DEFAULTS, expectedLatestVersion: 0 }
  assert.equal(fieldCheckinWorkflow.validateFieldCheckinPolicyBody(valid), null)
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, challengeTtlSeconds: 30 }))
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, challengeTtlSeconds: 120, challengeReuseMinRemainingSeconds: 180 }))
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, maxCaptureAgeSeconds: 10 }))
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, maxGpsAccuracyMeters: 2 }))
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, farmBufferMeters: 5 }))
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, maxFileSizeBytes: 100_000 }))
  assert.ok(fieldCheckinWorkflow.validateFieldCheckinPolicyBody({ ...valid, reasonCode: '   ' }))
  assert.equal(fieldCheckinWorkflow.formatFileSize(5 * 1024 * 1024), '5.00 MB')
  assert.equal(fieldCheckinWorkflow.shortSha256('a'.repeat(64)), `${'a'.repeat(10)}…${'a'.repeat(6)}`)
})

test('Field Check-in API handles 409 unconfigured active policy and calls exact Admin/Manager endpoints', async () => {
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push([options.method ?? 'GET', String(url)])
    if (String(url).endsWith('/field-checkin-policies/active')) {
      return Response.json({ title: 'FIELD_CHECKIN_POLICY_NOT_CONFIGURED', detail: 'Not configured' }, { status: 409 })
    }
    if (String(url).includes('/field-checkin-policies?')) return Response.json([])
    if (String(url).endsWith('/field-checkin-policies') && options.method === 'POST') return Response.json({ id: 'p1', versionNumber: 1 }, { status: 201 })
    if (String(url).endsWith('/url')) return Response.json({ url: 'https://minio.local/presigned' })
    return Response.json([])
  }

  assert.equal(await fieldCheckinApi.getActiveFieldCheckinPolicy('admin'), null)
  assert.deepEqual(await fieldCheckinApi.getFieldCheckinPolicies('admin', 0, 50), [])
  const published = await fieldCheckinApi.publishFieldCheckinPolicy('admin', { ...fieldCheckinWorkflow.FIELD_CHECKIN_POLICY_DEFAULTS, expectedLatestVersion: 0 })
  assert.equal(published.versionNumber, 1)
  assert.deepEqual(await fieldCheckinApi.getAdminOrderFieldEvidences('admin', 'ord-1'), [])
  assert.deepEqual(await fieldCheckinApi.getAdminFieldEvidenceUrl('admin', 'ord-1', 'ev-1'), { url: 'https://minio.local/presigned' })
  assert.deepEqual(await fieldCheckinApi.getManagerAttemptFieldEvidences('mgr', 'ord-1', 'att-1'), [])
  assert.deepEqual(await fieldCheckinApi.getManagerFieldEvidenceUrl('mgr', 'ord-1', 'att-1', 'ev-1'), { url: 'https://minio.local/presigned' })

  assert.deepEqual(calls, [
    ['GET', 'http://test.local/api/v3/system-admin/field-checkin-policies/active'],
    ['GET', 'http://test.local/api/v3/system-admin/field-checkin-policies?offset=0&limit=50'],
    ['POST', 'http://test.local/api/v3/system-admin/field-checkin-policies'],
    ['GET', 'http://test.local/api/v3/system-admin/survey-orders/ord-1/field-evidences'],
    ['GET', 'http://test.local/api/v3/system-admin/survey-orders/ord-1/field-evidences/ev-1/url'],
    ['GET', 'http://test.local/api/v3/system-manager/survey-orders/ord-1/capture-attempts/att-1/field-evidences'],
    ['GET', 'http://test.local/api/v3/system-manager/survey-orders/ord-1/capture-attempts/att-1/field-evidences/ev-1/url'],
  ])
})

test('Field Check-in error codes, Admin bell navigation, and SSE query invalidation work end-to-end', () => {
  for (const code of [
    'FIELD_CHECKIN_POLICY_NOT_CONFIGURED',
    'FIELD_CHECKIN_REQUIRED',
    'FIELD_CHECKIN_CHALLENGE_INVALID',
    'FIELD_CHECKIN_LIMIT_REACHED',
    'FIELD_CHECKIN_MOCK_LOCATION_REJECTED',
    'FIELD_CHECKIN_OUT_OF_RANGE',
    'FIELD_CHECKIN_HASH_MISMATCH',
  ]) {
    assert.ok(v3Workflow.v3ErrorMessage(code), `missing Vietnamese translation for ${code}`)
  }

  assert.deepEqual(
    notifNav.adminNotificationHint('SYSTEM_ADMIN', {
      title: 'Cảnh báo check-in ngoài phạm vi nông trại',
      message: 'Đơn SO-01a2608e8eac785b94b84fe96f8b7697: vị trí check-in cách nông trại 450.2 m (cho phép 300.0 m).',
      target: null,
    }),
    { orderNumber: 'SO-01a2608e8eac785b94b84fe96f8b7697', fallbackPath: '/system/survey-orders', anchor: '#field-evidences' },
  )

  const orderId = '10000000-0000-4000-8000-000000000002'
  const farmId = '10000000-0000-4000-8000-000000000003'
  const change = { type: 'SURVEY_ORDER', orderId, farmId }
  const managerPrefixes = surveyRealtime.surveyQueryPrefixes('SYSTEM_MANAGER', 'm@test', null, change)
  assert.equal(surveyRealtime.matchesSurveyQuery(['capture-attempts', orderId], managerPrefixes), true)
  assert.equal(surveyRealtime.matchesSurveyQuery(['manager-field-evidences', orderId, 'att-1'], managerPrefixes), true)
  const adminPrefixes = surveyRealtime.surveyQueryPrefixes('SYSTEM_ADMIN', 'a@test', null, change)
  assert.equal(surveyRealtime.matchesSurveyQuery(['admin-field-evidences', orderId], adminPrefixes), true)
  assert.equal(surveyRealtime.matchesSurveyQuery(['system-survey-order', orderId], adminPrefixes), true)
})
