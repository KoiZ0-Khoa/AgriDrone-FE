import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import ts from 'typescript'
import { createServer } from 'vite'

// G6 — lịch sử chuyến bay và bay lại (quality re-flight).
const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const urlFor = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = urlFor(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const v3WorkflowUrl = urlFor(compile('../src/features/surveys/v3Workflow.ts'))
const v3 = await import(v3WorkflowUrl)
const v3Api = await import(urlFor(compile('../src/features/surveys/v3Api.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const workflow = await import(urlFor(compile('../src/features/surveys/orderWorkflow.ts').replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const surveyWorkflow = await import(urlFor(compile('../src/features/surveys/workflow.ts').replace("'../../api/client'", JSON.stringify(clientUrl)).replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

const attempt = (index, status, extra = {}) => ({ captureAttemptId: `a${index}`, attemptIndex: index, status, version: 10 + index, missionId: `m${index}`, parentAttemptId: index > 1 ? `a${index - 1}` : null, parentMissionId: index > 1 ? `m${index - 1}` : null, startedAt: null, endedAt: null, history: [], ...extra })
const order = { surveyOrderId: 'order', farmId: 'farm', tenantId: 'tenant', orderVersion: 31, status: 'AWAITING_REFLIGHT_DECISION', requiresBaselineMapping: false, surveyServiceCode: 'COMBO', currentAppointmentId: null, currentAppointmentVersion: null, currentAppointmentStatus: null, currentAppointmentPurpose: null }
const scope = { surveyOrderId: 'order', farmId: 'farm', tenantId: 'tenant', orderVersion: 31, orderStatus: 'AWAITING_REFLIGHT_DECISION', requiresBaselineMapping: false, serviceReviewedAt: null }
const values = { droneId: 'drone-2', scheduledDate: '2099-03-04', reason: '  Ảnh mờ do gió mạnh  ', technicalQualityEvidence: ' LOG-778 ' }

test('reflight parent is the latest attempt when it failed or needs a reflight, and only while nothing is active', () => {
  assert.equal(v3.reflightParentAttempt([attempt(1, 'FLIGHT_FAILED')]).captureAttemptId, 'a1')
  assert.equal(v3.reflightParentAttempt([attempt(1, 'ACCEPTED'), attempt(2, 'REFLIGHT_REQUIRED')]).captureAttemptId, 'a2')
  // Lần cũ lỗi nhưng đã có lần bay lại mới hơn: không lấy lần cũ.
  assert.equal(v3.reflightParentAttempt([attempt(1, 'FLIGHT_FAILED'), attempt(2, 'PLANNED')]), null)
  for (const status of ['ACCEPTED', 'CANCELLED', 'IN_FLIGHT', 'PROCESSING']) assert.equal(v3.reflightParentAttempt([attempt(1, status)]), null, status)
  assert.equal(v3.reflightParentAttempt([attempt(1, 'FLIGHT_FAILED', { version: 0 })]), null)
  assert.equal(v3.reflightParentAttempt([]), null)
  assert.equal(v3.canCreateQualityReflight('AWAITING_REFLIGHT_DECISION', [attempt(1, 'FLIGHT_FAILED')]), true)
  for (const status of ['READY_FOR_CAPTURE', 'CAPTURING', 'AWAITING_APPOINTMENT', 'CANCELLED']) assert.equal(v3.canCreateQualityReflight(status, [attempt(1, 'FLIGHT_FAILED')]), false, status)
})

test('drones for a reflight must cover every pinned service capability', () => {
  assert.equal(v3.droneSupportsService(['BASELINE_MAPPING'], 'MAP'), true)
  assert.equal(v3.droneSupportsService(['baseline_mapping'], 'MAP'), true)
  assert.equal(v3.droneSupportsService(['BASELINE_MAPPING'], 'COMBO'), false)
  assert.equal(v3.droneSupportsService(['BASELINE_MAPPING', 'PLANT_HEALTH'], 'COMBO'), true)
  assert.equal(v3.droneSupportsService(['PLANT_HEALTH'], 'COMBO'), false)
  assert.equal(v3.droneSupportsService(undefined, 'MAP'), false)
  assert.equal(v3.droneSupportsService(['BASELINE_MAPPING'], null), false)
})

test('reflight body uses the observed Order and parent versions and trims the text', () => {
  const now = Date.parse('2099-03-01T00:00:00Z')
  const { parentAttemptId, body } = workflow.qualityReflightBody(order, scope, [attempt(1, 'FLIGHT_FAILED')], values, now)
  assert.equal(parentAttemptId, 'a1')
  assert.deepEqual(body, { droneId: 'drone-2', scheduledDate: '2099-03-04', expectedOrderVersion: 31, expectedParentAttemptVersion: 11, reason: 'Ảnh mờ do gió mạnh', technicalQualityEvidence: 'LOG-778' })
})

test('reflight and drone availability use the same one-minute buffer before midnight in Vietnam', () => {
  const day = '2099-03-04'
  const lastValid = Date.parse('2099-03-04T16:58:59Z')
  const cutoff = Date.parse('2099-03-04T16:59:00Z')
  const attempts = [attempt(1, 'FLIGHT_FAILED')]

  assert.deepEqual(workflow.captureScheduleWindowForDate(day, lastValid), {
    startAt: '2099-03-04T16:59:59.000Z', endAt: '2099-03-04T17:00:00.000Z',
  })
  assert.equal(workflow.qualityReflightBody(order, scope, attempts, values, lastValid).body.scheduledDate, day)
  assert.equal(workflow.captureScheduleWindowForDate(day, cutoff), null)
  assert.throws(() => workflow.qualityReflightBody(order, scope, attempts, values, cutoff), /hôm nay/)

  assert.deepEqual(workflow.captureScheduleWindowForDate('2099-03-05', Date.parse('2099-03-04T16:59:45Z')), {
    startAt: '2099-03-04T17:00:00.000Z', endAt: '2099-03-05T17:00:00.000Z',
  })
})

test('reflight body refuses stale contexts, missing drone, past dates and invalid text', () => {
  const now = Date.parse('2099-03-01T00:00:00Z')
  const failed = [attempt(1, 'FLIGHT_FAILED')]
  assert.throws(() => workflow.qualityReflightBody({ ...order, orderVersion: 30 }, scope, failed, values, now), /không đồng nhất/)
  assert.throws(() => workflow.qualityReflightBody({ ...order, status: 'CAPTURING' }, { ...scope, orderStatus: 'CAPTURING' }, failed, values, now), /chờ quyết định bay lại/)
  assert.throws(() => workflow.qualityReflightBody(order, scope, [attempt(1, 'ACCEPTED')], values, now), /chờ quyết định bay lại/)
  assert.throws(() => workflow.qualityReflightBody(order, scope, failed, { ...values, droneId: undefined }, now), /drone/)
  for (const scheduledDate of ['', '2099-02-30', 'tomorrow']) assert.throws(() => workflow.qualityReflightBody(order, scope, failed, { ...values, scheduledDate }, now), /hợp lệ/)
  assert.throws(() => workflow.qualityReflightBody(order, scope, failed, { ...values, scheduledDate: '2099-02-28' }, now), /hôm nay/)
  for (const changes of [{ reason: '  ' }, { reason: 'r'.repeat(501) }, { technicalQualityEvidence: '' }, { technicalQualityEvidence: 'e'.repeat(501) }]) assert.throws(() => workflow.qualityReflightBody(order, scope, failed, { ...values, ...changes }, now))
})

test('post-flight quality rejection posts reason, evidence and versions to the current attempt', async () => {
  const body = { expectedOrderVersion: 31, expectedAttemptVersion: 11, reason: 'Ảnh mờ', technicalQualityEvidence: 'Ảnh IMG_001', operationId: 'op', payloadFingerprint: 'f'.repeat(64) }
  const result = { success: true, attemptId: 'a/1', status: 'ReflightRequired', version: 12, orderVersion: 32 }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/v3/system-manager/survey-orders/o%2F1/capture-attempts/a%2F1/reject-quality')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer manager')
    assert.deepEqual(JSON.parse(options.body), body)
    return Response.json(result)
  }
  assert.deepEqual(await v3Api.rejectCaptureQuality('manager', 'o/1', 'a/1', body), result)
  globalThis.fetch = async () => Response.json({ title: 'REJECT_QUALITY_VERSION_CONFLICT', status: 409 }, { status: 409 })
  await assert.rejects(v3Api.rejectCaptureQuality('manager', 'o/1', 'a/1', body), error => error.status === 409 && error.code === 'REJECT_QUALITY_VERSION_CONFLICT')
})

test('reflight API posts to the parent attempt route and reads coordinator errors from the title', async () => {
  const body = { droneId: 'drone-2', scheduledDate: '2099-03-04', expectedOrderVersion: 31, expectedParentAttemptVersion: 11, reason: 'r', technicalQualityEvidence: 'e', operationId: 'op', payloadFingerprint: 'f'.repeat(64) }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/v3/system-manager/survey-orders/o%2F1/capture-attempts/a%2F1/quality-reflights')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer manager')
    assert.deepEqual(JSON.parse(options.body), body)
    return Response.json({ success: true, successorAttemptId: 'a2', successorAttemptIndex: 2, newMissionId: 'm2', status: 'Planned', version: 1 }, { status: 201 })
  }
  const result = await v3Api.createQualityReflight('manager', 'o/1', 'a/1', body)
  assert.equal(result.successorAttemptIndex, 2)
  assert.equal(result.newMissionId, 'm2')
  for (const [code, pattern] of [['REFLIGHT_VERSION_CONFLICT', /vừa được cập nhật/], ['DEPOSIT_NOT_SATISFIED', /cọc/], ['DRONE_NOT_READY', /Drone/], ['APPOINTMENT_WINDOW_INVALID', /khung giờ/]]) {
    globalThis.fetch = async () => Response.json({ title: code, detail: 'English detail', status: 409 }, { status: 409 })
    await assert.rejects(v3Api.createQualityReflight('manager', 'o/1', 'a/1', body), error => error.code === code && pattern.test(surveyWorkflow.workflowError(error)))
  }
})

