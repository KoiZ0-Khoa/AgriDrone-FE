# Dọn khung Alert xanh — nhật ký thay đổi (2026-12-04)

Mục đích: giảm số khung `Alert` xanh lá giống hệt nhau trên các trang. File này ghi lại **đã đổi gì, ở đâu, vì sao**, để khi có lỗi hiển thị thì lần lại được nguyên nhân.

Trạng thái kiểm tra sau khi dọn: `npx tsc --noEmit` OK, `npm test` 365/365 pass. Đã soi trực quan bằng harness tạm (đã xóa).

---

## Nguyên nhân gốc

Cả hai `ConfigProvider` đều gán `colorInfo` và `colorSuccess` = màu xanh thương hiệu:

- `src/app/App.tsx` (toàn cục)
- `src/components/WorkspaceTheme.tsx` (khung app)

Hậu quả là mọi Alert info/success đều ra cùng một mảng xanh. Có tất cả khoảng 80 khung như vậy.

## Quy ước dùng (đã ghi ở đầu `src/components/StatusNote.tsx`)

| Loại nội dung | Dùng |
|---|---|
| Trạng thái quy trình (đang chờ / đang chạy / xong) | `<StatusNote tone=...>` |
| Giải thích tĩnh, gợi ý dưới form | `<p className="form-hint">` |
| Kết quả của thao tác vừa bấm | `StatusNote tone="success"` (hoặc `message.success`) |
| Cần hành động, rủi ro, lỗi, lỗi nhập liệu | giữ `Alert` warning/error |
| Lưu ý quan trọng về giới hạn dữ liệu | giữ `Alert` info (đã được làm nhạt ở lớp 1) |

Bảng tone của StatusNote:

| tone | Chấm màu | Ý nghĩa |
|---|---|---|
| `neutral` | xám #9aa59f | thông tin, chỉ xem |
| `waiting` | vàng đất #c58a1a | đang chờ người khác/điều kiện |
| `progress` | mint, nhấp nháy | hệ thống đang chạy |
| `success` | mint | đã xong |
| `attention` | đỏ #b42318 | kết quả cần chú ý (không phải lỗi hệ thống) |

---

## Lớp 1: theme Alert (ảnh hưởng **mọi** Alert còn lại)

- **File mới:** `src/components/alertTheme.ts` → `alertComponentTheme`. Các token:
  - `colorInfo` #6b7a72, `colorInfoBg` #f4f6f5, `colorInfoBorder` #e1e6e3
  - `colorSuccessBg` #eef6f1, `colorSuccessBorder` #d3e7db
  - `colorTextHeading` #182c22, `colorText` #4f5c55
  - `defaultPadding` '10px 14px', `withDescriptionPadding` '12px 16px', `withDescriptionIconSize` 18
- **Gắn vào:** `components: { Alert: alertComponentTheme }` ở **cả** `src/app/App.tsx` và `src/components/WorkspaceTheme.tsx`. Hai chỗ phải giống nhau, nếu không thì Alert trong app shell và ngoài app shell sẽ lệch màu.
- **CSS:** trong `src/styles/global.css` đã **xóa** các rule `box-shadow: inset` cũ trước đây vẽ viền xanh cho Alert. antd v6 tự vẽ viền bằng `colorInfoBorder`/`colorSuccessBorder`.
- **Kết quả:** info thành xám nhạt, success thành xanh rất nhạt. warning/error không đổi.

**Nếu Alert hiển thị lạ** (mất viền, sai màu, padding khác):

- Xem token ở `alertTheme.ts`.
- Kiểm tra component có nằm ngoài cả hai ConfigProvider không.
- Muốn quay về như cũ: bỏ dòng `Alert: alertComponentTheme` ở hai file trên.

## Lớp 2: component StatusNote

- **File mới:** `src/components/StatusNote.tsx`. Cấu trúc: `div.status-note.is-{tone}[role=status]` gồm:
  - `span.status-note-dot`
  - `div.status-note-copy` > `strong` (title) + `span` (description)
  - `div.status-note-extra` (nút/link bên phải)
