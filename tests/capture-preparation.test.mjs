import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import ts from 'typescript'

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const clientUrl = dataUrl(compile('../src/api/client.ts').replace('import.meta.env.VITE_API_BASE_URL', "'http://test.local'"))
const v3WorkflowUrl = dataUrl(compile('../src/features/surveys/v3Workflow.ts'))
const workflow = await import(dataUrl(compile('../src/features/surveys/orderWorkflow.ts').replace("'./v3Workflow'", JSON.stringify(v3WorkflowUrl))))
const v3 = await import(v3WorkflowUrl)
const v3Api = await import(dataUrl(compile('../src/features/surveys/v3Api.ts').replace("'../../api/client'", JSON.stringify(clientUrl))))
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

const window = { startAt: '2099-03-03T20:30:00Z', endAt: '2099-03-04T17:00:00Z' }
const order = {
  surveyOrderId: 'order', farmId: 'farm', tenantId: 'tenant', orderVersion: 31,
  status: 'READY_FOR_CAPTURE', requiresBaselineMapping: true, surveyServiceCode: 'COMBO',
  currentAppointmentId: 'appointment', currentAppointmentVersion: 21, currentAppointmentStatus: 'CONFIRMED',
  currentAppointmentPurpose: 'CAPTURE', currentAppointmentStartAt: window.startAt, currentAppointmentEndAt: window.endAt,
}
const scope = { surveyOrderId: 'order', farmId: 'farm', tenantId: 'tenant', orderVersion: 31, orderStatus: 'READY_FOR_CAPTURE', requiresBaselineMapping: true }

test('V3 capture preparation uses a confirmed window and ignores cancelled or failed flights', () => {
  const now = Date.parse('2099-03-03T21:00:00Z')
  assert.deepEqual(workflow.capturePreparationWindow(order, scope, [], now), window)
  assert.deepEqual(workflow.capturePreparationWindow(order, scope, [{ status: 'CANCELLED' }], now), window)
  assert.deepEqual(workflow.capturePreparationWindow(order, scope, [{ status: 'FLIGHT_FAILED' }], now), window)
  for (const change of [{ surveyServiceCode: 'PLANT_HEALTH' }, { orderVersion: 32 }, { status: 'AWAITING_DEPOSIT' },
    { currentAppointmentStatus: 'PROPOSED' }, { currentAppointmentPurpose: 'PAID_SERVICE' }, { currentAppointmentVersion: 0 },
    { currentAppointmentStartAt: undefined }, { currentAppointmentEndAt: window.startAt }]) {
    assert.equal(workflow.capturePreparationWindow({ ...order, ...change }, scope, [], now), null)
  }
  assert.equal(workflow.capturePreparationWindow(order, scope, [{ status: 'PLANNED' }], now), null)
  assert.equal(workflow.capturePreparationWindow(order, scope, [{ status: 'REFLIGHT_REQUIRED' }], now), null)
  assert.equal(workflow.capturePreparationWindow(order, scope, [], Date.parse(window.endAt)), null)
})

test('initial V3 capture uses the confirmed schedule without query parameters and accepts an empty drone list', async () => {
  const signal = new AbortController().signal
  const result = { surveyOrderId: order.surveyOrderId, farmId: order.farmId, purpose: 'Capture', startAt: window.startAt, endAt: window.endAt, drones: [] }
  const drone = { id: 'combo-drone' }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/v3/system-manager/survey-orders/order/drones/available')
    assert.equal(options.headers.Authorization, 'Bearer manager')
    assert.equal(options.signal, signal)
    assert.equal(options.cache, 'no-store')
    return Response.json(result)
  }
  assert.deepEqual((await v3Api.getV3CaptureDrones('manager', order.surveyOrderId, undefined, signal)).drones, [])
  result.drones.push(drone)
  const choices = await v3Api.getV3CaptureDrones('manager', order.surveyOrderId, undefined, signal)
  assert.deepEqual(choices.drones, [drone])
  const body = { droneId: choices.drones[0].id, expectedOrderVersion: order.orderVersion }
  const operation = await v3.v3OperationFor(null, body)
  const request = { ...body, operationId: operation.operationId, payloadFingerprint: operation.payloadFingerprint }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test.local/api/v3/system-manager/survey-orders/order/capture-attempts')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer manager')
    assert.deepEqual(JSON.parse(options.body), request)
    return Response.json({ success: true, attemptId: 'a1', attemptIndex: 1, missionId: 'm1', status: 'Planned', version: 4 }, { status: 201 })
  }
  assert.equal((await v3Api.prepareCaptureAttempt('manager', order.surveyOrderId, request)).missionId, 'm1')
})

test('V3 reflight drone availability sends only the requested start and end times', async () => {
  globalThis.fetch = async url => {
    const request = new URL(url)
    assert.equal(request.pathname, '/api/v3/system-manager/survey-orders/order/drones/available')
    assert.deepEqual(Object.fromEntries(request.searchParams), window)
    return Response.json({ drones: [] })
  }
  await v3Api.getV3CaptureDrones('manager', order.surveyOrderId, window)
})

test('approval Manager picker: required for new farms, optional for V3 orders on an existing farm, hidden for legacy existing-farm orders', () => {
  assert.equal(v3.approvalManagerMode('NEW_CUSTOMER', 'MAP'), 'required')
  assert.equal(v3.approvalManagerMode('EXISTING_TENANT_NEW_FARM', 'COMBO'), 'required')
  assert.equal(v3.approvalManagerMode('EXISTING_FARM_SURVEY', 'combo'), 'optional')
  assert.equal(v3.approvalManagerMode('EXISTING_FARM_SURVEY', 'PLANT_HEALTH'), 'none')
})
