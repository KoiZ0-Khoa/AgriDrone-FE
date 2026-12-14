# Báo giá Geoapify & Cấu hình giá động — Kế hoạch và plan triển khai FE

- **Tạo:** 11/12/2026 · **Cập nhật:** 13/12/2026
- **Nguồn BE:** nhánh `ThanhND` · commit `46de307f` → `333ac235` → **`d79b245e`** ("fix snapshot price")
- **Trao đổi với BE:**
  - `BE_XAC_NHAN_PRICING_GEOAPIFY_2026-12-11.md` (FE hỏi)
  - `BE_PHAN_HOI_PRICING_333ac235_2026-12-12.md` (FE phản hồi)
  - `Downloads/AgriDrone_Phan_Hoi_FE_Bao_Gia_Va_Cau_Hinh_Dong.md` (BE trả lời)
- **Kiểm tra BE (13/12):**
  - Build 0 warning, 0 error.
  - Test phần giá 33/33 pass. Architecture 111/111 pass.
  - UnitTests còn 17 fail. Cả 17 cũng fail trên `main`, không liên quan phần giá.
- **FE:** nhánh `PhuNG` = `origin/main` (`d9ff0b8`). **Chưa code**: plan này phải được duyệt trước.
- **Giả định:** DB sẽ được clear khi triển khai, nên FE **không giữ tương thích với đơn hoặc yêu cầu cũ**.

Ký hiệu trạng thái: ⬜ chưa làm · 🟨 đang làm · ✅ xong (đã tự test) · ⏸ chờ BE

---

## 0. Trạng thái BE & điều kiện tiên quyết

| # | Việc | Trạng thái |
|---|---|---|
| P-1 | Merge `ThanhND` vào `main` | ✅ 13/12: `origin/main` = `d8acdcb2`, đã chứa `d79b245e`. Phần thêm sau đó chỉ là check-in hiện trường mobile (LongTH), không đổi API giá / hủy / hoàn / hóa đơn / báo cáo. **Lưu ý E2E:** bắt đầu bay giờ cần `FieldCheckinPolicy` đang hiệu lực và check-in trên mobile. |
| P-2 | Chạy migration `20261210103048_V3SurveyPricingConfigs` và `20261211042731_V3DynamicPricingIntegration` trên DB local | ⬜ Không cần seed tay. Khi DB chưa có bản ghi nào, BE fallback sang `appsettings.json` (`source = DEFAULT_CONFIG`). |
| P-3 | Tài liệu tích hợp bản cập nhật | ⏸ BE dẫn tới `D:\FPT\Drone\summary\...`, đường dẫn này nằm trên máy của BE. Cần BE gửi file hoặc commit vào repo. Trong lúc chờ, FE dựng type trực tiếp từ code (mục 2). |
| P-4 | Geoapify API key cho máy local | ⬜ Không bắt buộc. Thiếu key thì BE trả `FALLBACK_HAVERSINE`, vẫn test được. |
| P-5 | Bundle chính sách thương mại vẫn phải tồn tại | ⚠ Luồng submit vẫn đọc `bundle`, `price` và `deposit` cũ để lấy id. Vì vậy sau khi clear DB, Admin **vẫn phải khởi tạo bundle một lần**. Chỉ có số tiền là lấy từ bảng giá mới. |

---

## 1. Quyết định nghiệp vụ đã chốt với BE

| Chủ đề | Chốt |
|---|---|
| Nguồn giá | Bảng `v3_survey_pricing_configs` là nguồn sự thật. Các API `prices`, `deposit-policies`, `claim-policies`, `cancellation-policies` cũ bị **deprecated cho UI**. |
| Thời điểm chốt cọc | **Lúc gửi yêu cầu.** Quote snapshot ghi lại bảng giá, khoảng cách và các khoản phí. Khi Admin duyệt, đơn giữ đúng snapshot này. |
| Công thức | Cọc = `T(d) + 30% × phí sàn`. Hóa đơn = `max(phí sàn, số trụ × đơn giá) + T(d)`. Nếu 0 trụ thì phí dịch vụ = 0. COMBO = đơn giá × 2 (khi ghi vào hóa đơn, BE chia đôi cho phần bản đồ và phần sức khỏe). |
| Khoảng cách | Đo **một chiều** từ trạm TP.HCM (`10.7769, 106.7009`) tới vườn. Đơn giá `10.000 đ/km` đã gồm cả đi lẫn về. Chỉ có **1 trạm**. |
| Ngoài phạm vi (> `maxServiceRadiusKm`) | BE **chặn** gửi yêu cầu bằng lỗi **422** `SurveyRequest.OutOfServiceRange` (mọi `AppError.Validation` của BE đều trả 422; FE map theo `errorCode`, không theo status). |
| Khoảng cách dự phòng | Vẫn được chốt, kèm `distanceSource = FALLBACK_HAVERSINE`. Admin có thể chỉnh lại khoảng cách trước khi duyệt. |
| Chỉnh tay | `PUT /api/v3/system-admin/survey-requests/{id}/pricing-override`, chỉ dùng khi yêu cầu ở trạng thái `SUBMITTED` / `UNDER_REVIEW`. BE giữ **bảng giá đã chốt** và chỉ tính lại `T(d)` cùng tiền cọc. Response có `requestVersion`. |
| Hủy đơn | Khách hủy trước hạn: giữ 30% phí sàn, hoàn `T(d)`. Lỗi phía AgriDrone: hoàn 100%. Hủy sau hạn hoặc vắng mặt: giữ toàn bộ cọc. |
| Khiếu nại | Mức 1 ≤ 20%, mức 2 trong khoảng 20–50%, mức 3 ≥ 50% số trụ sai, tính riêng phần MAP và phần sức khỏe cây. `T(d)` chỉ được hoàn khi toàn bộ đơn vô hiệu ở mức 3. |
| Thời hạn | Hạn khiếu nại mặc định 7 ngày cho cả hai loại. `rawImageRetentionDays = max(2 hạn)`. Worker chỉ xóa ảnh/video RAW, ảnh đã ghép và lịch sử bệnh được giữ lại. |
| `sharedDeposit` (catalogue) | **Deprecated.** FE không hiển thị trường này. Số cọc lấy từ `pricing-estimate`. |

