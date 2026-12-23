# Bộ Test Case & Báo cáo Kiểm thử (Senior QA) — Hát cùng nhau PWA

**Ngày thực hiện:** 2026-12-23  
**Công cụ kiểm thử:** `node --test` (unit tests), `vite build` (production build), Chrome DevTools (kiểm thử thực tế UI/UX trên `http://localhost:5173`).  
**Tổng hợp kết quả automated tests:** **38/38 PASS** (`0 fail`, `0 skipped`).

---

## 1. Bảng Test Case toàn bộ chức năng

### A. Xác thực & Modal đăng nhập (`AuthModal`, `AuthContext`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| AUTH-01 | Mở `AuthModal` từ nút **Tạo phòng hát** khi chưa đăng nhập | Hiển thị tiêu đề "Đăng nhập để tạo phòng (Host)", nút Google | PASS | Browser QA |
| AUTH-02 | Mở `AuthModal` từ nút **Đăng nhập Host** và đóng bằng nút `X` | Đóng modal, **không** kích hoạt nhầm luồng tạo/vào phòng | PASS | Đã sửa bug `SyntheticEvent` (xem mục 2) |
| AUTH-03 | Đóng `AuthModal` bằng phím `Escape` | Đóng modal, trả focus về nút kích hoạt | PASS | Browser QA |
| AUTH-04 | Hiển thị cảnh báo khi Firebase chưa cấu hình | Hiển thị icon SVG `AlertTriangle` (không dùng emoji) | PASS | Code review + build |
| AUTH-05 | Đăng nhập Google thực tế để tạo phòng | Xác thực thành công và chuyển vào màn hình tạo phòng | MANUAL | Cần tài khoản Google thực tế |

### B. License & Dùng thử (`src/utils/license.js`, `LicenseContext`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| LIC-01 | Cộng 1 tháng dương lịch theo đúng độ dài tháng | `2025-01-01` → `2025-02-01`, `2025-04-01` → `2025-05-01` | PASS | `license.test.js` |
| LIC-02 | Kích hoạt cuối tháng & năm nhuận | `2025-01-31` + 1 tháng → `2025-02-28`; `2024-01-31` + 1 → `2024-02-29` | PASS | `license.test.js` |
| LIC-03 | Gói dài hạn (6, 12 tháng) qua năm nhuận | Giữ đúng giờ kích hoạt, kẹp ngày cuối tháng hợp lệ | PASS | `license.test.js` |
| LIC-04 | Mã dùng thử 1 ngày | Cộng chính xác `24 * 60 * 60 * 1000` ms | PASS | `license.test.js` |
| LIC-05 | Validate thời hạn license hợp lệ & không hợp lệ | Chấp nhận `1/3/6/12` tháng hoặc `{months: 0, durationDays: 1}`; từ chối `2`, `0`, `""`, `null`, `false`, `null` object | PASS | Đã sửa bug ép kiểu `Number()` (xem mục 2) |
| LIC-06 | Format nhãn thời hạn license | `"1 ngày dùng thử"` / `"6 tháng"` | PASS | `license.test.js` |
| LIC-07 | Chuẩn hóa & băm SHA-256 license key | Không phân biệt hoa/thường/dấu gạch; từ chối chuỗi rỗng | PASS | `license.test.js` |
| LIC-08 | Chọn license đang hoạt động | Bỏ qua license hết hạn hoặc bị thu hồi (`revokedAt`), chọn hạn xa nhất | PASS | `license.test.js` |

### C. Sảnh chờ, Tham gia phòng & Quét QR (`RoomLobby`, `GuestNameDialog`, `roomJoin.js`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| LOB-01 | Hiển thị Lobby trên Desktop (`1920×855`) & Mobile (`375×812`) | Không tràn ngang (`scrollWidth === clientWidth`), tiêu đề `<h1>` có khoảng trắng đúng | PASS | Browser QA + đã sửa dính chữ mobile |
| LOB-02 | Validate nút **Tham gia phòng** | Khóa nút khi thiếu mã phòng hoặc tên khách | PASS | Browser QA |
| LOB-03 | Nhập mã phòng không tồn tại (`ABC`) | Hiện lỗi inline `Phòng "ABC" không tồn tại hoặc đã đóng!` | PASS | Browser QA |
| LOB-04 | Đọc và chuẩn hóa mã phòng 6 ký tự từ chuỗi/URL QR | Chấp nhận mã 6 ký tự hoặc `?room=XXXXXX`; từ chối dữ liệu sai định dạng | PASS | `roomJoin.test.js` |
| LOB-05 | Xác định yêu cầu nhập tên khách (`shouldPromptForGuestName`) | Chỉ hỏi khi là khách/chưa đăng nhập và chưa có tên | PASS | `roomJoin.test.js` |
| LOB-06 | Lấy tên chủ phòng (`getRoomOwnerName`) | Trả về `hostName` đã trim hoặc fallback `"Chủ phòng"` | PASS | `roomJoin.test.js` |
| LOB-07 | `GuestNameDialog` khi mở từ QR | Không hiển thị trước khi mở; autofocus ô tên; disable khi đang tải chủ phòng; giữ tên khi lỗi | PASS | `GuestNameDialog.test.js` |
| LOB-08 | Mở/đóng `QRScannerModal` | Mở dialog quét QR và đóng bằng nút `X` sạch sẽ | PASS | Browser QA |

