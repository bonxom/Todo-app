# Triển khai ngữ cảnh tự động và mở đầu soạn skill

1. Viết ca thất bại cho dashboard, gỡ chip, đổi kỳ, gửi ref, backend mở đầu và mở lại cùng draft.
2. Mở rộng schema dashboard và vòng đời binding. Tách điều khiển hộp thoại task. Giữ khả năng đính kèm lại và cập nhật nhãn Anh, Việt.
3. Thêm POST /api/ai/drafts/:id/conversation với expectedHeadRevision và locale. Giao dịch khóa draft theo chủ, tạo hội thoại và claim lượt nội bộ. Giới hạn tool, lọc lịch sử và pending, giữ mục đích khi retry.
4. Nối editor với API, kiểm tra session và binding sau await, mở session hiện có. Giữ luồng bubble bình thường.
5. Chạy Vitest, MongoDB replica set tạm, Playwright fixture và API thật với provider mô phỏng, lint, format và build ở cả hai package.