---

## 2. Hợp đồng API cho FE (theo code `d79b245e`)

```ts
type PackageKind = 'MAP' | 'COMBO'
type DistanceSource = 'GEOAPIFY' | 'FALLBACK_HAVERSINE' | 'MANUAL_OVERRIDE'
type PricingSection = 'ALL' | 'SERVICE_PRICING' | 'TRAVEL' | 'OPERATIONAL_WINDOWS' | 'OPERATING_COSTS'

// ── Báo giá ───────────────────────────────────────────────────────────────
// POST /api/v3/catalog/pricing-estimate (anonymous, rate-limit 30 lần/60 s, policy riêng)
type PricingEstimateRequest = { packageKind: PackageKind; destinationLatitude: number; destinationLongitude: number; estimatedPoleCount?: number }
type PublicPricingEstimate = {
  packageKind: PackageKind; distanceKm: number; distanceSource: DistanceSource
  estimatedDriveDurationMinutes: number | null          // null khi dùng fallback / override
  isServiceable: boolean; outOfRangeMessage: string | null
  pricePerPolePerService: number; minimumTripFee: number
  travelFee: number | null; depositServicePart: number | null; depositAmount: number | null   // null khi !isServiceable
  estimatedPoleCount: number | null; estimatedServiceFee: number | null
  estimatedTotalInvoice: number | null; estimatedRemainingBalance: number | null
  currency: 'VND'; taxAndPaymentNote: string
}
// POST /api/v3/system-admin/commercial-policies/pricing-estimate
type AdminPricingEstimateRequest = PricingEstimateRequest & { overrideDistanceKm?: number; overrideLongDistanceSurcharge?: number }
type AdminPricingEstimate = PublicPricingEstimate & { estimatedManagerLabor: number | null; estimatedManagerReimbursement: number | null }

// ── Cấu hình (base /api/v3/system-admin/commercial-policies) ───────────────
// GET pricing-config · GET pricing-config/history?limit=1..100 (mảng)
type PricingConfig = {
  configId: string | null; versionNumber: number; source: 'DATABASE' | 'DEFAULT_CONFIG'
  changedSection: PricingSection; createdByName: string | null
  hubLatitude: number; hubLongitude: number
  pricePerPole: number; minTripFeeMap: number; minTripFeeCombo: number; depositRateOnFloor: number
  freeRadiusKm: number; travelRatePerKm: number; longDistanceThresholdKm: number; longDistanceSurcharge: number; maxServiceRadiusKm: number
  cancellationCutoffHours: number; healthClaimWindowDays: number; mapClaimWindowDays: number; rawImageRetentionDays: number; reflightScheduleWindowDays: number
  managerCommissionRate: number; localCarFuelAllowance: number; monthlyFixedCost: number; reflightReservePerFlight: number
  currency: 'VND'; effectiveFrom: string | null; effectiveTo: string | null
  createdBy: string | null; createdAt: string | null; reasonCode: string | null; evidenceReference: string | null
}
// GET/PUT pricing-config/{service-pricing | travel | operational-windows | operating-costs}
// GET nhóm: { configId, versionNumber (CHUNG cho cả 4 nhóm), source, ...các trường của nhóm, effectiveFrom/reasonCode/evidenceReference (của lần sửa gần nhất CỦA NHÓM ĐÓ) }
// PUT body: các trường của nhóm + { reasonCode (1–100); expectedLatestVersion?: number (0 khi DEFAULT_CONFIG); evidenceReference?: string (≤500) }
// Lỗi: 409 BusinessPolicy.PredecessorMismatch | BusinessPolicy.ConcurrentUpdate · 422 SurveyPricingConfig.ConstraintViolation | SurveyPricingConfig.Invalid · 400 lỗi DataAnnotations

// ── Quote của yêu cầu ─────────────────────────────────────────────────────
// Có trong: response submit (indicativeQuote), GET chi tiết yêu cầu admin (indicativeQuote), response pricing-override
type SurveyRequestQuote = {
  pricePerPole: number; currency: 'VND'; depositAmount: number; estimatedPoleCount: number | null
  indicativeTotalAmount: number | null; evaluatedAt: string
  pricingConfigId: string | null; pricingConfigVersion: number | null
  distanceKm: number | null; distanceSource: DistanceSource | null
  minimumTripFee: number | null; travelFee: number | null; depositServicePart: number | null; estimatedServiceFee: number | null
  overrideReason: string | null; overriddenBy: string | null; overriddenAt: string | null
  requestVersion: number | null            // chỉ có trong response pricing-override
  // + các trường bundle cũ (businessPolicyVersionId, depositPolicyId, …): FE không dùng
}
// PUT /api/v3/system-admin/survey-requests/{id}/pricing-override
type PricingOverrideBody = { overrideDistanceKm: number /*0..5000*/; overrideLongDistanceSurcharge?: number | null; expectedVersion: number /*request.version*/; reason: string /*1..500*/; evidenceReference?: string }
// Lỗi: 409 SurveyRequest.PricingOverrideNotAllowed | VersionConflict · 422 SurveyRequest.OutOfServiceRange

// ── Đơn / hóa đơn / tra cứu (các trường mới, đều optional) ─────────────────
// Chi tiết đơn (owner, admin): pricingConfigId, pricingConfigVersion, distanceKm, distanceSource, minimumTripFee, travelFee, depositServicePart
// Hóa đơn (owner, manager): minimumTripFee, travelFee, distanceKm, distanceSource
// Tra cứu public (track):   distanceKm, distanceSource, minimumTripFee, travelFee, depositServicePart, estimatedServiceFee, pricingConfigId, pricingConfigVersion
// Catalogue: pricingConfig (summary), services[].minimumTripFee, services[].depositFloorPart, policySummary.{healthClaimWindowDays, mapClaimWindowDays, rawImageRetentionDays, reflightScheduleWindowDays}

// ── Khiếu nại ─────────────────────────────────────────────────────────────
// Case view: refundCalculation?: { isCombo, isManagerVerified, mapPart, healthPart, travelFee, suggestedTravelRefund, entireOrderInvalidated, availableRefundCap, suggestedTotalRefund }
//   mỗi part: { servicePart: 'MAP'|'PLANT_HEALTH', totalPoles, reportedErrorPoles, confirmedErrorPoles, errorRatioPercent, tier, serviceFee, suggestedRefund, recommendReflight, invalidatesPart }
//   tier: 'NONE' | 'LEVEL_1_PARTIAL' | 'LEVEL_2_REFLIGHT_OR_PARTIAL' | 'LEVEL_3_FULL_PART'
// Decide body thêm: approvedAmount?: number | null
```