test('disease capture sends one Vietnam-time scheduledDate and the new BE routes', async () => {
  // 2099-03-01 18:00 giờ Việt Nam.
  const now = Date.parse('2099-03-01T11:00:00Z')
  assert.equal(workflow.diseaseCaptureDateError('2099-03-01', now), undefined)
  assert.equal(workflow.diseaseCaptureDateError('2099-03-05', now), undefined)
  assert.equal(workflow.diseaseCaptureDateError(undefined, now), undefined)
  assert.match(workflow.diseaseCaptureDateError('2099-02-28', now), /từ hôm nay \(2099-03-01\)/)
  assert.match(workflow.diseaseCaptureDateError('2099-02-30', now), /không hợp lệ/)
  assert.match(workflow.diseaseCaptureDateError('01/03/2099', now), /không hợp lệ/)
  // 23:59:30 giờ Việt Nam: không còn đủ thời gian trong ngày.
  assert.match(workflow.diseaseCaptureDateError('2099-03-01', Date.parse('2099-03-01T16:59:30Z')), /từ hôm nay/)

  const root = '/api/v3/system-manager/survey-orders/o%2F1'
  const schedule = { droneId: 'drone-2', expectedOrderVersion: 31, scheduledDate: '2099-03-01' }
  const result = { success: true, attemptId: 'a2', attemptIndex: 2, missionId: 'm2', status: 'Planned', version: 1 }
  const calls = []
  globalThis.fetch = async (input, options) => {
    const url = new URL(input)
    assert.equal(options.headers.Authorization, 'Bearer manager')
    calls.push([options.method ?? 'GET', url.pathname, options.body ? JSON.parse(options.body) : Object.fromEntries(url.searchParams)])
    return Response.json(options.method ? result : { drones: [] }, { status: options.method === 'POST' ? 201 : 200 })
  }
  await v3Api.getV3DiseaseCaptureDrones('manager', 'o/1', '2099-03-01')
  assert.deepEqual(await v3Api.scheduleDiseaseCapture('manager', 'o/1', { ...schedule, operationId: 'op' }), result)
  assert.deepEqual(await v3Api.rescheduleDiseaseCapture('manager', 'o/1', 'a/2', schedule), result)
  assert.deepEqual(calls, [
    ['GET', root + '/drones/available', { scheduledDate: '2099-03-01' }],
    ['POST', root + '/disease-capture-attempts', { ...schedule, operationId: 'op' }],
    ['PUT', root + '/disease-capture-attempts/a%2F2/appointment', schedule],
  ])
})