- **CSS:** `src/styles/global.css`, các rule `.status-note*`, đặt ngay sau `.workflow-notice` (khoảng dòng 656–665). Có `@keyframes status-pulse` và tắt animation khi `prefers-reduced-motion`.
- **Lưu ý khi dùng:**
  - `description` được render trong `<span>`, nên **không** truyền `<p>`, `<ul>` hay block element vào. Link/nút phải đưa vào `extra`.
  - Rule `.status-note-copy span` làm **mọi span con** có màu muted và cỡ 14px. Ví dụ `span.base-map-picked-coordinate` ở EditableBaseMapViewer chịu ảnh hưởng này.
  - Margin `16px 0` (Alert `.workflow-notice` cũ là `20px 0`), nên khoảng cách có thể hẹp hơn một chút.

## Lớp 3: các trang luồng chính (đợt 1)

| File | Khung (tiêu đề) | Trước | Sau | Lý do |
|---|---|---|---|---|
| ManagerMissionDetailPage.tsx | "chưa ở bước thao tác được" | Alert info | StatusNote neutral | trạng thái |
| ManagerMissionDetailPage.tsx | Preflight xong | Alert success | StatusNote success (attention nếu không phù hợp) | kết quả |
| ManagerMissionDetailPage.tsx | "Chờ hoàn tất checklist trước khi bay" | info | waiting | chờ |
| ManagerMissionDetailPage.tsx | "Bộ dữ liệu đã duyệt…" | success | success | kết quả |
| ManagerMissionDetailPage.tsx | Telemetry đã nhập | success | success | kết quả |
| ManagerMissionDetailPage.tsx | "Chưa tải được dữ liệu lần bay" | info | neutral + `extra` Link | trạng thái |
| ManagerMissionDetailPage.tsx | "Đã chốt bộ dữ liệu · Chờ duyệt đầu vào" | info | waiting | chờ |
| ManagerMissionDetailPage.tsx | "Đã duyệt bộ dữ liệu đầu vào" | success | success | kết quả |
| ManagerMissionDetailPage.tsx | "Chờ nhiệm vụ sẵn sàng…" | info | waiting | chờ |
| ManagerMissionDetailPage.tsx | "Cần xác nhận ranh giới…" | info | waiting | chờ |
| ManagerMissionDetailPage.tsx | "Đang dùng ranh giới đã duyệt" | success | success | trạng thái xong |
| ManagerMissionDetailPage.tsx | "Nông trại này chưa có ranh giới nào" | info | neutral | trạng thái |
| ManagerMissionDetailPage.tsx | publishResult | success | success | kết quả |
| ManagerMissionDetailPage.tsx | "Đã set ranh giới nông trại" | success | success | kết quả |
| BoundaryTilingPanel.tsx | fixedToApproved | success | success | trạng thái |
| BoundaryTilingPanel.tsx | đang tải / đang chia ô | info | progress | đang chạy |
| YoloDetectionPanel.tsx | đang tải / đang nhận diện | info | progress | đang chạy |
| YoloDetectionPanel.tsx | kết quả nhận diện | success | success | kết quả |
| PlantHealthProcessingPanel.tsx | handoff | success | success; Button chuyển sang `extra`, bỏ `<p>` trong description | kết quả |
| PlantHealthProcessingPanel.tsx | lưu ý AI | Alert info | `p.form-hint.disease-ai-note` | giải thích tĩnh |
| V3CaptureFlightActions.tsx | chưa bật | info | neutral + `extra` Link | trạng thái |
| ManagerResultReviewPage.tsx | đã chốt (frozen) | success | success | trạng thái |
| ManagerResultReviewPage.tsx | chờ bộ ảnh thay thế/soi bệnh | info | waiting + `extra` Link | chờ |
| ManagerResultReviewPage.tsx | "Cần tải bộ ảnh soi bệnh riêng?" | info | neutral | giải thích |
| ManagerResultReviewPage.tsx | "Chưa có kết quả phân tích COMBO" | info | waiting | chờ |
| ManagerResultReviewPage.tsx | blocked | info | waiting | chờ |
| ManagerResultReviewPage.tsx | "Lần duyệt N" | Alert | IIFE: StatusNote success khi Approved và 0 blocker, còn lại Alert warning | đúng mức độ |
| ManagerResultReviewPage.tsx | limitationNotice | Alert info | **giữ Alert info** | lưu ý quan trọng |
| ManagerOrdersPage.tsx | stage của đơn | Alert info/warning | thêm hàm `stageTone`: AWAITING_* → waiting, CAPTURING/PROCESSING → progress, còn lại neutral. Alert chỉ giữ cho loại warning | trạng thái quy trình |
| ManagerOrdersPage.tsx | lịch bay đề xuất | Alert + form-hint trùng ý | gộp thành 1 StatusNote waiting "Đã đề xuất lịch bay, chờ Owner xác nhận" (biến `proposedPending`/`proposedLabel`), đặt trong mục "Tiến độ khảo sát" trước các nút | bỏ trùng lặp |
| ManagerOrdersPage.tsx | prepared / diseaseSchedule / reflight | success | success | kết quả |

