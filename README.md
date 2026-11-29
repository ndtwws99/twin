# Twin — Mạng xã hội cho GitHub Pages (Firebase + Cloudinary)

## Cấu trúc thư mục
- `index.html` — Bảng tin chính (Stories, đăng bài, 6 cảm xúc, bình luận, Twin Chat nổi)
- `login.html` — Đăng nhập & Đăng ký bằng Email/Mật khẩu hoặc **Google**
- `messages.html` — Trang tin nhắn **Twin Chat** toàn màn hình (nhắn tin thời gian thực, gửi ảnh qua Cloudinary, hỗ trợ mở trực tiếp qua `?uid=...`)
- `profile.html` — Trang cá nhân (đổi ảnh đại diện, ảnh bìa, tiểu sử, xem người khác qua `?uid=...`)
- `friends.html` — Lời mời kết bạn, danh sách bạn bè & gợi ý kết bạn
- `groups.html` — Tạo nhóm, tham gia/rời nhóm và đăng bài trong nhóm
- `pages.html` — Tạo Trang (Pages) và theo dõi Trang
- `saved.html` — Bài viết đã lưu
- `404.html` — Trang báo lỗi 404 tự động của GitHub Pages
- `assets/css/twin.css` — Giao diện chung (Light/Dark mode, Responsive PC & Mobile)
- `assets/js/config.js` — Cấu hình tập trung Firebase & Cloudinary
- `assets/js/firebase-service.js` — Kết nối Firebase Auth (Email & Google), Firestore & Cloudinary Upload API
- `assets/js/layout.js` — Header, Thông báo realtime, Twin Chat nổi & Footer dùng chung cho mọi trang
- `assets/js/post-ui.js` — Thành phần hiển thị bài viết dùng chung
- `firestore.rules` — Quy tắc bảo mật mẫu cho Cloud Firestore

## Cách triển khai lên GitHub Pages
1. Mở `assets/js/config.js` và điền `firebaseConfig` cùng `cloudinaryConfig` (chế độ **Unsigned Upload Preset**).
2. Trên **Firebase Console**:
   - Vào **Authentication → Sign-in method** → bật **Email/Password** và **Google**.
   - Vào **Authentication → Settings → Authorized domains** → thêm tên miền GitHub Pages của bạn (ví dụ: `username.github.io`) để đăng nhập Google hoạt động.
   - Tạo **Cloud Firestore** và dán nội dung từ `firestore.rules` vào tab **Rules**.
3. Đẩy toàn bộ thư mục lên repository GitHub và bật **Settings → Pages → Deploy from branch (main / root)**.

## Cập nhật: đăng ngắn + giao diện Android 17
- Chỉ còn 3 kiểu đăng: **Video**, **Tin chữ** (≤ 280 ký tự, nền màu tùy chọn), **Tin ảnh** (1 ảnh + chú thích ≤ 160 ký tự). Bài mới lưu thêm trường `kind` (`video` | `text` | `photo`) và `textBg`.
- Bài cũ vẫn hiển thị bình thường: kiểu được suy ra từ nội dung (có video → video, có ảnh → ảnh, còn lại → chữ).
- `assets/css/android17.css`: lớp giao diện Material 3 Expressive (màu tonal, bo lớn, nút co góc khi nhấn, thanh trên/dưới kính mờ). Nạp sau `twin.css`; xóa dòng `<link>` là quay về giao diện cũ.
- `assets/js/short-feed.js`: thanh chọn kiểu đăng, bộ đếm ký tự, chọn nền cho tin chữ.
