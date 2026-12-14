# Triển khai hội thoại theo task và Chat Now

Theo [đặc tả](../specs/2026-12-14-contextual-chat-entry.md).

1. Viết kiểm thử MongoDB cho quyền, bấm đồng thời, thống kê, Playwright cho task và Dashboard tải chậm.
2. Dùng chung giao dịch mở hội thoại trong conversationService. Thêm route, index, lọc lịch sử và giới hạn tool. Mở rộng statRepository và statService.
3. Nối TaskDetailsDialog và luồng Dashboard dùng chung, cập nhật DashboardChatNow và nội dung Anh Việt.
4. Chạy pnpm test, pnpm run lint, pnpm run format:check, pnpm run build ở hai package. Chạy pnpm run test:e2e và testAgentDraftBrowser với MongoDB tạm, API thật và provider mô phỏng.