**Test đã sửa trong lớp 3:** `tests/survey-ui.test.mjs` (khoảng dòng 193).

- Regex đổi sang `/Đã đề xuất lịch bay, chờ Owner xác nhận/`.
- Thêm `assert.doesNotMatch(..., /Đề xuất ngày bay\. Owner xác nhận lịch/)` để chặn việc hiện lại thông báo trùng.

## Lớp 4: dọn phần còn lại (đợt 2, ngày 2026-12-04)

Đã làm bằng script chuyển đổi. Khi chuyển, script gỡ `className="workflow-notice"`, `showIcon`, `type=...` và đổi `action=` thành `extra=`. Import `StatusNote` được thêm vào; import `Alert` của antd bị xóa nếu file không còn dùng.

### Alert → StatusNote

| File | Khung (tiêu đề) | Trước | Sau | Lý do |
|---|---|---|---|---|
| baseMaps/BaseMapViewer.tsx | "Bản đồ chưa có tọa độ để hiển thị" | info | neutral | trạng thái trống |
| baseMaps/EditableBaseMapViewer.tsx | "Bấm trên ảnh để đặt trụ mới" / "Đang dời …" | info | neutral | chế độ thao tác. Span tọa độ nằm trong description nên chịu style `.status-note-copy span` |
| baseMaps/MapReadError.tsx | "Kết quả khảo sát đang chờ thanh toán" | info | waiting. Link "Xem đơn và thanh toán →" chuyển từ description (`<br/><Link>`) sang `extra`, chỉ hiện khi `owner` | chờ thanh toán |
| missions/PrepareMissionModal.tsx | "Đã chuẩn bị nhiệm vụ bay." | success | success | kết quả |
| surveys/AdminQualityRefundPage.tsx | "Số tiền được duyệt: …" | info | waiting | chờ admin chuyển tiền |
| surveys/BaseMapReviewDialog.tsx | "Gợi ý ghép với cây …" | success | success | gợi ý khớp |
| surveys/BaseMapReviewDialog.tsx | "Không có cây cũ tương ứng" | info | neutral | thông tin |
| surveys/ComboInferencePolicyPage.tsx | "Đã lưu cấu hình phiên bản …" | success | success | kết quả |
| surveys/DraftCandidatePositionMap.tsx | "Đang tải ảnh trực giao…" / "Chưa có tọa độ…" | info | `image.isFetching ? progress : neutral` | đang chạy / trống |
| surveys/FarmBoundaryExceptions.tsx | "Kết quả: Trong/Gần/Ngoài ranh giới" | info | WithinBoundary → success, còn lại → attention | kết quả kiểm tra có mức độ |
| surveys/FarmManagerAssignmentModal.tsx | "Đã phân công nông trại" | success | success | kết quả |
| surveys/FarmManagerAssignmentModal.tsx | "Trang này chưa có Manager đủ điều kiện" | info | neutral | trạng thái trống |
| surveys/HealthReleasePanel.tsx | "Chưa thể phê duyệt" | info | waiting | chờ |
| surveys/HealthReleasePanel.tsx | "Đã phát hành kết quả" | success | success | kết quả |
| surveys/ManagerBaseMapsPage.tsx | "Chưa có bản đồ nháp chờ duyệt" | info | neutral | trống |
| surveys/ManagerBaseMapsPage.tsx | "Tất cả điểm đã có quyết định duyệt" | info | success | mốc đã xong |
| surveys/ManagerBaseMapsPage.tsx | "Đã duyệt nội bộ bản đồ phiên bản N" | success | success. Link "Tiếp tục trên đơn khảo sát →" chuyển từ `<p>` trong description sang `extra` | kết quả |
| surveys/ManagerBaseMapsPage.tsx | "Bản đồ hiện chỉ được xem" | info | neutral | trạng thái |
| surveys/ManagerFarmDetailPage.tsx | "Chưa thể sửa thông tin chung" | info | neutral | trạng thái |
| surveys/ManagerHealthReviewPage.tsx | "Đơn đang ở trạng thái: …" | info | neutral | trạng thái |
| surveys/ManagerHealthReviewPage.tsx | "Đã xử lý hết các mục chặn" | success | success | xong |
| surveys/ManagerHealthReviewPage.tsx | "Kết quả đã được phê duyệt" | info | success | xong |
| surveys/ManagerHealthReviewPage.tsx | "Chưa sẵn sàng phê duyệt" | info | waiting | chờ |
| surveys/OwnerBalanceCheckout.tsx | "Đã đủ tiền. Đang chờ hệ thống phát hành kết quả." | info | waiting | chờ |
| surveys/OwnerPaymentsPage.tsx | "Kiểm tra kết quả thanh toán" | info | neutral | hướng dẫn |
| surveys/OwnerPaymentsPage.tsx | `notice` (thông báo sau thao tác) | success | success | kết quả |
| surveys/OwnerSurveyResultPage.tsx | "Không so sánh nghi bệnh giữa hai đợt này" | info | neutral | thông tin |
| surveys/PlantHealthPage.tsx | "Cần có tình trạng đang sử dụng được hỗ trợ hướng dẫn" | info + action Link | waiting + `extra` Link | chờ cấu hình |
| surveys/RequestsPage.tsx | "Đã tạo đơn khảo sát" | success | success. Link "Xem đơn khảo sát →" chuyển từ `<p>` sang `extra` | kết quả |
| surveys/SurveyIntakePage.tsx | "Đã tiếp nhận yêu cầu khảo sát" | success | success | kết quả |
| surveys/SurveyPaymentPanel.tsx | "Xác nhận lịch bay trước khi trả cọc." | info | waiting | chờ |
| surveys/SurveyPaymentPanel.tsx | "Đơn đã đủ điều kiện tiền cọc…" | success | success | xong |
| surveys/SurveyPaymentPanel.tsx | "Chờ xác nhận từ máy chủ" | info | waiting | chờ |
| management/MyFarmsPage.tsx | "Thông tin phân công chưa sẵn sàng" | info | neutral | tính năng chưa có |
| management/TeamPage.tsx | "Quản lý thành viên chưa sẵn sàng" | info | neutral | tính năng chưa có |

