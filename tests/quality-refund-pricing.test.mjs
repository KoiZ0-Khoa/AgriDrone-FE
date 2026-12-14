import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

async function withModules(run) {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const workflow = await server.ssrLoadModule('/src/features/surveys/qualityRefundWorkflow.ts')
    const ui = await server.ssrLoadModule('/src/features/surveys/RefundSuggestion.tsx')
    await run({ workflow, ui })
  } finally { await server.close() }
}

// Mô phỏng đúng output BE QualityRefundSplitCalculator cho gói MAP 400 trụ, phí dịch vụ 3.400.000, T(d) 2.200.000.
const part = (confirmed, tier, refund, extra = {}) => ({ servicePart: 'MAP', totalPoles: 400, reportedErrorPoles: confirmed, confirmedErrorPoles: confirmed,
  errorRatioPercent: confirmed / 4, tier, serviceFee: 3_400_000, suggestedRefund: refund, recommendReflight: tier !== 'LEVEL_1_PARTIAL', invalidatesPart: tier === 'LEVEL_3_FULL_PART', ...extra })
const mapCalc = (mapPart, { entire = false, cap = 5_600_000 } = {}) => {
  const travel = entire ? 2_200_000 : 0
  return { isCombo: false, isManagerVerified: true, mapPart, healthPart: null, travelFee: 2_200_000, suggestedTravelRefund: travel,
    entireOrderInvalidated: entire, availableRefundCap: cap, suggestedTotalRefund: Math.min(cap, mapPart.suggestedRefund + travel) }
}

test('refund approved amount follows BE rule: whole VND between 1 and the cap, blank lets BE decide', async () => {
  await withModules(({ workflow }) => {
    assert.equal(workflow.parseApprovedAmount('', 1000), undefined)
    assert.equal(workflow.parseApprovedAmount('1.020.000', 2_000_000), 1_020_000)
    assert.equal(workflow.parseApprovedAmount('2000000', 2_000_000), 2_000_000)
    assert.throws(() => workflow.parseApprovedAmount('2000001', 2_000_000), /trần hoàn/)
    assert.throws(() => workflow.parseApprovedAmount('0', 2_000_000), /lớn hơn 0/)
    assert.throws(() => workflow.parseApprovedAmount('12,5a', 2_000_000), /nguyên/)
    assert.equal(workflow.defaultApprovedAmount(mapCalc(part(40, 'LEVEL_1_PARTIAL', 340_000))), '340000')
    assert.equal(workflow.defaultApprovedAmount(null), '')
    assert.equal(workflow.refundTierLabel('UNKNOWN'), 'UNKNOWN')
  })
})

test('admin refund suggestion shows tiers for 10% / 30% / 60% and travel fee only when the whole order is invalid', async () => {
  await withModules(({ ui }) => {
    const render = calc => renderToStaticMarkup(h(ui.RefundSuggestion, { calc, currency: 'VND' }))
    const level1 = render(mapCalc(part(40, 'LEVEL_1_PARTIAL', 340_000)))
    for (const text of ['Mức 1 · hoàn theo tỷ lệ', '40 / 400 \\(10%\\)', '340\\.000', 'Không hoàn, chỉ hoàn khi toàn bộ đơn vô hiệu']) assert.match(level1, new RegExp(text), text)
    assert.doesNotMatch(level1, /Đề xuất bay lại/)
    const level2 = render(mapCalc(part(120, 'LEVEL_2_REFLIGHT_OR_PARTIAL', 1_020_000)))
    for (const text of ['Mức 2 · bay lại hoặc hoàn theo tỷ lệ', '30%', 'Đề xuất bay lại', '1\\.020\\.000']) assert.match(level2, new RegExp(text), text)
    const level3 = render(mapCalc(part(240, 'LEVEL_3_FULL_PART', 3_400_000), { entire: true }))
    for (const text of ['Mức 3 · hoàn toàn bộ phần', '60%', 'Toàn bộ đơn vô hiệu', 'Hoàn <strong>2\\.200\\.000', 'Tổng gợi ý hoàn</dt><dd><strong>5\\.600\\.000']) assert.match(level3, new RegExp(text), text)
    // Trần hoàn chặn tổng gợi ý.
    assert.match(render(mapCalc(part(240, 'LEVEL_3_FULL_PART', 3_400_000), { entire: true, cap: 3_000_000 })), /Tổng gợi ý hoàn<\/dt><dd><strong>3\.000\.000/)
    // COMBO: chỉ phần MAP ở mức 3, phần sức khỏe không lỗi → không hoàn T(d).
    const combo = { isCombo: true, isManagerVerified: true, travelFee: 2_200_000, suggestedTravelRefund: 0, entireOrderInvalidated: false, availableRefundCap: 7_300_000, suggestedTotalRefund: 2_550_000,
      mapPart: { ...part(200, 'LEVEL_3_FULL_PART', 2_550_000), totalPoles: 300, errorRatioPercent: 66.67, serviceFee: 2_550_000 },
      healthPart: { servicePart: 'PLANT_HEALTH', totalPoles: 300, reportedErrorPoles: 0, confirmedErrorPoles: 0, errorRatioPercent: 0, tier: 'NONE', serviceFee: 2_550_000, suggestedRefund: 0, recommendReflight: false, invalidatesPart: false } }
    const comboPage = render(combo)
    for (const text of ['Bản đồ \\(MAP\\)', 'Sức khỏe cây', 'Không có sai sót được xác nhận', 'Không hoàn, chỉ hoàn khi toàn bộ đơn vô hiệu', 'Tổng gợi ý hoàn</dt><dd><strong>2\\.550\\.000']) assert.match(comboPage, new RegExp(text), text)
    assert.doesNotMatch(comboPage, /Toàn bộ đơn vô hiệu/)
    assert.match(render({ ...combo, isManagerVerified: false }), /sau khi Manager xác minh/)
  })
})

test('owner sees only the tier per part, never fees, cap or suggested amounts', async () => {
  await withModules(({ ui }) => {
    const page = renderToStaticMarkup(h(ui.RefundTierSummary, { calc: mapCalc(part(120, 'LEVEL_2_REFLIGHT_OR_PARTIAL', 1_020_000)) }))
    assert.match(page, /Mức sai sót · Bản đồ \(MAP\)/)
    assert.match(page, /Mức 2 · bay lại hoặc hoàn theo tỷ lệ/)
    assert.doesNotMatch(page, /3\.400\.000|1\.020\.000|5\.600\.000|Trần|Gợi ý/)
    assert.equal(renderToStaticMarkup(h(ui.RefundTierSummary, { calc: { ...mapCalc(part(0, 'NONE', 0)) } })), '')
  })
})
