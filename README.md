# Việc của tôi · VỪA

App quản lý việc cá nhân (PWA), giao diện theo nhận diện VỪA Coffee & Roastery.

- Trang chủ: lịch tháng có đánh dấu việc, 3 việc sắp tới.
- 4 nhóm: Gia đình, Công việc, Cá nhân, Khác. Mỗi nhóm có thống kê theo mức khẩn và số việc trễ hạn.
- Việc nhỏ bên trong, việc lặp lại, việc trễ hạn tự lùi sang hôm nay.
- Đồng bộ qua Firebase (đăng nhập Google). Cấu hình ở `firebase-config.js`, quy tắc bảo mật ở `firestore.rules`.

## Nhắc việc (bước 3)
- App: nút "Bật nhắc việc trên máy này" (dưới dòng đồng bộ ở Trang chủ) xin quyền thông báo, lưu mã máy vào `users/{uid}/devices`.
- Máy chủ: `.github/workflows/remind.yml` chạy `scripts/remind.mjs` mỗi 5 phút.
  - Việc có giờ: nhắc trước 15 phút (`REMIND_BEFORE_MIN`).
  - 7h sáng: 1 tin tóm tắt việc hôm nay + việc trễ (`MORNING_HOUR`, -1 để tắt).
- Cần secret `FIREBASE_SA` = nội dung file khoá service account của Firebase.
- Log của kho công khai ai cũng xem được: script không in tên việc.