### Alert → `p.form-hint` (giải thích tĩnh)

| File | Nội dung |
|---|---|
| surveys/BaseMapReviewDialog.tsx | "Các điểm này sẽ tạo cây mới khi phát hành bản đồ." |
| surveys/BaseMapReviewDialog.tsx | "Mỗi điểm được ghép với cây gợi ý của nó…" |
| surveys/HealthBoundaryExceptionsSection.tsx | "Đang hiện X/Y ngoại lệ đầu tiên." |
| surveys/HealthBoundaryExceptionsSection.tsx | `options.hint` (gợi ý trong modal) |
| surveys/LegacyHealthReviewActions.tsx | "Mở trang duyệt kết quả của đơn khảo sát để xử lý điểm này." |
| surveys/OwnerQualityRefundPanel.tsx | "Nông trại chưa có dữ liệu cây để báo sai." |
| surveys/RequestsPage.tsx | "Trang này chưa có Manager đủ điều kiện…" (nằm trong chuỗi ternary sau Alert error) |
| surveys/PlantHealthPage.tsx | "Các nhãn hỗ trợ nhận định sơ bộ. Kiểm tra thực tế tại vườn…" (gộp title và description thành 1 câu) |

### Alert info → Alert **error** (thực chất là lỗi nhập liệu)

