# Karaoke Đồng Bộ Thời Gian Thực (Kara-Sync PWA)

Ứng dụng web Karaoke Đồng Bộ Thời Gian Thực (Real-time Sync Karaoke) đa nền tảng, cho phép Host (PC/Smart TV) và Member (Điện thoại/Tablet) cùng xem chung một video YouTube không độ trễ để hát song ca hoàn hảo.

---

## 🚀 Tính năng nổi bật

1. **Cơ chế Đồng bộ Video Siêu Chính Xác (Core Sync Engine):**
   - Sử dụng `.info/serverTimeOffset` của Firebase RTDB để đồng bộ mốc thời gian giữa mọi thiết bị.
   - Khi Host Play, lưu `anchorServerTime = (Date.now() + serverTimeOffset) - (T_video * 1000)`.
   - Vòng lặp Member kiểm tra mỗi `1000ms`:
     - Nếu độ lệch `|diff| > 0.4s`: Tự động gọi `player.seekTo(targetTime, true)` để nhảy mốc.
     - Nếu độ lệch `0.1s < |diff| <= 0.4s`: Tự động tinh chỉnh tốc độ `1.05x` hoặc `0.95x` trong `1.5 giây` để bắt kịp mượt mà mà không giật hình.
2. **Phân quyền chặt chẽ:**
   - **Tạo phòng (Host):** Bắt buộc tài khoản Google. Tự động sinh mã phòng 6 ký tự (VD: `KARA88`) và tạo liên kết kèm mã QR.
   - **Vào phòng (Member):** Hỗ trợ cả tài khoản Google hoặc tài khoản Khách (`signInAnonymously` kèm tên tuỳ chọn).
   - **Host:** Kéo thả đổi thứ tự bài hát (`@dnd-kit`), xóa bài, bấm "Phát ngay", Play / Pause / Seek.
   - **Member:** Tìm kiếm bài hát hoặc dán link YouTube để đưa vào hàng chờ (`queue`).
3. **Tối ưu Mobile & Trải nghiệm Hát Song Ca:**
   - **Chống vọng âm (Mute by default):** Tự động mute trên máy Member khi vào phòng để chống vọng tiếng với loa chính và vượt rào cản chặn Autoplay trên thiết bị di động. Có nút bật/tắt tiếng tức thì.
   - **Screen Wake Lock:** Tích hợp `navigator.wakeLock.request('screen')` giữ cho màn hình điện thoại luôn sáng khi đang hát.
   - **Responsive UX:**
     - Máy tính (Host): 70% bên trái là màn hình video + thanh điều khiển + mã QR; 30% bên phải là danh sách bài chờ và tìm kiếm.
     - Điện thoại (Member): Video được ghim cố định phía trên (Sticky Top) để luôn nhìn rõ lời bài hát khi cuộn chọn bài.
4. **Tìm kiếm & Dán link linh hoạt:**
   - Tìm kiếm bài hát qua **YouTube Data API v3** (tự động đính kèm từ khóa `"karaoke"`).
   - Hoặc dán trực tiếp **URL YouTube bất kỳ** (hỗ trợ trích xuất Regex `videoId` và tự lấy tiêu đề/ảnh thu nhỏ qua oEmbed mà không tốn quota API).

---

## 🛠️ Cài đặt & Khởi chạy

### 1. Cài đặt thư viện
```bash
npm install
```

### 2. Cấu hình Firebase & YouTube API
Bạn có thể cấu hình nhanh trực tiếp trên giao diện bằng nút **Cài đặt (biểu tượng bánh răng)** ở góc trên cùng bên phải, hoặc tạo file `.env` từ `.env.example`:

```env
VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=your-app.firebaseapp.com
VITE_FIREBASE_DATABASE_URL=https://your-app-default-rtdb.firebaseio.com
VITE_FIREBASE_PROJECT_ID=your-app
VITE_FIREBASE_STORAGE_BUCKET=your-app.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef...

# (Tùy chọn) YouTube Data API v3 Key cho tính năng tìm kiếm bài hát
VITE_YOUTUBE_API_KEY=AIzaSy...
```

### 3. Cấu hình Firebase Rules
Rules đã được giới hạn theo vai trò trong `database.rules.json` và `firestore.rules`, được tham chiếu từ `firebase.json`. Firestore lưu danh sách yêu thích theo UID và cache tìm kiếm YouTube lâu dài theo truy vấn; cache tìm kiếm chỉ cho người đã xác thực đọc/ghi và không cho xóa qua client. Chọn đúng Firebase project bằng Firebase CLI, sau đó triển khai Rules:

```bash
firebase deploy --only database,firestore,hosting
# Enable Cloud Firestore in Firebase Console before deploying its rules.
```