### D. Phân quyền phòng (`roomRoles.js`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| ROLE-01 | Thành viên được nâng quyền làm host | `isRoomHost` trả về `true` | PASS | `roomRoles.test.js` |
| ROLE-02 | Host chính giữ quyền sau khi thêm co-host | Cả host chính và co-host đều `isRoomHost = true` | PASS | `roomRoles.test.js` |
| ROLE-03 | Co-host không trở thành chủ phòng (`isRoomOwner`) | `isRoomHost = true`, `isRoomOwner = false` | PASS | `roomRoles.test.js` |
| ROLE-04 | Gỡ quyền co-host | Co-host mất quyền, host chính giữ nguyên | PASS | `roomRoles.test.js` |
| ROLE-05 | Người tạo phòng khi dữ liệu đang tải | Vẫn là host khi `createdRoomId === currentRoomId` | PASS | `roomRoles.test.js` |
| ROLE-06 | User đăng nhập nhưng chưa vào phòng | `isRoomHost = false` | PASS | `roomRoles.test.js` |

### E. Hàng chờ (`roomQueue.js`, `QueueList.jsx`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| QUE-01 | Hằng số giới hạn hàng chờ | `DEFAULT_MEMBER_QUEUE_LIMIT = 1`, `MAX_MEMBER_QUEUE_LIMIT = 20` | PASS | `roomQueue.test.js` |
| QUE-02 | Dữ liệu phòng trống / `null` / `undefined` | Trả về `[]` không lỗi | PASS | `roomQueue.test.js` |
| QUE-03 | Gộp `queue` (legacy) và `memberQueue` theo `order` | Sắp xếp tăng dần theo `order`, gán đúng `dbPath`, `queueSource`, `queueOwnerUid` | PASS | `roomQueue.test.js` |
| QUE-04 | Lọc bản ghi thiếu `videoId` hoặc thiếu `order` | Loại bỏ entry lỗi, giữ entry hợp lệ | PASS | `roomQueue.test.js` |
| QUE-05 | Giới hạn số bài của khách (`1/1`) | Thêm 1 bài thành công; các nút thêm bài khác bị disable và hiện thông báo giới hạn | PASS | Browser QA |
| QUE-06 | Nút sắp xếp lên/xuống & kéo thả cho Host | Hiển thị nút `ChevronUp`/`ChevronDown` và tay nắm `GripVertical` kích thước `h-11 w-8` | PASS | Code review + build |

### F. Tìm kiếm bài hát, Dán link & Yêu thích (`SongSearch.jsx`, `youtube.js`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| SRCH-01 | Tìm kiếm từ bài hát gợi ý | Đổ từ khóa vào ô tìm kiếm, trả về 14 kết quả YouTube Karaoke | PASS | Browser QA |
| SRCH-02 | Thêm/xóa bài hát ở tab Yêu thích | Bộ đếm cập nhật `0 → 1 → 0`, đồng bộ danh sách | PASS | Browser QA |
| SRCH-03 | Dán link YouTube hợp lệ | Trích xuất video ID, lấy metadata oEmbed/API thành công | PASS | Browser QA |
| SRCH-04 | Form field attributes & layout thanh tìm kiếm | Có `id`/`name`, nút micro & submit đạt `44×44px` không đè chữ | PASS | Browser QA + đã sửa |
| SRCH-05 | Bảo mật & kiểm tra chặt `extractYouTubeId` | Chặn domain giả mạo (`notyoutube.com`), chặn ID ngắn/sai ký tự | PASS | Đã sửa bug trong `youtube.js` |

### G. Đồng bộ phát nhạc (`playbackSync.js`, `KaraokePlayer.jsx`, `HostControls.jsx`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| SYNC-01 | Lấy vị trí xa nhất còn mới giữa host và các thành viên | Chọn đúng vị trí lớn nhất và cộng bù thời gian trôi | PASS | `playbackSync.test.js` |
| SYNC-02 | Không tua ngược thiết bị đang đi trước anchor | Giữ nguyên `currentTime` nếu lớn hơn anchor | PASS | `playbackSync.test.js` |
| SYNC-03 | Bỏ qua vị trí cũ (stale), khác video hoặc khác `seekTrigger` | Không bị kéo sai theo dữ liệu lỗi thời | PASS | `playbackSync.test.js` |
| SYNC-04 | `peerPositions` là `null` | Không throw `TypeError`, trả về anchor/local an toàn | PASS | Đã sửa bug (xem mục 2) |
| SYNC-05 | `currentTime` âm & timestamp tương lai quá xa | Kẹp `currentTime >= 0`, bỏ qua timestamp lệch tương lai > 2s | PASS | `playbackSync.test.js` |