| File | Biến | Lý do |
|---|---|---|
| surveys/CorrectFindingModal.tsx | `formError` | lỗi validate form, trước đây hiện xám như thông tin thường |
| surveys/HealthZonesSection.tsx | `correctError` | như trên |

### Cố ý giữ Alert (không đổi)

| File | Khung | Lý do |
|---|---|---|
| auth/AuthActionPages.tsx:27, 64 | "Kiểm tra email của bạn", "Đổi mật khẩu thành công" | đây là toàn bộ nội dung trang sau khi submit, cần nổi bật. Màu đã nhạt nhờ lớp 1 |
| surveys/ManagerResultReviewPage.tsx | limitationNotice "Giới hạn của kết quả" | lưu ý quan trọng về độ tin cậy dữ liệu |
| surveys/OwnerSurveyResultPage.tsx | `result.limitationNotice` | như trên, phía Owner |
| surveys/ManagerPlantHealthMapPage.tsx | "Màu trụ là kết quả AI, chưa qua kiểm duyệt" | cảnh báo đọc bản đồ, dễ hiểu sai nếu bỏ qua |
| mọi Alert `warning` / `error` | — | đúng quy ước |

---

## Tra lỗi nhanh

| Triệu chứng | Chỗ cần xem |
|---|---|
| Alert info/success có màu lạ, mất viền, padding khác | `src/components/alertTheme.ts`; đảm bảo cả `App.tsx` và `WorkspaceTheme.tsx` cùng gắn `Alert: alertComponentTheme` |
| Một dòng trạng thái có chấm màu, chữ đậm (không còn khung) | đó là `StatusNote`, tìm theo tiêu đề trong các bảng trên |
| Link/nút trước nằm dưới mô tả, nay nằm bên phải | đã chuyển vào `extra` (MapReadError, ManagerBaseMapsPage, RequestsPage, PlantHealthPage, ManagerResultReviewPage, ManagerMissionDetailPage, V3CaptureFlightActions, PlantHealthProcessingPanel) |
| Chữ trong mô tả bị xám/nhỏ ngoài ý muốn | rule `.status-note-copy span` trong `global.css` áp cho mọi span con |
| Khoảng cách trên/dưới hẹp hơn trước | `.status-note { margin: 16px 0 }` so với `.workflow-notice { margin: 20px 0 }` |
| Chấm xanh nhấp nháy mãi | tone `progress` (animation `status-pulse`). Kiểm tra điều kiện isFetching/isPending ở chỗ gọi |
| Thông báo lỗi form chuyển sang đỏ | đã cố ý đổi info → error (CorrectFindingModal, HealthZonesSection) |
| Test regex văn bản fail | chỉ `tests/survey-ui.test.mjs` bị sửa (xem lớp 3). Các test khác không phụ thuộc vào Alert |

Bản sao `src/` trước lớp 4 được giữ tạm ở thư mục scratchpad của phiên (sẽ mất khi dọn máy). Muốn lần lại thay đổi lâu dài thì dùng file này.

---

## Checklist trước khi bay (ManagerMissionDetailPage) — 2026-12-04

