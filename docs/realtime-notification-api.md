# Hợp đồng realtime cho thông báo và khảo sát AgriDrone

FE có chuông thông báo trên desktop và mobile cho Owner, System Manager và System Admin. Các bản ghi trong `notification.notifications` là nguồn dữ liệu của chuông. BE `main` đã bổ sung phần lớn mốc của yêu cầu và đơn khảo sát V3. Cột “Mức hỗ trợ” bên dưới mô tả mã nguồn BE, chưa xác nhận từng mốc trên production. [Commit bổ sung thông báo vòng đời đơn](https://github.com/truonghoanglong214/AgriDrone-BE/commit/25372ff)

## API thông báo

Tất cả endpoint dùng access token hiện hành. BE lấy người nhận và phạm vi từ phiên xác thực.

| API | Phản hồi |
| --- | --- |
| `GET /api/notifications?pageSize=20&unreadOnly=false` | `200` với `{ "items": [...], "nextCursor": null }`. `unreadOnly=true` chỉ lấy mục chưa đọc. Gửi `cursor` khi đọc trang tiếp theo. |
| `GET /api/notifications/unread-count` | `200` với `{ "unreadCount": 3 }`. |
| `PATCH /api/notifications/{notificationId}/read` | `204` nếu mục thuộc phạm vi được phép. Gửi lại vẫn thành công và giữ nguyên `readAt` đã ghi. Mục ngoài phạm vi trả `404`. |
| `POST /api/notifications/read-all` | `204`, đánh dấu các mục chưa đọc của tài khoản trong phạm vi đang truy cập. Mục tạo sau thao tác vẫn chưa đọc. |

Trả mục mới nhất trước, sắp xếp theo `createdAt DESC, id DESC` với cursor ổn định. Danh sách, số đếm và cập nhật trạng thái đọc dùng cùng bộ lọc quyền. Owner chỉ thấy thông báo của chính mình trong tenant đang đăng nhập. Manager chỉ thấy mục gửi cho mình trong phạm vi còn được phân công theo đơn. Admin chỉ thấy mục gửi cho mình và thuộc quyền quản trị tương ứng. Các endpoint danh sách và số đếm trả `Cache-Control: private, no-store`.

Ví dụ dưới đây là một mục khiếu nại.

```json
{
  "id": "10000000-0000-4000-8000-000000000001",
  "title": "Tam Vu có khiếu nại mới",
  "message": "Mở hồ sơ để xác minh các trụ Owner báo sai.",
  "farmName": "Tam Vu",
  "createdAt": "2026-11-29T08:00:00Z",
  "isRead": false,
  "target": {
    "type": "QUALITY_REFUND",
    "orderId": "10000000-0000-4000-8000-000000000002",
    "caseId": "10000000-0000-4000-8000-000000000003"
  }
}
```

`farmName` có thể là `null`. FE dựng đường dẫn nội bộ theo vai trò và ID. Dùng `target: null` cho thông báo chỉ để đọc. Tên và nội dung dùng văn bản thuần, tránh đưa số tài khoản hoặc thông tin giao dịch đầy đủ lên danh sách.

| `target.type` | Dữ liệu | Màn mở từ chuông | Mức hỗ trợ |
| --- | --- | --- | --- |
| `SURVEY_RESULT` | `orderId` | Owner mở `/survey-payments/{orderId}/result`. | Đã có |
| `QUALITY_REFUND` | `orderId`, `caseId` | Owner, Manager và Admin mở đúng hồ sơ hoàn tiền theo vai trò. | Đã có |
| `SURVEY_REQUEST` | `requestId` | Admin mở `/system/survey-requests/{requestId}` để duyệt. | Đã có |
| `SURVEY_ORDER` | `orderId` | Owner mở `/survey-payments/{orderId}`. Manager mở `/manager/orders/{orderId}`. | Đã có |

Admin xử lý hủy và đối soát tại `/system/survey-orders`. Cần bổ sung cách mở đúng đơn từ `orderId`. Trong lúc chưa có, các thông báo đó vẫn có thể hiển thị với `target: null` và mã đơn trong nội dung.

## Sự kiện và người nhận

| Khi thay đổi nghiệp vụ được lưu thành công | Người nhận chuông web | `target.type` | Mức hỗ trợ |
| --- | --- | --- | --- |
| Owner hoặc khách gửi yêu cầu khảo sát V3 | System Admin có quyền duyệt | `SURVEY_REQUEST` | Có trong BE `main` |
| Admin phê duyệt yêu cầu và tạo đơn | Owner đã có tài khoản | `SURVEY_ORDER` | Có trong BE `main` |
| Admin từ chối yêu cầu | Owner đã gửi yêu cầu | `null` | Có trong BE `main` |
| Đơn được giao khi tạo hoặc qua thay đổi phân công nông trại | Manager được giao đơn | `SURVEY_ORDER` | Có trong BE `main` |
| Manager đề xuất lịch bay hoặc gửi lịch thay thế | Owner của đơn | `SURVEY_ORDER` | Có trong BE `main` |
| Owner xác nhận lịch hoặc yêu cầu đổi lịch | Manager phụ trách đơn | `SURVEY_ORDER` | Có trong BE `main` |
| BE ghi nhận thanh toán cọc thành công | Owner và Manager phụ trách đơn | `SURVEY_ORDER` | Có trong BE `main` |
| Chuyến bay lỗi hoặc chất lượng ảnh bị từ chối, cần lên lịch bay lại | Manager phụ trách đơn | `SURVEY_ORDER` | Có trong BE `main` |
| Xử lý bản đồ hoặc phân tích bệnh hoàn tất, có kết quả cần duyệt | Manager phụ trách đơn | `SURVEY_ORDER` | Có trong BE `main` |
| Chốt hoặc chỉnh hóa đơn, phát sinh số tiền cần thanh toán | Owner của đơn | `SURVEY_ORDER` | Có trong BE `main` |
| BE ghi nhận thanh toán phần còn lại thành công | Owner của đơn | `SURVEY_ORDER` | Có trong BE `main` |
| Phát hành kết quả khảo sát V3 | Owner nhận bản ghi `SURVEY_V3_RELEASED` | `SURVEY_RESULT` | Đã có |
| Đơn cần đối soát thanh toán | System Admin có quyền xử lý | `null` đến khi có liên kết theo đơn | Có trong BE `main` |
| Đơn cần Admin quyết định hủy | System Admin có quyền xử lý | `null` đến khi có liên kết theo đơn | Cần đối chiếu với luồng xử lý hủy |
| Đơn đã hủy hoặc đã ghi nhận hoàn tiền do hủy | Owner của đơn. Manager cũng nhận khi đơn bị hủy nếu còn phụ trách. | `SURVEY_ORDER` | Có trong BE `main` |
| Owner gửi báo sai kết quả đã phát hành | Manager được phân công đúng đơn | `QUALITY_REFUND` | Đã có |
| Manager xác minh hồ sơ khiếu nại | System Admin có quyền quyết định | `QUALITY_REFUND` | Đã có |
| Admin duyệt hoặc từ chối hoàn tiền chất lượng | Owner đã gửi hồ sơ | `QUALITY_REFUND` | Đã có |
| Admin ghi nhận chuyển khoản hoàn tiền chất lượng | Owner đã gửi hồ sơ | `QUALITY_REFUND` | Đã có |

Khách gửi qua form công khai vẫn làm phát sinh thông báo cho Admin. Thông báo web phía khách chỉ có người nhận khi xác định được tài khoản Owner hợp lệ. Dùng các mốc thay đổi trạng thái hoặc phát sinh việc cần làm. Tiến độ upload, cập nhật GPS và log của từng job không cần tạo mục riêng.

Ghi thông báo trong cùng transaction với thay đổi nghiệp vụ hoặc tiêu thụ sự kiện qua outbox. Dùng khóa chống trùng theo lần phát sinh sự kiện nghiệp vụ và người nhận. Một lịch được đổi hai lần có hai mốc riêng. Callback, replay hoặc retry của cùng một mốc chỉ tạo một mục cho mỗi người nhận. Chỉ gửi thông báo đã thanh toán hoặc hoàn tiền sau khi BE ghi nhận giao dịch thành công. Bổ sung thông báo cho sự kiện phát sinh từ lúc triển khai. Việc tạo lại dữ liệu lịch sử cần xử lý riêng nếu có yêu cầu.

## Phạm vi realtime

| Đợt | Màn | Thay đổi cần cập nhật |
| --- | --- | --- |
| 1 | Chuông của Owner, Manager và Admin | Đẩy tín hiệu khi có thông báo mới hoặc trạng thái đọc thay đổi. FE tải lại số chưa đọc và danh sách đang mở. Bao phủ yêu cầu mới, giao đơn, lịch, thanh toán, phát hành, khiếu nại và hoàn tiền bằng các bản ghi hiện có. |
| 2 | Danh sách yêu cầu của Admin, đơn đang mở của Owner và Manager | Tải lại đúng yêu cầu hoặc đơn khi có thay đổi từ vai trò khác, gồm duyệt, giao, xác nhận hoặc đổi lịch, bay lại và hủy đơn. Giữ dữ liệu người dùng đang nhập trong form. |
| 2 | Thanh toán, phát hành kết quả và hồ sơ hoàn tiền đang mở | Cập nhật theo callback BE, trạng thái phát hành và quyết định hoàn tiền đã lưu. Owner thấy kết quả ngay khi được phát hành. |

Tiến độ ghép bản đồ và YOLO nằm ngoài phạm vi đợt này.

## Kết nối SSE dùng chung

FE dùng một kết nối `GET /api/notifications/stream` cho chuông và các màn khảo sát trong mỗi tab. Request gửi `Authorization: Bearer …` và `Accept: text/event-stream`. BE cần trả `200` với `Content-Type: text/event-stream` và `Cache-Control: private, no-store` cho đúng người dùng và tenant đang xác thực. Cho phép request qua cùng cấu hình CORS của API thông báo nếu FE và API khác origin.

Sau khi thay đổi đã commit, BE gửi tín hiệu sau cho các phiên được phép đọc những bản ghi vừa đổi. Dùng UTF-8, xuống dòng LF và kết thúc mỗi sự kiện bằng một dòng trống.

```text
event: notifications.changed
data: {}

```

Tín hiệu chỉ yêu cầu làm mới. FE đọc trạng thái mới nhất qua API hiện có, kể cả khi kết nối lại sau khi mất mạng. BE có thể dùng cơ chế phát sự kiện nội bộ để các instance API đều nhận được tín hiệu sau commit. Kênh cần gửi heartbeat dạng chú thích SSE và flush dữ liệu qua proxy để các sự kiện đến ngay. Đóng kết nối khi quyền truy cập hoặc phiên xác thực hết hiệu lực. [Định dạng và triển khai SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#server-sent-events)

FE thử kết nối lại khi mạng hoặc stream bị ngắt, dừng kết nối cũ khi đăng xuất hoặc đổi tenant. Khi nối lại, FE tải lại chuông và các nhóm dữ liệu khảo sát đang mở theo vai trò. Chuông vẫn đối soát qua API mỗi 30 giây khi tab đang hoạt động. Các màn khảo sát giữ cơ chế tải lại và polling đang có nếu endpoint SSE chưa được triển khai.

### Các file BE cần sửa cho chuông realtime

1. **Mở route trong `AgriDrone.Api/Controllers/NotificationsController.cs`.** Thêm `[HttpGet("stream")]` trong controller `/api/notifications`. Dùng lại cách xác định `WebNotificationScope` của `InCurrentScopeAsync` như ở danh sách và số chưa đọc. Đăng ký kết nối theo phạm vi này trước khi gửi heartbeat đầu tiên, flush từng sự kiện và hủy đăng ký khi request bị ngắt. [Điểm xác thực và phân quyền hiện tại](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/backend/src/AgriDrone.Api/Controllers/NotificationsController.cs#L62)
2. **Phát tín hiệu từ bảng `notification.notifications`.** Với PostgreSQL hiện có, đề xuất thêm một migration mới trong `AgriDrone.Database/Migrations` dùng trigger `AFTER INSERT` và `AFTER UPDATE OF is_read` khi giá trị thực sự đổi. Trigger có thể gọi `pg_notify` với ID bản ghi thông báo. PostgreSQL chỉ giao tín hiệu sau commit, nên rollback và thao tác chống trùng không tạo thông báo giả. Điểm này bao phủ cả phần ghi vòng đời bằng SQL, phát hành kết quả, hoàn tiền và đánh dấu đã đọc. [SQL thông báo vòng đời](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/backend/src/BuildingBlocks/AgriDrone.Database/Migrations/SurveyLifecycleNotificationSql.cs#L12) · [Phát hành kết quả](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/backend/src/BuildingBlocks/AgriDrone.Database/Surveys/SurveySettlementReleaseCoordinator.cs#L487) · [Ghi thông báo hoàn tiền](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/backend/src/BuildingBlocks/AgriDrone.Database/Notifications/QualityRefundNotificationWriter.cs#L38) · [Ngữ nghĩa NOTIFY trong transaction](https://www.postgresql.org/docs/17/sql-notify.html)
3. **Thêm bộ nghe trong `AgriDrone.Database/Notifications` và đăng ký ở `AgriDrone.Database/DependencyInjection.cs`.** Nếu dùng `pg_notify`, mỗi instance API mở một kết nối PostgreSQL dành riêng cho `LISTEN`. Bộ nghe dùng `NpgsqlConnection.Notification` và `WaitAsync`, đăng ký nghe lại khi kết nối DB bị đứt. Khi nhận ID, tra người nhận và chỉ gửi tín hiệu cho các kết nối phù hợp trên instance đó. Khi bộ nghe kết nối lại, gửi tín hiệu làm mới để các tab đang mở đọc lại dữ liệu hiện tại. [Đăng ký service thông báo hiện tại](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/backend/src/BuildingBlocks/AgriDrone.Database/DependencyInjection.cs#L89) · [Cách Npgsql nhận tín hiệu](https://www.npgsql.org/doc/wait.html)
4. **Dùng lại kiểm tra quyền của `AgriDrone.Database/Notifications/WebNotificationStore.cs`.** Kiểm tra bản ghi vẫn thuộc người nhận và còn đọc được trong phạm vi kết nối theo cùng bộ lọc `VisibleTo`. Ví dụ, Manager vừa mất phân công sẽ không nhận tín hiệu của đơn đó. SSE chỉ gửi `notifications.changed` với `data: {}`. FE dùng API danh sách và số chưa đọc để lấy dữ liệu mới nhất. [Bộ lọc quyền hiện tại](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/backend/src/BuildingBlocks/AgriDrone.Database/Notifications/WebNotificationStore.cs#L111)
5. **Kiểm tra reverse proxy và triển khai.** Test endpoint qua đúng URL production để xác nhận proxy chuyển tiếp Bearer token, giữ kết nối với heartbeat và không gom các sự kiện vào cùng một đợt trả muộn. Đối chiếu `infrastructure/caddy/Caddyfile` và cấu hình CloudFront đang chạy. Nếu dùng migration trigger, triển khai migration cùng BE trước khi nghiệm thu trên FE. [Cấu hình Caddy trong BE](https://github.com/truonghoanglong214/AgriDrone-BE/blob/3fdf130f73c3636d30de1d10cf98a129c5a5e3c5/infrastructure/caddy/Caddyfile#L9)

Kiểm thử BE cần xác nhận request chưa đăng nhập bị từ chối, rollback không phát tín hiệu, ghi thành công và đánh dấu đọc đều phát tín hiệu đúng người nhận, và Owner khác tenant hoặc Manager ngoài phân công không nhận được tín hiệu. Nếu chạy nhiều instance API, thử ghi ở instance khác với instance đang giữ SSE.

## Hợp đồng sự kiện cập nhật màn khảo sát

BE gửi `survey.changed` qua cùng kết nối SSE sau khi commit thay đổi nghiệp vụ. Mỗi frame mang một đối tượng JSON. `type` dùng đúng chữ hoa và các ID là UUID khác rỗng. `SURVEY_REQUEST` có `requestId`. Bốn loại còn lại bắt buộc có `orderId` và `farmId`.

```text
event: survey.changed
data: {"type":"SURVEY_REQUEST","requestId":"10000000-0000-4000-8000-000000000001"}

event: survey.changed
data: {"type":"SURVEY_PAYMENT","orderId":"10000000-0000-4000-8000-000000000002","farmId":"10000000-0000-4000-8000-000000000003"}

```

| `type` | Mốc BE cần phát sau commit | Chỗ nối trong BE | FE tải lại |
| --- | --- | --- | --- |
| `SURVEY_REQUEST` | Owner hoặc khách gửi yêu cầu V3, Admin bắt đầu xét duyệt, duyệt hoặc từ chối | `SubmitTenantOwnerSurveyRequestV3CommandHandler.cs`, `SubmitNewCustomerSurveyRequestV3CommandHandler.cs`, `StartSurveyRequestReviewCommandHandler.cs`, `ApproveSurveyRequestCommandHandler.cs`, `RejectSurveyRequestCommandHandler.cs` | Danh sách và chi tiết yêu cầu của Admin |
| `SURVEY_ORDER` | Tạo đơn, giao hoặc đổi Manager, đề xuất, xác nhận hoặc yêu cầu đổi lịch, chuyển bước, bay lại hoặc hủy | `ApproveSurveyRequestCommandHandler.cs`, `AssignPrimaryFarmManagerCommandHandler.cs`, `EndPrimaryFarmManagerAssignmentCommandHandler.cs`, `SurveyCaptureExecutionCoordinator.cs`, các action hủy trong `V3TenantOwnerSurveyOrdersController.cs` và `V3SystemAdminSurveyOrdersController.cs`. Nếu phát từ DB, đối chiếu các điểm ghi trong `SurveyLifecycleNotificationSql.cs`. | Danh sách đơn của Admin, Owner và Manager. Chi tiết đơn, lịch và lịch sử lần bay của Manager. |
| `SURVEY_PAYMENT` | Chốt hoặc chỉnh hóa đơn, cập nhật trạng thái cọc hay phần còn lại, đối soát hoặc hoàn tiền do hủy | `FinalizeSurveyOrderInvoiceCommandHandler.cs`, `CorrectSurveyOrderPreReleaseInvoiceCommandHandler.cs`, `ProcessSurveyPaymentEventCommandHandler.cs`, `V3FundingReconciliationTransaction.cs` và action `cancellation-refunds/{obligationId}/record-transfer` trong `V3SystemAdminSurveyOrdersController.cs` | Đơn, hóa đơn và lịch sử thanh toán của Owner. Trạng thái đơn trên màn Admin và Manager. |
| `SURVEY_RESULT` | Phát hành, thay thế hoặc thu hồi kết quả khi quyền xem thay đổi | `SurveySettlementReleaseCoordinator.cs` cho phát hành. Nối nhánh thu hồi tại luồng hoàn tiền đang áp dụng quy tắc phát hành. | Kết quả, danh sách phiên bản và lịch sử bản đồ của Owner theo đơn và nông trại. Trạng thái đơn. |
| `QUALITY_REFUND` | Owner gửi khiếu nại, Manager xác minh, Admin quyết định hoặc ghi nhận chuyển khoản | `QualityRefundWorkflow.cs` | Hồ sơ khiếu nại và hoàn tiền của đúng đơn theo từng vai trò, cùng hàng đợi hoàn tiền của Admin. |

### Yêu cầu ghi và phân quyền phía BE

- Nối các sự kiện vào bộ phát của SSE chung. Phát sau khi dữ liệu nguồn đã commit qua outbox hoặc cơ chế phát tín hiệu theo transaction. Nếu thay đổi được ghi qua trigger SQL hoặc callback, sự kiện vẫn phải đến tất cả instance API có tab đang kết nối.
- Kiểm tra quyền theo API đọc tương ứng. Admin nhận yêu cầu và đơn trong phạm vi quản trị. Owner chỉ nhận dữ liệu đơn thuộc tenant đang dùng và có quyền xem. Manager chỉ nhận thay đổi của đơn được phân công. Khi chuyển Manager, làm mới danh sách của cả Manager được giao và Manager vừa bị gỡ. Phiên bị gỡ chỉ cần tín hiệu làm mới cho việc thu hồi phân công. Quyền đọc dữ liệu chi tiết vẫn do API kiểm tra.
- Nếu một thao tác đổi nhiều tài nguyên, phát các loại tương ứng. Duyệt yêu cầu và tạo đơn phát `SURVEY_REQUEST` và `SURVEY_ORDER`. Phát hành sau thanh toán phát `SURVEY_PAYMENT` tại mốc ghi nhận tiền và `SURVEY_RESULT` tại mốc phát hành. Khi hoàn tiền làm Owner mất quyền xem kết quả, phát `QUALITY_REFUND` và `SURVEY_RESULT`.
- Dùng cùng khóa nghiệp vụ hoặc dấu vết phiên bản để nhận biết replay. Callback trùng hoặc giao dịch rollback không tạo thay đổi mới. Frame chỉ mang loại và ID. Các API GET xác thực hiện có trả trạng thái, tiền, quyết định và nội dung hồ sơ.

### FE và tiêu chí nghiệm thu

FE đã xử lý năm loại trên bằng SSE chung. Mỗi sự kiện đánh dấu dữ liệu tương ứng cần cập nhật và chỉ tải lại ngay truy vấn đang mở. Thao tác này cũng làm mới truy vấn khi quay lại màn và không đổi URL. Các form dùng snapshot và kiểm tra phiên bản hiện có khi gửi, nên thay đổi trạng thái trên nền không tự ghi đè dữ liệu đang nhập. Nếu dữ liệu đã đổi, xử lý theo kiểm tra phiên bản của thao tác.

1. Mở danh sách yêu cầu Admin rồi gửi yêu cầu từ tài khoản Owner. Danh sách và số chuông cập nhật qua SSE. Duyệt yêu cầu và kiểm tra Owner cùng Manager thấy đơn xuất hiện trên màn của họ.
2. Mở chi tiết đơn ở hai vai trò. Thử đề xuất, xác nhận, đổi lịch và đổi phân công. Màn tự cập nhật đúng đơn, nội dung form đang nhập vẫn còn, và Manager bị gỡ mất quyền xem.
3. Ghi nhận cọc, chốt hóa đơn, gửi callback phần còn lại và phát hành. Màn thanh toán cập nhật theo trạng thái đã lưu. Lặp callback và xác nhận không ghi nhận tiền hay phát hành trùng. Mở màn kết quả trước lúc phát hành và kiểm tra dữ liệu tự xuất hiện.
4. Gửi, xác minh và quyết định khiếu nại. Mở sẵn hồ sơ ở các vai trò để kiểm tra từng mốc. Sau chuyển khoản, Owner thấy hồ sơ cập nhật và quyền xem bản phát hành được tính lại.
5. Mở hai đơn khác nhau và kiểm tra sự kiện chỉ tải lại chi tiết đơn bị đổi. Ngắt mạng hoặc khởi động lại API rồi nối lại để xác nhận màn lấy được trạng thái mới nhất. Kiểm tra quyền với Owner khác tenant và Manager chưa từng được giao đơn.

## Nghiệm thu riêng cho chuông

1. Khi Owner hoặc khách gửi yêu cầu V3, Admin thấy số chưa đọc tăng trước chu kỳ 30 giây và bấm mở đúng yêu cầu. Gửi lại cùng `Idempotency-Key` chỉ tạo một mục trên mỗi Admin.
2. Duyệt và giao đơn, phát hành kết quả, gửi khiếu nại và ghi nhận hoàn tiền. Thông báo đến đúng vai trò. Bấm chuông mở đúng đơn, bản phát hành hoặc hồ sơ tương ứng.
3. Đánh dấu đã đọc trên một tab và kiểm tra tab khác, ngắt rồi nối lại mạng, đổi tenant và chạy thử khi route SSE chưa bật. Người dùng ngoài quyền không nhận tín hiệu hay sửa được thông báo.
