# Ngữ cảnh tự động và mở đầu soạn kỹ năng

Khi mở bubble, giữ cuộc trò chuyện hiện tại. Bubble tự gửi ngữ cảnh dashboard, dự án, task, kỳ lịch hoặc bản nháp skill cùng tin nhắn. Không hiển thị chip, nút gỡ hoặc đính kèm. Đổi trang hoặc kỳ lịch cập nhật ngữ cảnh. Tin nhắn mới ở chat toàn màn hình không gửi ngữ cảnh trang. Đóng bubble để quay lại task hoặc editor. Chỉ gửi loại trang, ID hoặc khoảng ngày, UUID và ref cần thiết. Không gọi model khi chỉ xem trang. Editor thông báo Orbit có thể đọc bản nháp chưa lưu.

Draft with AI ghi snapshot kể cả form trắng, rồi mở hội thoại riêng của draft. Backend kiểm tra chủ, trạng thái và head. Lần đầu tạo liên kết, hội thoại và lượt mở đầu trong cùng giao dịch. Chỉ worker của lượt mới gọi model. Lần sau mở lại, kể cả sau khi sửa draft. Chỉ hiện lời mở đầu của trợ lý, không hiện tin nhắn giả của người dùng. Model hỏi một câu theo ngôn ngữ giao diện và nội dung còn thiếu, có thể gợi ý câu trả lời. Lượt này không được thay đổi skill hoặc dữ liệu workspace. Tiếp tục dùng cơ chế retry và lưu rõ ràng hiện có.

Không thêm cờ môi trường. Khi có lỗi giữ form và cho phép thử lại. Phản hồi sau khi đổi tài khoản hoặc đổi editor không được chuyển chat.