- **Ẩn ô "Ghi chú (không bắt buộc)"**: BE có lưu `PreflightNotes` nhưng không màn hình nào đọc lại (API danh sách mission không trả trường này). FE luôn gửi `notes: null`.
- **Bố cục mới** (class `.preflight-checklist*` trong `global.css`, thay `fieldset.workflow-checklist` + legend):
  - Dòng đầu: hướng dẫn + bộ đếm "N/M mục đạt · vX" (bỏ khung xám "Checklist trước khi bay · v1" lặp tiêu đề).
  - Mục checklist dạng hàng có viền, hàng đã tick nền xanh nhạt; nhãn "Bắt buộc" thay dấu `*` và dòng chú thích "* là điều kiện bắt buộc".
  - "Kết luận": Radio dạng nút "Phù hợp để bay" / "Không phù hợp, hoãn bay" thay checkbox. State `suitableForFlight` giờ là `boolean | null` (mặc định null = chưa chọn), nút "Hoàn tất checklist" bị khóa tới khi chọn. "Phù hợp để bay" chỉ chọn được khi tick đủ mọi mục (đúng luật BE); gỡ một mục thì kết luận "phù hợp" tự bỏ chọn (`flightDecision`).
- `.workflow-checklist` vẫn giữ vì RequestsPage còn dùng.

---

## Dựng lại trang chi tiết nông trại `/farms/:farmId` — 2026-12-04

- Trang chuyển sang file riêng `src/features/farms/FarmDetailPage.tsx`; `FarmsPage.tsx` chỉ re-export (`App.tsx` và test `farm-owner-navigation` vẫn import từ `FarmsPage`).
- Bản đồ xem nhanh ở `src/features/farms/FarmOverviewMap.tsx`, lazy-load (Leaflet không được nạp khi render SSR trong test).
- Nguồn dữ liệu (lỗi ở khối phụ thì hiện "—"/ẩn, không chặn trang):
  - `getFarm` (như cũ), `getMapVersions` → bản đồ PUBLISHED mới nhất → `getMapVersion` (ranh giới + trụ ACTIVE).
  - `getPublishedSurveyHistory` (số lần khảo sát, ngày gần nhất, danh sách kết quả).
  - `getOwnerOrders` (chỉ OWNER), lọc FE theo `farmId` trên 20 đơn mới nhất → đơn đang chạy.
  - `getZones` (số khu vực).
- Trạng thái ô bản đồ: có bản đồ nền → ranh giới + trụ; chưa có bản đồ nhưng có đơn đang chạy → ghim + vòng nét đứt "Bản đồ đang được xử lý"; có tâm → ghim "Chưa có bản đồ nền"; không có tâm → khung xám "Chưa có vị trí vườn".
- Bỏ thẻ "Ranh giới canh tác" cũ (đọc `farm.boundary`, thường null kể cả khi đã có ranh giới duyệt) và phụ đề "Dữ liệu chính thức từ backend".
- CSS: các class `.farm-overview-*` cuối `global.css`.

## Dựng lại trang Manager `/manager/farms/:farmId` — 2026-12-04

- Cùng bố cục với trang Owner, dùng lại `FarmOverviewMap` và CSS `.farm-overview-*`; thêm `.farm-overview-tools` (3 lối tắt: Bản đồ và trụ cây, Duyệt bản đồ nền, Bản đồ sức khỏe cây — thay 3 section gần như trống).
- Ranh giới vẽ từ `approvedBoundary.geometry` của operational-context; trụ cây + số trụ từ `getMapVersions`/`getMapVersion` theo `publishedBaseMap.id` (lỗi thì "—").
- Giữ nguyên: nút Tải lại / Chỉnh sửa nông trại (cùng điều kiện khóa), Cập nhật ranh giới (chuyển xuống chú thích bản đồ), bảng Nhiệm vụ bay, bảng Khu vực, `FarmBoundaryExceptions`, cảnh báo thiếu version / thiếu tâm.
- Tọa độ gộp 1 dòng "lat, lon" (7 số lẻ, dấu chấm) → test `survey-ui.test.mjs` đổi từ `/Kinh độ/`, `/108,1/`, `/10,9/` sang `/Tọa độ tâm/`, `/10\.9000000, 108\.1000000/`.