Phòng chỉ cho tài khoản đã xác thực đọc; host/co-host điều khiển playback và hàng chờ; member chỉ cập nhật presence của chính họ, bài do họ thêm và yêu cầu chuyển bài khi video hiện tại kết thúc. Rules giới hạn yêu cầu vào bài có trong hàng chờ của video hiện tại, còn transaction playback đảm bảo chỉ một thiết bị thắng. Không thay Rules bằng quyền ghi chung `auth != null` ở nhánh `rooms`.

Kết quả tìm kiếm được dùng chung qua Realtime Database và lưu tối đa 48 giờ. Nếu dự án đã có Rules riêng, hãy gộp các nhánh cần thiết vào `database.rules.json` trước khi triển khai để giữ lại quyền cho những tính năng khác của dự án.

### 4. Bật Authentication Providers
Trong Firebase Console -> Authentication -> Sign-in method:
- Bật **Google**
- Bật **Anonymous (Khách)**

### 5. Chạy môi trường Development
```bash
npm run dev
```

## License key tạo phòng

Tạo phòng yêu cầu đăng nhập Google và có một license còn hạn. Người tham gia vẫn có thể vào phòng mà không cần license. Mỗi license key chỉ kích hoạt được một lần và có gói 1, 3, 6 hoặc 12 tháng theo tháng lịch UTC kể từ lúc kích hoạt. Ngày kích hoạt được giữ nguyên nếu tháng đích có ngày đó; nếu không, hạn được chốt vào ngày cuối tháng đích (ví dụ 31/01 → 28/02 hoặc 29/02). Một tài khoản chỉ kích hoạt key mới sau khi license hiện tại hết hạn.

### Phát hành key

Trang **Quản lý license** xuất hiện ở sảnh sau khi tài khoản được cấp quyền admin. Để cấp quyền lần đầu, lấy Firebase Auth UID của tài khoản quản trị rồi thêm `licenseAdmins/<UID> = true` trong Realtime Database bằng Firebase Console. Rules không cho client tự cấp quyền này. Đăng nhập lại ứng dụng để tạo key, xem trạng thái, thu hồi hoặc khôi phục key.

Trang admin chỉ hiện key gốc ngay sau khi tạo; lưu hoặc gửi key lúc đó vì không thể khôi phục lại từ bản băm. Thu hồi key đang hoạt động sẽ chặn tạo phòng mới bằng key đó.

Chạy lệnh sau trên máy quản trị để tạo key và JSON chứa các bản ghi đã băm:

```bash
npm run license:generate -- 1:10 3:10 6:10 12:10
```

Mỗi tham số là `số_tháng:số_key`. Công cụ lưu `license-keys-*.json` (đã thêm vào `.gitignore`) và in danh sách key gốc trong terminal. Nhập nội dung JSON vào nhánh `licenseKeys` trong Firebase Realtime Database; gửi từng key gốc cho người nhận và không đưa danh sách đó vào repository. Bản ghi sẽ có dạng `{ "months": 3 }`, đặt dưới khóa SHA-256 của license key.

Người dùng đăng nhập Google, nhập key tại sảnh và chọn **Kích hoạt key**. Firebase Rules giới hạn việc nhận key vào đúng một tài khoản và chỉ cho tạo phòng nếu license của tài khoản đó còn hạn. Sau khi cập nhật Rules, triển khai bằng:

```bash
firebase deploy --only database,firestore,hosting
```

### 6. Build Production
```bash
npm run build
```

---

## Tiến độ cập nhật (19/11/2026)

- Tối ưu giao diện mobile cho danh sách chờ và tìm kiếm bài hát: tăng khả năng đọc, tránh tràn tiêu đề, thu gọn khoảng đệm và làm vùng chạm của các nút rõ ràng hơn.
- Tối ưu điều khiển video trên mobile: sắp xếp các nhóm nút host thành các hàng riêng, tăng vùng chạm để thao tác phát, tạm dừng và tua thuận tiện hơn.
- Tối ưu Navbar mobile cho member: ẩn nút QR của host, làm rõ mã phòng và tăng vùng chạm cho các nút sao chép, danh sách thành viên, rời phòng và cài đặt.
- Sửa xử lý khi video kết thúc mà hàng chờ trống: lưu vị trí cuối video vào `pausedAt` để player dừng tại khung hình cuối thay vì tua về đầu.
- Bổ sung nút **Đồng bộ host** trong `HostControls`: lấy thời gian thực từ YouTube player của host và cập nhật mốc đồng bộ Firebase để các thiết bị căn theo vị trí host.

### Trạng thái kiểm tra

- `npm run build` đã thành công ở lần chạy trước các cập nhật Navbar và đồng bộ host; Vite có cảnh báo bundle JavaScript lớn hơn 500 kB.
- Project chưa khai báo script `test`, vì vậy chưa có lệnh kiểm thử tự động.
- Cần chạy lại build sau các cập nhật mới nhất.
