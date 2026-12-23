# Báo cáo Cải tiến Giao diện & Sửa lỗi (Hát cùng nhau PWA)

**Ngày thực hiện:** 2026-12-23  
**Phạm vi:** Toàn bộ các màn hình và thành phần UI chính (`Lobby`, `Room`, `Navbar`, `HostControls`, `KaraokePlayer`, `SongSearch`, `QueueList`, `AuthModal`, `tailwind.config.js`, `src/index.css`).

---

## 1. Các cải tiến giao diện đã triển khai

### Ưu tiên A — Khả năng thao tác, Touch Target & Accessibility
1. **Thanh tìm kiếm & nút giọng nói (`src/screens/room/components/SongSearch.jsx`)**
   - Chuyển ô nhập, nút micro và nút tìm kiếm từ `absolute` sang flex container chung viền (`focus-within:border-emerald-400`), tránh đè chữ khi nhập tên bài dài.
   - Nâng kích thước nút tìm kiếm giọng nói lên `44×44px` (`h-11 w-11`) đồng bộ với nút Tìm kiếm.
2. **Dropdown Thành viên & thanh âm lượng (`src/components/shared/Navbar.jsx`)**
   - Bổ sung đóng nhanh bằng click ra ngoài và phím `Escape` (trả focus về nút mở danh sách thành viên).
   - Thay nút đóng `✕` nhỏ bằng nút `h-9 w-9` dùng icon SVG `X`.
   - Đổi màu thanh trượt điều chỉnh âm lượng thành viên từ `accent-red-500` sang `accent-emerald-400` để đúng ngữ nghĩa màu sắc.
3. **Sắp xếp hàng chờ trên cảm ứng và bàn phím (`src/screens/room/components/QueueList.jsx`)**
   - Mở rộng vùng chạm của nút kéo thả (`GripVertical`) lên `h-11 w-8` kèm `aria-label`.
   - Bổ sung cặp nút **Đưa lên trên / Đưa xuống dưới** (`ChevronUp` / `ChevronDown`) cho Host khi hàng chờ có từ 2 bài trở lên, làm phương án thay thế trực quan cho thao tác kéo thả.
4. **Icon & hiệu ứng Modal (`src/components/shared/AuthModal.jsx`, `src/index.css`)**
   - Thay emoji `⚠️` trong thông báo chưa cấu hình Firebase bằng icon `AlertTriangle` từ `lucide-react`.
   - Bổ sung `@keyframes fade-in` và class `.animate-fade-in` vào `src/index.css` cho lớp nền mờ của các modal.

### Ưu tiên B — Bố cục, Tương phản & Hiển thị trên Mobile
5. **Cân đối tỷ lệ cột phải trên Desktop (`src/App.jsx`)**
   - Điều chỉnh tỷ lệ khung `SongSearch` và `QueueList` trên màn hình `lg` trở lên từ `flex-[2] / flex-1` sang `flex-[1.15] / flex-1` để danh sách chờ có thêm không gian hiển thị khi phòng có nhiều bài hát.
6. **Nâng độ tương phản chữ phụ (`RoomLobby.jsx`, `QueueList.jsx`, `SongSearch.jsx`, `Navbar.jsx`)**
   - Nâng các nhãn phụ, ghi chú và empty-state text từ `text-slate-500` lên `text-slate-400` / `text-slate-300` và tăng cỡ chữ tối thiểu lên `11px–12px` để dễ đọc hơn trên nền tối OLED.
7. **Nhãn nút & icon trên Mobile (`KaraokePlayer.jsx`, `HostControls.jsx`)**
   - Rút gọn nhãn nút tự phóng to trên màn hình nhỏ (`< 640px`) thành `Tự phóng to: Bật/Tắt` trong `KaraokePlayer.jsx`, giữ đầy đủ `Tự phóng to khi chuyển bài: Bật/Tắt` từ `sm` trở lên.
   - Đổi icon nút **Đồng bộ tất cả** trong `HostControls.jsx` từ `RotateCcw` sang `RefreshCw` để tránh nhầm với nút tua lại khi chữ bị ẩn trên màn hình điện thoại nhỏ.

### Ưu tiên C — Hoàn thiện trải nghiệm & Bảo trì
8. **CTA tìm bài ngay ở trạng thái trống (`KaraokePlayer.jsx`, `src/App.jsx`)**
   - Khi phòng chưa có bài hát, Host trên mobile có thêm nút **Tìm bài hát ngay** để mở thẳng tab tìm kiếm.
