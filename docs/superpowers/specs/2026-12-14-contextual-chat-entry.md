# Hội thoại theo task và gợi ý Chat Now

Nút Hỏi Orbit mở một hội thoại riêng cho mỗi cặp người dùng và task. Lần đầu AI hỏi một câu cụ thể bằng ngôn ngữ giao diện, chỉ dùng thông tin task đã kiểm tra quyền, không ghi dữ liệu và không hiển thị tin người dùng giả. Mở lại hoặc bấm đồng thời không tạo thêm câu chào. Từ chối task không được phép hoặc đã xóa. Bubble thường và Draft with AI giữ nguyên.

POST /api/ai/tasks/:id/conversation nhận locale vi hoặc en, trả conversationId. Lưu liên kết duy nhất theo chủ và task, kiểm tra lại khi chạy. Lỗi mở chat cho phép thử lại.

Dashboard đợi tải chat xong, tạo hội thoại mới đúng phạm vi và gửi đúng một lần cho cả Today’s Focus và Chat Now. Không tự gửi khi đổi tài khoản hoặc rời trang. Giữ nội dung nếu không gửi được.

Chat Now hiển thị tối đa ba gợi ý có nhãn ngắn và prompt riêng. Dùng số việc đang mở quá hạn, đến hạn ngày mai theo múi giờ, chưa có hạn và đang làm chưa cập nhật bảy ngày. Ưu tiên dự án đang chọn, hỗ trợ lúc chưa có việc, đầu và cuối tuần và một câu khám phá. Không nút làm mới, không gọi AI khi tải trang, không thêm biến môi trường.
