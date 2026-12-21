# Báo cáo kiểm tra luồng Host – Khách

**Ngày:** 21/12/2026

## Phạm vi kiểm tra

- Rà luồng Host tạo phòng, mở QR/chia sẻ link và khách vào phòng bằng mã hoặc link.
- Rà các bước nhập tên khách, phân quyền Host/khách, presence, danh sách chờ và đồng bộ phát video trong mã nguồn cùng bộ kiểm thử hiện có.
- Khởi chạy Vite cục bộ; trang trả về HTTP 200.

## Lỗi đã sửa

1. **Nút “Chép link mời” báo thành công trước khi biết trình duyệt có chép được hay không.** Trên thiết bị hoặc origin không cấp quyền Clipboard API, khách có thể không nhận được link dù giao diện hiện “Đã chép link”. Đã chuyển thao tác sang hàm bất đồng bộ, thử Clipboard API trước rồi fallback qua ô nhập tạm; chỉ báo thành công sau khi sao chép được và hiện hướng dẫn khi cả hai cách thất bại.
2. **Chuyển trạng thái thiếu phản hồi chuyển động.** Đã thêm animation vào phần sảnh, thẻ tạo/vào phòng, danh sách bài chờ, modal đăng nhập/xác nhận/QR và hộp thoại nhập tên khách. Trang chủ có nhịp xuất hiện lần lượt cho nhãn, tiêu đề, nội dung, hai thẻ hành động, nút, biểu tượng tính năng, thông báo và phần license mở rộng. Animation tuân theo cài đặt giảm chuyển động của hệ điều hành.
3. **Màn tìm kiếm mobile bị Navbar che và có lề dồn.** Animation của khung phòng tạo containing block cho lớp tìm kiếm fixed. Đã bỏ transform ở khung cha để màn tìm kiếm phủ viewport, che Navbar và dùng lề 12px của chính màn hình.

## Kết quả xác minh

- `npm.cmd test`: **22/22 test đạt**, gồm 3 trường hợp sao chép link (Clipboard API, fallback, thất bại), QR, tên khách, phân quyền host và đồng bộ playback.
- `npm.cmd run build`: **thành công**.
- `git diff --check`: không phát hiện lỗi whitespace.
- Máy chủ Vite cục bộ trả về **HTTP 200**.

## Giới hạn

Chưa thể xác nhận một phiên end-to-end thực với hai thiết bị trên Firebase: tạo phòng Host cần phiên Google và license đang hoạt động; môi trường này không có phiên/tài khoản kiểm thử được cấp cho luồng đó. Thử mở giao diện bằng Edge headless cũng dừng trước khi render do tiến trình GPU trong môi trường bị giới hạn. Vì vậy các kết quả trên xác nhận mã nguồn, logic được test và build; chưa xác nhận camera quét QR, đăng nhập Firebase thật, phát YouTube và đồng bộ giữa hai thiết bị.