9. **Tách token màu viền (`tailwind.config.js`)**
   - Thêm token `app.border` (`#312e81`) và khôi phục `slate.700` về `#334155` chuẩn Tailwind để tránh nhầm lẫn giữa màu xám slate và màu tím indigo khi bảo trì.

---

## 2. Lỗi phát hiện & đã sửa trong quá trình kiểm tra

| # | Vị trí | Mô tả lỗi | Cách khắc phục |
|---|--------|-----------|----------------|
| 1 | `src/components/shared/AuthModal.jsx` & `src/App.jsx` | Nút đóng (`X`) trong `AuthModal` truyền trực tiếp `onClick={onClose}`. Khi click, React truyền `SyntheticEvent` vào tham số `googleLoginSucceeded` của `onClose` ở `App.jsx`; vì `SyntheticEvent` là giá trị truthy nên `if (action === "create" && googleLoginSucceeded)` hoặc `else if (code && googleLoginSucceeded)` bị kích hoạt nhầm dù người dùng chỉ đóng modal chứ chưa đăng nhập Google. | Đổi thành `onClick={() => onClose(false)}` trong `AuthModal.jsx` và kiểm tra chặt `googleLoginSucceeded === true` trong `App.jsx`. |
| 2 | `src/index.css` & các Modal (`AuthModal`, `AppDialog`, `QRCodeModal`, `GuestNameDialog`) | Các modal đang dùng class `animate-fade-in` trên backdrop nhưng chưa có `@keyframes fade-in` trong CSS nên hiệu ứng mờ nền không hoạt động. | Bổ sung `@keyframes fade-in` và `.animate-fade-in` vào `src/index.css`. |
| 3 | `src/components/shared/Navbar.jsx` | Dropdown danh sách thành viên (`isMembersOpen`) không tự đóng khi click ra ngoài hoặc nhấn `Escape`, gây bất tiện trên mobile. | Thêm `useEffect` lắng nghe `pointerdown` và `Escape` kèm trả focus về nút mở danh sách thành viên. |
| 4 | `src/screens/lobby/components/RoomLobby.jsx` | Khi kiểm thử trên màn hình mobile (`375px`), thẻ `<br className="hidden sm:block" />` bị ẩn khiến tiêu đề `<h1>` dính chữ: `Cả phòng cùng hát.Mọi thiết bị cùng nhịp.`. | Thêm khoảng trắng `{" "}` trước `<br className="hidden sm:block" />` để giữ khoảng cách tự nhiên trên mobile. |
| 5 | `src/screens/room/components/SongSearch.jsx` | DevTools báo cảnh báo `A form field element should have an id or name attribute` cho ô tìm kiếm và ô dán link YouTube. | Bổ sung `id`/`name` (`song-search-input` / `songSearch` và `youtube-url-input` / `youtubeUrl`). |

---

## 3. Kiểm thử thực tế trên trình duyệt (`http://localhost:5173`)

Đã kiểm thử đóng vai người dùng thực tế trên Chrome (Desktop `1920×855` và Mobile `375×812`):
- **Sảnh chờ (Lobby)**: Không tràn ngang (`scrollWidth === clientWidth`), kiểm tra mở/đóng `AuthModal` (bằng nút X và phím `Escape`), `QRScannerModal`, validate mã phòng/tên khách, dropdown tài khoản & license.
- **Phòng hát (vai trò Khách tại phòng `F962KG`)**:
  - Tìm kiếm bài hát gợi ý trả về 14 kết quả YouTube, thêm/xóa bài yêu thích, dán URL YouTube lấy metadata thành công.
  - Thêm bài vào hàng chờ (`#1`, `1/1`) và kiểm tra khóa nút thêm khi đạt giới hạn `1/1` của phòng.
  - Kiểm tra mã QR phòng, danh sách thành viên, trạng thái `Đang khớp` / `Luôn sáng` (Wake Lock) và nút `Rời phòng`.
- **Giới hạn kiểm thử Host trực tiếp**: Tạo phòng mới yêu cầu đăng nhập Google và license hợp lệ, nên các nút điều khiển Host chỉ được xác minh qua code và build/unit test.

---

## 4. Kết quả kiểm thử & Build

- **`npm.cmd test`**: **26/26** unit tests pass (`0 fail`, `0 skipped`).
- **`npm.cmd run build`**: Build production với Vite thành công (`1837 modules transformed`, `✓ built in 18.48s`).