**Ca số liệu tham chiếu** (giá mặc định, gói COMBO, 300 trụ, khoảng cách 200 km):

| Khoản | Cách tính | Kết quả |
|---|---|---|
| `travelFee` | (200 − 20) × 10.000 + 400.000 | 2.200.000 |
| `depositServicePart` | 30% × 4.520.000 | 1.356.000 |
| `depositAmount` | 2.200.000 + 1.356.000 | 3.556.000 |
| `serviceFee` | max(4.520.000; 300 × 17.000) | 5.100.000 |
| `total` | 5.100.000 + 2.200.000 | 7.300.000 |
| `remaining` | 7.300.000 − 3.556.000 | 3.744.000 |

---

## 3. Plan triển khai

**Nguyên tắc:**
- Làm lần lượt từng task.
- Mỗi task phải tự test xong (`npm run build` / typecheck, `npm test`, chạy thật với BE local) rồi mới giao người dùng test.
- Chỉ code khi đã được đồng ý.
- Thứ tự phụ thuộc: **T1 → (T2, T3, T4) → T5 → T6 → T7 → (T8, T9) → (T10, T11) → T12**.

### T1 — Lớp API, type & helper ✅ (13/12)
- **Tạo mới:**
  - `src/features/surveys/pricingApi.ts`: các type ở mục 2, cùng `estimatePricing`, `adminEstimatePricing`, `getPricingConfig`, `getPricingHistory(limit)`, `getPricingSection(section)`, `savePricingSection(section, body)`, `overrideRequestPricing(requestId, body)`.
  - `src/features/surveys/pricingWorkflow.ts` (hàm thuần): `rateToPercent` / `percentToRate`; `validateTravel` (`free ≤ threshold ≤ max`); `rawRetentionDays`; `diffPricingVersions(prev, next)`; `distanceSourceLabel`; `pricingError(err)`. `pricingError` đổi 409 / 429 / `OutOfServiceRange` / `ConstraintViolation` thành câu tiếng Việt, các lỗi còn lại dùng `workflowError`.
- Query key: `['v3-pricing-config', ...]`. Lưu bất kỳ nhóm nào thì invalidate cả prefix, vì `versionNumber` dùng chung cho 4 nhóm.
- **Test:** `tests/pricing-workflow.test.mjs` cho các chuyển đổi, validate, diff và map lỗi. Test fetch theo mẫu `admin-v3-cancellation.test.mjs`: kiểm route, method, body.
- **Kết quả (13/12):** `tsc --noEmit` sạch · `npm test` 380/380 pass (6 test mới) · `vite build` OK.
  - Bổ sung so với plan: `pricingSectionFieldNames` (chỉ gửi đúng các trường của nhóm); `validateServicePricing`, `validateOperationalWindows`, `validateOperatingCosts`, `validateSaveAudit`; `estimateRequestKey` (làm tròn 4 chữ số giống khóa cache của BE); `pricingHistoryWithChanges`; `travelRateNote`; `isPricingConflict`, `isOutOfServiceRange`.
  - Chưa gọi thử với BE thật: lúc kiểm tra BE local không chạy, và cần áp migration (P-2) trước. Sẽ kiểm tra live ở T2/T6.

