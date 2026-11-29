# Hợp đồng API thông báo web AgriDrone

FE đã có chuông thông báo trên desktop và mobile cho Owner, System Manager và System Admin. Phạm vi đợt đầu gồm kết quả khảo sát V3 đã phát hành, khiếu nại chất lượng và hoàn tiền. BE có thể tái sử dụng `notification.notifications` và bản ghi `SURVEY_V3_RELEASED` được tạo khi phát hành.

## API BE cần cung cấp

Tất cả endpoint dùng access token hiện hành. BE lấy người nhận và phạm vi từ phiên xác thực.

| API | Phản hồi |
| --- | --- |
| `GET /api/notifications?pageSize=20&unreadOnly=false` | `200` với `{ "items": [...], "nextCursor": null }`. `unreadOnly=true` chỉ lấy mục chưa đọc. Gửi `cursor` khi đọc trang tiếp theo. |
| `GET /api/notifications/unread-count` | `200` với `{ "unreadCount": 3 }`. |
| `PATCH /api/notifications/{notificationId}/read` | `204` nếu mục thuộc phạm vi được phép. Gửi lại vẫn thành công và giữ nguyên `readAt` đã ghi. Mục ngoài phạm vi trả `404`. |
| `POST /api/notifications/read-all` | `204`, đánh dấu các mục chưa đọc của tài khoản trong phạm vi đang truy cập. Mục tạo sau thao tác vẫn chưa đọc. |

Trả mục mới nhất trước, sắp xếp theo `createdAt DESC, id DESC` với cursor ổn định. Danh sách, số đếm và cập nhật trạng thái đọc dùng cùng bộ lọc quyền. Owner chỉ thấy thông báo của chính mình trong tenant đang đăng nhập. Manager chỉ thấy mục gửi cho mình trong phạm vi còn được phân công theo đơn. Admin chỉ thấy mục gửi cho mình và thuộc quyền quản trị tương ứng. Các endpoint danh sách và số đếm trả `Cache-Control: private, no-store`.

Ví dụ một mục khiếu nại:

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

`farmName` có thể là `null`. `target.type` nhận `QUALITY_REFUND` với `orderId` và `caseId`, hoặc `SURVEY_RESULT` với `orderId`. Dùng `target: null` cho thông báo chỉ để đọc. FE dựng đường dẫn nội bộ theo vai trò từ ID. Tên và nội dung dùng văn bản thuần, tránh đưa số tài khoản hoặc thông tin giao dịch đầy đủ lên danh sách.

## Sự kiện và người nhận

| Khi thao tác lưu thành công | Người nhận | `target.type` |
| --- | --- | --- |
| Phát hành kết quả khảo sát V3 | Owner nhận bản ghi phát hành hiện có | `SURVEY_RESULT` |
| Owner gửi báo sai kết quả | Manager được phân công đúng đơn | `QUALITY_REFUND` |
| Manager xác minh các trụ | System Admin có quyền quyết định | `QUALITY_REFUND` |
| Admin duyệt hoặc từ chối hoàn tiền | Owner đã gửi hồ sơ | `QUALITY_REFUND` |
| Admin ghi nhận đã chuyển khoản | Owner đã gửi hồ sơ | `QUALITY_REFUND` |

Ghi thông báo trong cùng transaction với thay đổi nghiệp vụ hoặc tiêu thụ sự kiện qua outbox. Dùng khóa chống trùng theo sự kiện nghiệp vụ và người nhận. Khi có nhiều lần callback, replay hoặc retry, giữ đúng một mục cho mỗi người nhận. Chỉ gửi thông báo đã hoàn tiền sau khi ghi nhận chuyển khoản thành công.

## Nghiệm thu cùng FE

1. Owner mở thông báo phát hành và đến đúng kết quả của đơn.
2. Owner gửi khiếu nại. Manager thấy chuông tăng trong vòng 30 giây khi tab đang hoạt động và bấm vào để đến đúng hồ sơ.
3. Manager xác minh. Admin nhận thông báo và mở đúng hồ sơ để quyết định.
4. Owner nhận thông báo quyết định. Nếu Admin ghi nhận chuyển khoản, Owner nhận mục đã hoàn tiền và xem được biên lai ở hồ sơ.
5. Đánh dấu một mục và tất cả mục, reload và đăng nhập ở thiết bị khác. Số chưa đọc khớp với danh sách. Kiểm tra phân trang và bảo đảm người dùng khác không đọc hay sửa được thông báo ngoài quyền.
6. Phát lại sự kiện hoặc callback để xác nhận số lượng thông báo không tăng trùng.
