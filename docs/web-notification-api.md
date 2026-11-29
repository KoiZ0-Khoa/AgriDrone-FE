# Hợp đồng API thông báo web AgriDrone

FE đã có chuông thông báo trên desktop và mobile cho Owner, System Manager và System Admin. Chuông dùng các sự kiện BE đã ghi vào `notification.notifications`. Hiện luồng đã nối gồm phát hành kết quả khảo sát V3, khiếu nại chất lượng và hoàn tiền chất lượng. Phần mở rộng bao phủ các mốc nghiệp vụ của yêu cầu và đơn khảo sát V3, từ lúc gửi yêu cầu đến lúc phát hành kết quả hoặc hủy đơn.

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
| `SURVEY_REQUEST` | `requestId` | Admin mở `/system/survey-requests/{requestId}` để duyệt. | FE đã nối. BE cần trả đích này. |
| `SURVEY_ORDER` | `orderId` | Owner mở `/survey-payments/{orderId}`. Manager mở `/manager/orders/{orderId}`. | FE đã nối. BE cần trả đích này. |

Admin xử lý hủy và đối soát tại `/system/survey-orders`. Cần bổ sung cách mở đúng đơn từ `orderId`. Trong lúc chưa có, các thông báo đó vẫn có thể hiển thị với `target: null` và mã đơn trong nội dung.

## Sự kiện và người nhận

| Khi thay đổi nghiệp vụ được lưu thành công | Người nhận chuông web | `target.type` | Mức hỗ trợ |
| --- | --- | --- | --- |
| Owner hoặc khách gửi yêu cầu khảo sát V3 | System Admin có quyền duyệt | `SURVEY_REQUEST` | Cần bổ sung |
| Admin phê duyệt yêu cầu và tạo đơn | Owner đã có tài khoản | `SURVEY_ORDER` | Cần bổ sung |
| Admin từ chối yêu cầu | Owner đã gửi yêu cầu | `null` | Cần bổ sung |
| Đơn được giao hoặc chuyển sang Manager khác | Manager được giao đơn | `SURVEY_ORDER` | Cần bổ sung |
| Manager đề xuất lịch bay hoặc gửi lịch thay thế | Owner của đơn | `SURVEY_ORDER` | Cần bổ sung |
| Owner xác nhận lịch hoặc yêu cầu đổi lịch | Manager phụ trách đơn | `SURVEY_ORDER` | Cần bổ sung |
| BE ghi nhận thanh toán cọc thành công | Owner và Manager phụ trách đơn | `SURVEY_ORDER` | Cần bổ sung |
| Chuyến bay lỗi hoặc chất lượng ảnh bị từ chối, cần lên lịch bay lại | Manager phụ trách đơn | `SURVEY_ORDER` | Cần bổ sung |
| Xử lý bản đồ hoặc phân tích bệnh hoàn tất, có kết quả cần duyệt | Manager phụ trách đơn | `SURVEY_ORDER` | Cần bổ sung |
| Chốt hoặc chỉnh hóa đơn, phát sinh số tiền cần thanh toán | Owner của đơn | `SURVEY_ORDER` | Cần bổ sung |
| BE ghi nhận thanh toán phần còn lại thành công | Owner của đơn | `SURVEY_ORDER` | Cần bổ sung |
| Phát hành kết quả khảo sát V3 | Owner nhận bản ghi `SURVEY_V3_RELEASED` | `SURVEY_RESULT` | Đã có |
| Đơn cần Admin quyết định hủy hoặc đối soát | System Admin có quyền xử lý | `null` đến khi có liên kết theo đơn | Cần bổ sung |
| Đơn đã hủy hoặc đã ghi nhận hoàn tiền do hủy | Owner của đơn. Manager cũng nhận khi đơn bị hủy nếu còn phụ trách. | `SURVEY_ORDER` | Cần bổ sung |
| Owner gửi báo sai kết quả đã phát hành | Manager được phân công đúng đơn | `QUALITY_REFUND` | Đã có |
| Manager xác minh hồ sơ khiếu nại | System Admin có quyền quyết định | `QUALITY_REFUND` | Đã có |
| Admin duyệt hoặc từ chối hoàn tiền chất lượng | Owner đã gửi hồ sơ | `QUALITY_REFUND` | Đã có |
| Admin ghi nhận chuyển khoản hoàn tiền chất lượng | Owner đã gửi hồ sơ | `QUALITY_REFUND` | Đã có |

Khách gửi qua form công khai vẫn làm phát sinh thông báo cho Admin. Thông báo web phía khách chỉ có người nhận khi xác định được tài khoản Owner hợp lệ. Dùng các mốc thay đổi trạng thái hoặc phát sinh việc cần làm. Tiến độ upload, cập nhật GPS và log của từng job không cần tạo mục riêng.

Ghi thông báo trong cùng transaction với thay đổi nghiệp vụ hoặc tiêu thụ sự kiện qua outbox. Dùng khóa chống trùng theo lần phát sinh sự kiện nghiệp vụ và người nhận. Một lịch được đổi hai lần có hai mốc riêng. Callback, replay hoặc retry của cùng một mốc chỉ tạo một mục cho mỗi người nhận. Chỉ gửi thông báo đã thanh toán hoặc hoàn tiền sau khi BE ghi nhận giao dịch thành công. Bổ sung thông báo cho sự kiện phát sinh từ lúc triển khai. Việc tạo lại dữ liệu lịch sử cần xử lý riêng nếu có yêu cầu.

## Nghiệm thu cùng FE

1. Owner gửi yêu cầu V3. Admin nhận thông báo ngay sau khi lưu thành công và bấm vào đúng yêu cầu đang chờ duyệt. Lặp với form công khai. Gửi lại cùng `Idempotency-Key` chỉ tạo một mục trên mỗi Admin.
2. Admin duyệt và giao đơn. Owner mở đúng đơn, Manager mới thấy đơn được giao. Kiểm tra thông báo hai chiều khi đề xuất, xác nhận và yêu cầu đổi lịch.
3. Xác nhận cọc, xử lý chuyến bay, chốt hóa đơn và thanh toán phần còn lại. Mỗi vai trò thấy đúng mốc được gửi cho mình. Kiểm tra cả nhánh bay lại, hủy đơn và hoàn tiền do hủy.
4. Owner mở thông báo phát hành và đến đúng kết quả của đơn. Owner gửi khiếu nại, Manager mở đúng hồ sơ xác minh, Admin nhận yêu cầu quyết định, Owner nhận quyết định và thông báo chuyển khoản.
5. Khi tab đang hoạt động, FE cập nhật số chưa đọc theo chu kỳ 30 giây. Kiểm tra phân trang, bộ lọc chưa đọc, đánh dấu một mục, đánh dấu tất cả và trạng thái sau tải lại hoặc đăng nhập từ thiết bị khác.
6. Kiểm tra cô lập theo quyền. Manager ngoài phân công và Owner ngoài tenant không đọc hay sửa được mục của người khác. Phát lại callback thanh toán hoặc sự kiện để xác nhận số lượng thông báo không tăng trùng.