### T2 — Admin: trang "Bảng giá & phí di chuyển", tab Cấu hình 🟨 (code xong 13/12, chờ test live)
- Route `/system/pricing-config` (`App.tsx`) và mục nav trong nhóm "Kinh doanh" (`layouts/systemAdminNav.tsx`). Trang có 3 tab: `Cấu hình` · `Mô phỏng` · `Lịch sử`.
- **Tạo mới:** `src/features/surveys/PricingConfigPage.tsx`, `PricingSectionCard.tsx`.
- **4 card**, mỗi card hiển thị giá trị hiện hành, lần sửa gần nhất của nhóm (ngày, lý do, chứng từ) và nút "Chỉnh sửa":

  | Card | Trường | Ghi chú nhập liệu |
  |---|---|---|
  | Giá dịch vụ & cọc | `pricePerPole`, `minTripFeeMap`, `minTripFeeCombo`, `depositRateOnFloor` | Tỷ lệ nhập theo % |
  | Trạm & phí di chuyển | Tọa độ trạm, `freeRadiusKm`, `travelRatePerKm`, `longDistanceThresholdKm`, `longDistanceSurcharge`, `maxServiceRadiusKm` | Chọn tọa độ bằng `FarmLocationPicker`. Chỉ có 1 trạm. |
  | Thời hạn vận hành | `cancellationCutoffHours`, `healthClaimWindowDays`, `mapClaimWindowDays`, `reflightScheduleWindowDays` | `rawImageRetentionDays` chỉ đọc, tính live |
  | Chi phí nội bộ | `managerCommissionRate`, `localCarFuelAllowance`, `monthlyFixedCost`, `reflightReservePerFlight` | Hoa hồng nhập theo %. Ghi chú: các mục này **không hiển thị cho khách**. |

- Nút "Lưu" mở modal hỏi `reasonCode` (bắt buộc) và `evidenceReference`, gửi kèm `expectedLatestVersion = versionNumber`.
- Gặp 409: báo "Cấu hình vừa được thay đổi", tải lại, nhưng **giữ giá trị đang nhập**.
- Banner khi `source = DEFAULT_CONFIG`: "Đang dùng giá mặc định của hệ thống, chưa có phiên bản nào được lưu".
- Câu chữ cho phí di chuyển: "10.000 đ/km (tính theo km một chiều, đã gồm chiều đi và về)".
- **Tự test:**
  - Lưu lần lượt 4 nhóm: version tăng 1 → 4, giá trị các nhóm khác giữ nguyên.
  - Mở 2 tab, lưu ở tab A rồi lưu ở tab B: tab B nhận 409.
  - Nhập `free > threshold`: bị chặn ngay ở client.

- **Kết quả (13/12):** `PricingConfigPage.tsx`, `PricingSectionCard.tsx`, `pricing-config.css`; helper `sectionToForm`, `formToSection`, `sectionChanges`, `expectedVersionOf`, `pricingFieldErrors`. Typecheck sạch · `npm test` pass · build OK. **Chưa test live** (BE local chưa chạy).
  - Chỉ sửa 1 card mỗi lúc; modal xác nhận có bảng trước → sau; version chốt lúc mở modal; 409 giữ giá trị đang nhập và báo nhóm nào vừa đổi.
  - Hạn chế: `BrowserRouter` không chặn chuyển trang trong app khi đang sửa (chỉ cảnh báo khi đóng/tải lại tab và khi bấm Hủy).

### T3 — Tab Mô phỏng báo giá 🟨 (code xong 13/12, chờ test live)
- **Form:** gói, tọa độ (picker), số trụ, `overrideDistanceKm`, `overrideLongDistanceSurcharge`. Gọi `adminEstimatePricing`.
- **Kết quả** chia 2 cột:
  - **Khách thấy:** khoảng cách + nguồn, phí sàn, phí di chuyển, tiền cọc (gồm phần sàn và `T(d)`), phí dịch vụ, tổng, còn lại, ghi chú VAT.
  - **Nội bộ:** tiền công Manager, tiền hoàn ứng.
- **Tự test:** nhập ca ở mục 2 với override 200 km, mọi số phải khớp. Nhập 401 km thì hiện `outOfRangeMessage`.

- **Kết quả (13/12):** `PricingSimulationTab.tsx`; helper `simulationRequest`, `explainEstimate` (diễn giải số BE trả, chỉ hiện công thức khi khớp số BE). Test ca §2 (COMBO 300 trụ / 200 km). Tính bằng nút bấm (không gọi tự động để tiết kiệm quota Geoapify); kết quả mờ đi khi thông số hoặc version bảng giá đổi. **Chưa test live.**

### T4 — Tab Lịch sử 🟨 (code xong 13/12, chờ test live)
- Bảng version: số version, nhóm đã sửa (`changedSection`, có nhãn tiếng Việt), người sửa (`createdByName`), hiệu lực từ/đến, lý do, chứng từ.
- Mở rộng một dòng: hiện danh sách trường thay đổi so với version liền trước (`diffPricingVersions`).
- **Tự test:** sau T2 có 4 version. Mỗi dòng phải hiện đúng nhóm và đúng trường thay đổi.

- **Kết quả (13/12):** `PricingHistoryTab.tsx`. Lọc theo nhóm (ghép cặp với version liền trước trước khi lọc); mở rộng dòng: bảng trước → sau, v1 hiện toàn bộ giá trị khởi tạo, thiếu version liền trước thì báo "Xem thêm"; tải thêm 20 → 50 → 100. Query key nằm dưới `v3-pricing-config` nên lưu ở tab Cấu hình thì lịch sử tự tải lại. **Chưa test live.**

### T5 — Dọn trang "Dịch vụ & đơn giá" (`ServicesPage`) 🟨 (code xong 13/12, chờ test)
- Bundle vẫn bắt buộc phải có (P-5), nên **không xóa hẳn** các phần cũ.
- Trên các card/action Đơn giá, Cọc, Khiếu nại, Hủy: gắn nhãn "Chỉ dùng để khởi tạo bundle — số tiền thực tế lấy từ **Bảng giá & phí di chuyển**", kèm link sang `/system/pricing-config`.
- Ẩn cột đơn giá / cọc khỏi bảng tổng quan để Admin không hiểu nhầm đó là giá đang áp dụng.
- Nếu BE xác nhận được thì sau này gom bước khởi tạo bundle thành một nút "Khởi tạo mặc định". Việc này chưa làm trong plan.
- **Tự test:** `tests/commercial-policies.test.mjs` vẫn pass. Trang hiện nhãn và link mới.