test('every BE capture attempt action has a Vietnamese history label', () => {
  for (const action of ['CreateInitial', 'CreateSuccessor', 'MarkPreflightReady', 'InvalidatePreflight', 'StartFlight', 'RecordFlightCompleted', 'RecordFlightFailed', 'MarkUploaded', 'StartProcessing', 'AcceptProcessing', 'RequireReflight', 'Cancel']) {
    assert.ok(v3.captureAttemptActionLabels[action], action)
  }
})

test('Manager history shows the saved evidence on the reflight entry and accepts older responses', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null } })
  try {
    const { CaptureAttemptHistory } = await server.ssrLoadModule('/src/features/surveys/CaptureAttemptHistory.tsx')
    const entry = { transitionSequence: 1, action: 'CreateSuccessor', fromStatus: null, toStatus: 'PLANNED',
      reason: 'Ảnh mờ do gió mạnh', createdAt: '2026-12-05T07:00:00Z' }
    const first = attempt(1, 'FLIGHT_FAILED', { history: [{ ...entry, action: 'RecordFlightFailed', technicalQualityEvidence: 'Mã nội bộ khác' }] })
    const reflight = attempt(2, 'PLANNED', { history: [{ ...entry, technicalQualityEvidence: 'LOG-778' }] })
    const render = attempts => renderToStaticMarkup(h(MemoryRouter, null, h(CaptureAttemptHistory, {
      attempts, error: null, loading: false, farmId: 'farm', orderId: 'order',
    })))
    globalThis.fetch = async () => Response.json([reflight, first])
    const html = render(await v3Api.getCaptureAttempts('manager', 'order'))
    assert.match(html, /Lý do bay lại.*Ảnh mờ do gió mạnh.*Căn cứ kỹ thuật.*LOG-778/s)
    assert.doesNotMatch(html, /Mã nội bộ khác/)
    assert.doesNotMatch(render([{ ...reflight, history: [entry] }]), /Căn cứ kỹ thuật/)
  } finally {
    await server.close()
  }
})
