# Ngữ cảnh tự động và mở đầu soạn kỹ năng

Khi mở bubble, giữ cuộc trò chuyện hiện tại. Trang tự cung cấp chip cho dashboard, dự án, task, lịch có khoảng ngày và editor. Chỉ gửi loại trang, ID hoặc khoảng ngày, UUID và ref cần thiết khi gửi tin. Không gọi model khi chỉ xem trang. Gỡ chip áp dụng cho lần xem hiện tại kể cả đóng mở bubble, thay đổi form hoặc đổi kỳ lịch. Đổi đối tượng hay trang sẽ đăng ký ngữ cảnh mới. Tách việc tạm ẩn hộp thoại task khi mở chat khỏi việc có chip.

Draft with AI chủ động gắn lại skill, ghi snapshot kể cả form trắng, rồi mở hội thoại riêng của draft. Backend kiểm tra chủ, trạng thái và head. Lần đầu tạo liên kết, hội thoại và lượt mở đầu trong cùng giao dịch. Chỉ worker của lượt mới gọi model. Lần sau mở lại, kể cả sau khi sửa draft. Chỉ hiện lời mở đầu của trợ lý, không hiện tin nhắn giả của người dùng. Model hỏi một câu theo ngôn ngữ giao diện và nội dung còn thiếu, có thể gợi ý câu trả lời. Lượt này không được thay đổi skill hoặc dữ liệu workspace. Tiếp tục dùng cơ chế retry và lưu rõ ràng hiện có.

Không thêm cờ môi trường. Khi có lỗi giữ form và cho phép thử lại. Phản hồi sau khi đổi tài khoản hoặc đổi editor không được chuyển chat.