- **Kết quả (13/12):** `ServicesPage.tsx`, `commercialPolicyActions.ts` (hằng `bundleOnlyNote`), cập nhật `tests/survey-ui.test.mjs` (bỏ kiểm số tiền/hạn cũ, kiểm nhãn + link mới). `npm test` pass · build OK.
  - Banner + nút sang `/system/pricing-config`; ẩn cột "Đơn giá hiện hành"; bảng chính sách dùng chung chỉ còn version (không hiện số cọc/hạn); nút "Đặt đơn giá" → "Đơn giá khởi tạo"; modal cọc/khiếu nại/hủy/bundle ghi rõ chỉ để khởi tạo bundle; bỏ câu "hủy luôn giữ toàn bộ cọc".
  - Bổ sung (người dùng đồng ý): lối tắt trên `SystemDashboardPage` đổi thành "Bảng giá & phí di chuyển" → `/system/pricing-config`, hiện đơn giá, phí sàn MAP/COMBO và version từ `pricing-config/service-pricing` (cùng query key với trang bảng giá). Cập nhật `tests/dashboard-ui.test.mjs`.

### T6 — Trang đăng ký khảo sát (`SurveyIntakePage`, cả public và owner) 🟨 (code xong 13/12, chờ test live)
- `api.ts → getSurveyIntakeCatalogue`: giữ lại `code`, `minimumTripFee`, `depositFloorPart` cho từng dịch vụ, cùng `pricingConfig`. **Bỏ `sharedDeposit`** khỏi `SurveyIntakeCatalogue` và bỏ dòng "Cọc khảo sát X".
- **Tạo mới** `PricingEstimateBox.tsx`:
  - Theo dõi gói, tọa độ và số trụ trong form. Tọa độ lấy từ ô kinh/vĩ độ, hoặc từ farm đã chọn (`getFarms`).
  - Debounce 600 ms, chỉ gọi API khi đã đủ gói và tọa độ hợp lệ.
  - Hiển thị: khoảng cách (kèm "ước tính" nếu nguồn là `FALLBACK_HAVERSINE`), thời gian lái xe (nếu có), phí sàn, phí di chuyển, **tiền cọc phải trả**, tổng tạm tính, số tiền còn lại, ghi chú VAT/SePay.
  - Nếu `!isServiceable`: hiện Alert cảnh báo `outOfRangeMessage` và **khóa nút gửi**, vì BE sẽ trả 422 `SurveyRequest.OutOfServiceRange`.
  - Nếu gặp 429: báo "Thao tác quá nhanh, vui lòng thử lại sau ít phút" và giữ kết quả cũ.
- Khi submit: map lỗi `SurveyRequest.OutOfServiceRange` thành thông báo rõ ràng ngay trên form.
- **Biên nhận sau khi gửi:**
  - Mở rộng type `SurveyIntakeReceipt.indicativeQuote` thành `SurveyRequestQuote`.
  - Hiển thị cọc đã chốt gồm phần phí sàn và `T(d)`, khoảng cách, tổng tạm tính.
  - Câu chữ: "Tiền cọc đã được chốt theo bảng giá v{pricingConfigVersion}".
- **Tự test:**
  - Tọa độ TP.HCM (≤ 20 km): `travelFee = 0`.
  - Tọa độ cách khoảng 200 km: đúng ca ở mục 2.
  - Tọa độ Hà Nội (> 400 km): bị khóa gửi.
  - Đổi gói hoặc số trụ: số liệu cập nhật lại.
  - Chạy cả hai chế độ, public và owner (farm có sẵn).
  - Số cọc trên biên nhận khớp với số cọc trong khung dự toán.

- **Kết quả (13/12):** BE kiểm lại: `ThanhND` vẫn ở `d79b245e`, chưa merge `main`.
  - `types.ts` / `api.ts`: bỏ `sharedDeposit`; giữ `code`, `minimumTripFee`, `depositFloorPart`, `pricingConfig`; `SurveyIntakeReceipt.indicativeQuote` = `SurveyRequestQuote`.
  - Mới: `PricingEstimateBox.tsx` (debounce 600 ms, cache 5 phút theo khóa làm tròn 4 chữ số, giữ kết quả cũ khi 429), `PricingQuoteLines.tsx` (dòng báo giá dùng chung, dùng lại ở T7/T8), `SurveyReceiptQuote.tsx`.
  - Nông trại hiện có: lấy `centerPoint` của farm (BE cũng dùng tọa độ farm); farm chưa có tọa độ thì báo không xem trước được.
  - Chỉ khóa gửi khi kết quả dự toán ứng đúng thông số đang nhập (`estimateBlocksSubmit`); lỗi submit `OutOfServiceRange` hiện Alert riêng.
  - Test: `tests/surveys.test.mjs`, `tests/survey-ui.test.mjs` (biên nhận ca §2), `tests/pricing-workflow.test.mjs`. `npm test` pass · build OK. **Chưa test live.**

### T7 — Admin: chi tiết yêu cầu khảo sát (`RequestsPage.tsx → RequestDetailPage`) 🟨 (code xong 13/12, chờ test live)
- Type `RequestDetail` thêm `indicativeQuote?: SurveyRequestQuote`.
- **Khối "Báo giá đã chốt":**
  - Bảng giá v{n}, khoảng cách và nguồn (badge `GEOAPIFY` / `Ước tính` / `Đã chỉnh tay`).
  - Phí sàn, phí di chuyển, cọc gồm phần sàn và `T(d)`, phí dịch vụ ước tính, tổng tạm tính.
  - Nếu đã chỉnh tay: người chỉnh, thời điểm, lý do.
  - Nếu nguồn là `FALLBACK_HAVERSINE`: Alert "Khoảng cách là ước tính, nên kiểm tra trước khi duyệt".