### H. Tiện ích hệ thống (`clipboard.js`, `wakeLock.js`, `Navbar.jsx`)
| ID | Kịch bản kiểm thử | Kết quả mong đợi | Trạng thái | Ghi chú / Nguồn kiểm thử |
|---|---|---|---|---|
| UTIL-01 | Sao chép link qua Clipboard API | Gọi `writeText` và trả về `true` | PASS | `clipboard.test.js` |
| UTIL-02 | Fallback copy qua `textarea` + `execCommand` | Hoạt động khi Clipboard API bị từ chối | PASS | `clipboard.test.js` |
| UTIL-03 | Báo lỗi khi không hỗ trợ phương thức copy nào | Trả về `false` an toàn | PASS | `clipboard.test.js` |
| UTIL-04 | `requestWakeLock` khi trình duyệt không hỗ trợ | Trả về `false` không lỗi | PASS | `wakeLock.test.js` |
| UTIL-05 | Gọi `requestWakeLock` nhiều lần & `releaseWakeLock` | Không rò rỉ duplicate `visibilitychange` listener, release sạch | PASS | Đã sửa bug (xem mục 2) |
| UTIL-06 | Dropdown Thành viên & Tài khoản trên `Navbar` | Đóng khi click ngoài hoặc nhấn `Escape`, trả focus đúng nút mở | PASS | Đã sửa + Browser QA |

---

## 2. Danh sách lỗi phát hiện & đã tự động sửa

| # | Tệp | Mức độ | Mô tả lỗi | Cách đã sửa |
|---|---|---|---|---|
| 1 | `src/utils/playbackSync.js` | **Cao** | `Object.values(peerPositions)` bị crash `TypeError` nếu `peerPositions` là `null` (trường hợp Firebase RTDB không có node `members`). | Đổi thành `Object.values(peerPositions || {})` và thêm unit test. |
| 2 | `src/utils/license.js` | **Trung bình** | `isValidLicenseDuration` dùng `Number(license?.months) === 0`, nên chấp nhận nhầm `months: ""`, `null`, hoặc `false` khi `durationDays: 1`. | Kiểm tra tường minh `months` không phải `undefined`, `null`, `""`, hay `boolean` trước khi kiểm tra gói; bổ sung unit test. |
| 3 | `src/utils/youtube.js` | **Cao** | `extractYouTubeId` dùng `hostname.includes("youtube.com")` (khớp cả domain giả mạo như `notyoutube.com`) và `substring(0, 11)` không kiểm tra định dạng ID `/^[a-zA-Z0-9_-]{11}$/` cho link ngắn `/shorts/abc`, `youtu.be/abc`. | Siết chặt kiểm tra hostname chính xác (`isYouTubeHostname`, `isYouTuBeHostname`) và xác thực chặt ID bằng `YOUTUBE_ID_PATTERN`. |
| 4 | `src/utils/wakeLock.js` | **Trung bình** | `requestWakeLock()` thêm listener `visibilitychange` mỗi lần gọi mà không gỡ listener cũ, gây rò rỉ bộ nhớ và gọi `wakeLock.request()` trùng lặp khi chuyển phòng/tab. | Gỡ listener cũ và release lock trước khi đăng ký lại; thêm `wakeLock.test.js` kiểm chứng. |
| 5 | `src/components/shared/AuthModal.jsx` & `src/App.jsx` | **Cao** | *(Từ đợt QA trước)* Nút đóng `X` truyền `SyntheticEvent` vào `onClose(googleLoginSucceeded)` khiến luồng sau đăng nhập tưởng nhầm thành công. | Đổi thành `onClick={() => onClose(false)}` và kiểm tra `googleLoginSucceeded === true`. |
| 6 | `src/screens/lobby/components/RoomLobby.jsx` | **Nhẹ** | *(Từ đợt Browser QA)* Mất khoảng trắng giữa 2 câu ở `<h1>` trên màn hình mobile `375px`. | Thêm `{" "}` trước `<br className="hidden sm:block" />`. |
| 7 | `src/screens/room/components/SongSearch.jsx` | **Nhẹ** | *(Từ đợt Browser QA)* Thiếu thuộc tính `id`/`name` trên ô tìm kiếm và ô dán link YouTube. | Bổ sung `id`/`name` (`song-search-input`, `youtube-url-input`). |

---

## 3. Lưu ý kiểm thử thủ công bổ sung (Manual QA)
- Đăng nhập **Google OAuth** thực tế bằng tài khoản có **license còn hạn** để kiểm tra trực tiếp luồng Host tạo phòng, nút Phát/Tạm dừng/Tua/Đồng bộ tất cả, chỉnh giới hạn hàng chờ, thêm/gỡ co-host, tắt video/âm lượng thành viên và giải tán phòng.
- Kiểm thử **đồng bộ đa thiết bị** thực tế giữa 1 máy tính (Host) và 2 điện thoại (Member iOS/Android) để xác minh độ trễ seek và Wake Lock thực tế.