- **Nút "Điều chỉnh khoảng cách"** (chỉ hiện khi trạng thái là `SUBMITTED` / `UNDER_REVIEW`):
  - Mở modal gồm: km thực tế, phụ phí xa (để trống = mặc định), lý do (bắt buộc), chứng từ.
  - Trong modal có **xem trước** số tiền mới bằng `adminEstimatePricing` với `overrideDistanceKm`. Lưu ý: số xem trước dùng bảng giá hiện hành, nên chỉ để tham khảo. Số sau khi lưu là số BE tính theo bảng giá đã chốt.
  - Gửi `expectedVersion = request.version`. Thành công thì refetch chi tiết, dùng `requestVersion` mới cho thao tác kế tiếp. Gặp 409 thì báo và tải lại.
- **Tự test:**
  - Chỉnh 200 → 150 km: phụ phí xa biến mất, cọc giảm đúng.
  - Hai tab cùng chỉnh: tab sau nhận 409.
  - Chỉnh rồi duyệt: đơn tạo ra giữ đúng số cọc đã chỉnh.
  - Yêu cầu đã duyệt: không còn thấy nút.

- **Kết quả (13/12):** `RequestPricingPanel.tsx` (khối báo giá + modal), `RequestDetail.indicativeQuote`, helper `canOverrideRequestPricing`, `pricingOverrideBody`.
  - `expectedVersion` chốt lúc mở modal; gặp 409 thì tải lại, cập nhật version và báo; yêu cầu đã được quyết định thì đóng modal.
  - Xem trước gọi `adminEstimatePricing` với tọa độ khách gửi + `overrideDistanceKm` (debounce 600 ms), bảng "Đang chốt → Sau điều chỉnh (tham khảo)" kèm cảnh báo bảng giá hiện hành.
  - BE trả `overriddenBy` là id (không có tên) nên UI chỉ hiện thời điểm + lý do.
  - Test: `tests/survey-ui.test.mjs` (đã duyệt: không có nút; đang xét: có nút + cảnh báo ước tính; đã chỉnh tay), `tests/pricing-workflow.test.mjs`. `npm test` pass · build OK. **Chưa test live.**

### T8 — Chi tiết đơn & tra cứu (owner, admin, public track) 🟨 (code xong 13/12, chờ test live)
- **Type:** `systemOrderTypes.ts`, `ownerOrderTypes.ts` và type tra cứu thêm các trường của mục 2.
- **Tạo mới** `OrderPricingBreakdown.tsx` (dùng chung): khoảng cách + nguồn, phí sàn, phí di chuyển, cọc gồm phần sàn và `T(d)`, bảng giá v{n}.
- Gắn component này vào `SystemOrderDetailPage`, chi tiết đơn của owner, `OrderPaymentSummary` / `SurveyPaymentPanel` (khoản cọc), và trang tra cứu public.
- **Tự test:** đơn tạo ở T6/T7 hiện đúng số. Số cọc ở SePay checkout bằng `depositAmount`.

- **Kết quả (13/12):** type `OrderPricingFields` (gắn vào `SystemOrder` và `OwnerSurveyOrder`), helper `hasOrderPricing`, `OrderPricingBreakdown.tsx` (dùng `PricingQuoteLines`, thêm dòng "Phí sàn của gói").
  - Gắn vào: `SystemOrderDetailPage` (mục "Đơn giá & thanh toán"), `SurveyPaymentPanel` của owner ("Tiền cọc gồm" khi chờ cọc) và modal trả cọc (ghi phần sàn + phí di chuyển). Đơn không có snapshot V3 thì không hiện.
  - **Không làm phần tra cứu public:** FE hiện chưa có trang tra cứu theo `trackingToken`. BE có `TrackSurveyRequestV3Response` với đủ trường mới, cần quyết định có làm trang mới không.
  - Còn sót (ngoài T8): modal hủy đơn của owner (`OwnerPaymentsPage`) vẫn ghi "Tiền cọc đã thanh toán sẽ không được hoàn lại", sai so với quy tắc mới (hủy trước hạn hoàn `T(d)`). Nên xử lý cùng T11.
  - Test: `tests/system-order-detail.test.mjs`, `tests/survey-payments-ui.test.mjs`. `npm test` pass · build OK. **Chưa test live.**

### T9 — Hóa đơn (`SurveyInvoiceLines.tsx`, `ManagerInvoicePanel.tsx`) 🟨 (code xong 13/12, chờ test live)
- Type `OwnerSurveyInvoice` (và type hóa đơn manager) thêm `minimumTripFee`, `travelFee`, `distanceKm`, `distanceSource`.
- `SurveyInvoiceChargeLines` thêm các dòng:
  - "Phí dịch vụ = max(phí sàn, số trụ × đơn giá)". Khi phí sàn được áp dụng thì ghi rõ "Áp dụng phí sàn".
  - "Phí di chuyển ({km} km)".
  - Tổng tiền **gồm** `T(d)`.
- **Tự test:**
  - Hóa đơn 300 trụ COMBO / 200 km: total 7.300.000, đã trừ cọc 3.556.000, còn lại 3.744.000.
  - Hóa đơn 100 trụ: áp dụng phí sàn.
  - Hóa đơn 0 trụ: phí dịch vụ = 0, chỉ còn `T(d)`.

- **Kết quả (13/12):** đã đối chiếu BE `d79b245e`. Cả 3 API hóa đơn (owner, manager, admin) đều trả `minimumTripFee`, `travelFee`, `distanceKm`, `distanceSource`. Tổng tính theo `SurveyInvoiceRevision.CalculateTotal`: 0 trụ thì phí dịch vụ = 0, còn lại `max(phí sàn, tiền theo trụ)`, cộng `T(d)`.
  - Helper `invoiceBreakdown` chỉ diễn giải khi FE tính lại khớp đúng `totalAmount` của BE, nếu lệch thì chỉ hiện số BE.
  - `SurveyInvoiceChargeLines` (dùng ở owner, admin, manager) thêm dòng "Tiền theo số trụ", "Phí dịch vụ = max(...)" kèm tag "Áp dụng phí sàn", "Phí di chuyển (x km)" kèm nguồn. Nhãn tổng đổi thành "Tổng tiền (gồm phí di chuyển)" khi có `T(d)`.
  - Hóa đơn không có phí sàn/di chuyển giữ nguyên như cũ.
  - Test: `tests/pricing-workflow.test.mjs` (ca §2, áp phí sàn, 0 trụ, lệch tổng), `tests/survey-payments-ui.test.mjs`. `npm test` 387/387 · build OK. **Chưa test live.**
### T10 — Khiếu nại chất lượng (`qualityRefundApi.ts`, `AdminQualityRefundPage`, `OwnerQualityRefundPanel`) 🟨 (code xong 13/12, chờ test live)
- Type case view thêm `refundCalculation`.
- **Admin** thấy bảng gợi ý: mỗi phần (MAP / sức khỏe) hiện tỷ lệ trụ sai, mức (tier, có nhãn tiếng Việt), phí dịch vụ phần đó, số tiền gợi ý hoàn, có đề xuất bay lại không. Thêm hoàn `T(d)` (nếu cả đơn vô hiệu), trần hoàn và tổng gợi ý.
- `decideRefund` thêm ô `approvedAmount`, mặc định bằng `suggestedTotalRefund`, cho sửa, giới hạn ≤ `availableRefundCap`.
- **Owner** chỉ thấy mức và số tiền được duyệt, không thấy số liệu nội bộ.
- **Tự test:** 3 case với tỷ lệ 10% / 30% / 60% ra đúng mức. Mức 3 trên đơn COMBO chỉ lỗi phần MAP thì không hoàn `T(d)`.

- **Kết quả (13/12):** đã đối chiếu BE `d79b245e` (`QualityRefundSplitCalculator`, `QualityRefundWorkflow.DecideAsync`).
  - Type `RefundCalculation`/`RefundServicePart` trong `qualityRefundApi.ts`; `decideRefund` gửi thêm `approvedAmount`.
  - `qualityRefundWorkflow.ts`: nhãn mức/phần, `defaultApprovedAmount`, `parseApprovedAmount` (VND nguyên, 1 ≤ x ≤ trần, giống lỗi `QualityRefund.InvalidApprovedAmount` của BE; để trống thì BE tự quyết).
  - `RefundSuggestion.tsx`: admin thấy bảng gợi ý khi hồ sơ đang chờ quyết định; owner chỉ thấy mức từng phần (`RefundTierSummary`).
  - Modal duyệt của admin có ô "Số tiền duyệt hoàn", mặc định bằng gợi ý, mô tả ghi gợi ý và trần.
  - Lưu ý: BE trả `refundCalculation` cho owner luôn (trần = tổng hóa đơn). FE không hiện số, nhưng dữ liệu vẫn lộ qua API. Nên báo BE nếu muốn ẩn hẳn.
  - Test: `tests/quality-refund-pricing.test.mjs` (10% / 30% / 60%, trần chặn tổng, COMBO chỉ MAP mức 3 không hoàn `T(d)`, owner không thấy số). `npm test` 390/390 · build OK. **Chưa test live.**
### T11 — Hủy đơn (`systemOrderActions.ts`, màn hủy của admin) 🟨 (code xong 13/12, chờ test live)
- Thực tế hủy trước hạn giờ đã **có hoàn tiền**: hoàn `T(d)`, giữ 30% phí sàn.
- Trong modal quyết định hủy, hiện **xem trước** số tiền giữ lại và số tiền hoàn theo loại quyết định. Tính ở FE bằng `depositServicePart` và `travelFee` trên đơn, dùng cùng quy tắc mục 1.
- Sau khi gửi, hiển thị số thực tế BE trả về.
- **Tự test:**
  - Hủy trước hạn trên đơn 200 km: hoàn 2.200.000, giữ 1.356.000.
  - Lỗi phía AgriDrone: hoàn 3.556.000.
  - Hủy sau hạn: hoàn 0.
  - `tests/admin-v3-cancellation.test.mjs` vẫn pass.

- **Kết quả (13/12):** đã đối chiếu BE `d79b245e` (`CancellationSettlementCalculator`, `SurveyCaptureExecutionCoordinator.CancelOrderAsync`).
  - Helper `cancellationPreview` / `cancellationPreviewText` / `cancellationResultText` trong `pricingWorkflow.ts`. Số đã thu lấy từ `paidAmount`; thu vượt cọc thì báo không hủy được (`CANCELLATION_RECEIPTS_EXCEED_DEPOSIT`).
  - **Owner** (`OwnerPaymentsPage`): modal hủy hiện "giữ lại X (30% phí sàn), hoàn Y (phí di chuyển)", đã bỏ câu sai "không được hoàn lại". Sau khi hủy hiện số giữ/hoàn thực tế BE trả.
  - **Admin** (`systemOrderActions.ts`): vẫn chỉ có loại `CUSTOMER_VIOLATION` (giữ toàn bộ cọc đã thu). Modal hiện số cụ thể, sau khi hủy hiện số thực tế BE trả.
  - **Chốt 13/12:** admin có thêm lựa chọn **"Lỗi phía AgriDrone · hoàn toàn bộ"** (`SERVICE_FAILURE`, reasonCode `AGRIDRONE_SERVICE_FAILURE`, lý do bắt buộc). Dùng khi sự cố phía AgriDrone không thể hoàn thành dịch vụ; BE tạo lệnh hoàn 100%. Thời tiết xấu hoặc sự cố tạm thời thì dời lịch, không hủy. `CUSTOMER_BEFORE_CAPTURE` giữ nguyên qua route của owner.
  - Modal hủy admin gộp thành một ô "Loại hủy" (3 lý do khách vi phạm + lỗi AgriDrone), mô tả hiện xem trước cho cả 2 loại.
  - Test: `tests/pricing-workflow.test.mjs` (200 km: trước hạn hoàn 2.200.000 / giữ 1.356.000; lỗi AgriDrone hoàn 3.556.000; vi phạm hoàn 0; chưa thu cọc; đơn cũ; thu vượt), `tests/admin-v3-cancellation.test.mjs`. `npm test` 391/391 · build OK. **Chưa test live.**
### T11b — Hoàn tiền sau hủy & báo cáo doanh thu 🟨 (code xong 13/12, chờ test live)
Phát hiện khi rà soát sau T11: hủy đơn giờ sinh lệnh hoàn (`CancellationReturn` / `ServiceFailure`) nhưng FE chưa có chỗ xử lý.
- **Admin** (`CancellationRefundsPanel.tsx`, gắn vào `SystemOrderDetailPage` khi đơn `CANCELLED`): bảng lệnh hoàn (số tiền, trạng thái, hoàn tất lúc). Lệnh `PENDING`/`RESERVED`/`EXECUTING` có nút "Ghi nhận chuyển khoản": nhập mã giao dịch (≤150) + xác nhận, gửi đúng `amount` của lệnh, `operationId` cố định trong một lần mở modal (gửi lại an toàn). BE gửi email cho khách.
  - API: `GET .../cancellation-refunds`, `POST .../cancellation-refunds/{id}/record-transfer` (`systemOrderApi.ts`).
  - Sau khi Admin hủy có hoàn, thông báo nhắc ghi nhận ở mục này.
- **Báo cáo doanh thu:** `refundRows` / `totalRefunds` (`revenueWorkflow.ts`) hiện mọi nhóm hoàn BE trừ vào doanh thu thuần (khiếu nại, khách hủy trước hạn, lỗi AgriDrone, thanh toán thừa, chưa phân loại). Phần "Diễn giải", "Hoàn tiền & giữ cọc", cột "Hoàn giảm trừ" và chi tiết dòng đã cộng khớp `completedRefunds`.
- **Còn thiếu do BE:**
  - Lệnh hoàn không có tài khoản nhận của khách; UI nhắc Admin liên hệ chủ vườn.
  - Owner không có API xem lệnh hoàn sau hủy; owner chỉ thấy số giữ/hoàn trong thông báo lúc hủy và email khi đã hoàn.
- Test: `tests/cancellation-refunds-ui.test.mjs`, `tests/revenue-report.test.mjs`. `npm test` 393/393 · build OK. **Chưa test live.**

### T12 — Hồi quy & bàn giao ⬜
- Chạy `npm test`, `npm run build`, lint.
- Chạy E2E thủ công cả luồng: Admin cấu hình → chủ vườn xem dự toán và gửi yêu cầu → Admin chỉnh km → duyệt → đặt cọc SePay → bay → hóa đơn → thanh toán phần còn lại → khiếu nại hoặc hủy.
- Cập nhật trạng thái các task trong file này. Ghi lại khác biệt nếu BE đổi thêm sau khi merge `main`.

---

## 4. Danh sách thay thế / gỡ bỏ

| Hiện tại | Thay bằng | Task |
|---|---|---|
| `SurveyIntakeCatalogue.sharedDeposit` và dòng "Cọc khảo sát X" trên trang đăng ký | `PricingEstimateBox` (cọc gồm `T(d)`) | T6 |
| `indicativeQuote: { depositAmount, indicativeTotalAmount }` | `SurveyRequestQuote` đầy đủ | T6, T7 |
| Đơn giá / cọc hiển thị trên `ServicesPage` như giá đang áp dụng | Nhãn "chỉ khởi tạo bundle" + link sang bảng giá | T5 |
| Hóa đơn chỉ có "số trụ × đơn giá" | Thêm phí sàn và phí di chuyển | T9 |
| Hủy đơn mặc định "giữ toàn bộ cọc" | Xem trước số giữ lại / số hoàn theo quy tắc mới | T11 |

---

## 5. Rủi ro & việc còn chờ

1. **P-1, P-3:** nếu BE đổi thêm khi merge `main` thì phải đối chiếu lại mục 2 trước khi FE bắt đầu T6.
2. **P-5:** sau khi clear DB, quên khởi tạo bundle thì submit lỗi. Đưa vào checklist chạy local và checklist demo.
3. **Quota Geoapify:** BE cache 24 giờ theo tọa độ làm tròn 4 chữ số, FE debounce 600 ms. Không gọi API khi người dùng đang kéo marker trên bản đồ, chỉ gọi lúc thả.
4. **Số xem trước khi chỉnh tay (T7)** dùng bảng giá hiện hành, nên có thể lệch so với số sau khi lưu nếu bảng giá đã đổi. UI phải ghi rõ đây chỉ là số tham khảo.
