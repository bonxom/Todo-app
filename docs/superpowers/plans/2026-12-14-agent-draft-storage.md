# Kế hoạch triển khai AgentDraft cho Orbit

[Đặc tả và tiêu chí A1–A6](../specs/2026-12-14-agent-draft-storage.md) · [Page Context](../specs/2026-12-13-agent-page-context.md) · [Quy trình repo](../../workflow.md)

**Trạng thái hiện tại** — Chỉ lập kế hoạch. Mọi mục dưới đây là công việc tương lai. Nhánh tài liệu không thay đổi ứng dụng, không tạo collection, không chạy migration hay kiểm thử ứng dụng.

## Thứ tự và ranh giới

P1 gồm bước 1–7. Bước 8 thuộc P2 và có thể phát hành sau. Chỉ bật ghi ref khi mọi instance backend đọc được cả dữ liệu cũ lẫn ref. Mỗi bước bắt đầu bằng test thất bại đúng lý do, sau đó mới sửa production code, chạy lại test tập trung và rà soát diff. Tên file chưa có trên main là vị trí đề xuất.

### 1. Khóa hợp đồng và dựng ca hồi quy — A1, A2, A5

- [ ] Đo baseline bằng một chuỗi Markdown có marker riêng trong fixture, dùng provider giả lập trả lời ngắn. Kiểm tra raw MongoDB ở `ChatTurn.pageContext`, `messages[].tool_calls[].function.arguments`, `finalResult`, `ChatTurnEvent.payload` và snapshot trả về. Đo riêng kích thước BSON và số bản sao marker, không dùng dữ liệu tài khoản thật.
- [ ] Thêm test vào `backend/validations/pageContext.test.ts`, `backend/services/test/personalSkillsRuntime.test.ts`, `backend/services/test/chatStreamingLifecycle.integration.test.ts` và `frontend/e2e/bubble-skill.spec.ts`. Ghi nhận RED cho ref-only, replay đúng snapshot, phản hồi đến muộn và mất phản hồi sau save.
- [ ] Chốt wire format với các fixture riêng cho skill inline cũ, skill ref mới, chat thuần không có UUID editor và client cũ đọc stream mới. Ref thiếu cặp ID/revision, số âm, cả inline và ref, field ngoài schema phải bị từ chối. Chạy lại ca task/project/calendar hiện có.
- [ ] Chốt với chủ sản phẩm thời hạn giữ, hạn mức, lời cảnh báo trước khi dọn và cách bật compatibility trong rolling deploy. Chưa bật dọn thật khi các giá trị còn là đề xuất.

### 2. Lớp dữ liệu và quyền sở hữu — A1, A3, A4

- [ ] Tạo `backend/models/AgentDraft.ts`, `AgentDraftRevision.ts`, `backend/types/IAgentDraft.ts`, `backend/repositories/agentDraftRepository.ts`, `backend/services/agentDraftService.ts` và schema trong `backend/validations/agentDraftValidation.ts`. Tách nội dung khỏi metadata. Khai báo unique index theo spec và index phục vụ cleanup.
- [ ] Tạo test `backend/repositories/test/agentDraftRepository.integration.test.ts` với helper `backend/test/helpers/chatMongo.ts` trên replica set dùng riêng cho test. Kiểm tra UUID trùng, hai chủ khác nhau, cập nhật song song cùng head, retry transaction và rollback giữa insert revision với cập nhật head.
- [ ] Thực hiện append trong cùng session với compare-and-set trên chủ, trạng thái và head. Ràng buộc requestId với fingerprint của yêu cầu. Lưu biên nhận cả thao tác no-op để retry sau khi head đổi vẫn trả đúng ref cũ. Không chứa Markdown trong biên nhận. Hash trùng phải so sánh trường thật.
- [ ] Kiểm tra 10 lần A chỉ tạo một revision, A → B → A có ba mốc, whitespace Markdown và enabled được bảo toàn. Revision bất biến và không có API sửa nội dung cũ tại chỗ.

**Điểm kiểm tra** — Test DB chứng minh một giao dịch thất bại không để lại head thiếu snapshot. Không tính suite bị skip là đã kiểm chứng.

### 3. Admission, checkpoint và retry — A1, A2, A5

- [ ] Mở rộng `backend/validations/{pageContext,chatStreamValidation}.ts`, `backend/types/{IChatTurn,IAgent}.ts` và `backend/models/ChatTurn.ts`. Phân biệt kiểu ref bền vững với kiểu đã resolve chỉ sống trong lượt chạy. Giữ parser legacy.
- [ ] Nối `backend/controllers/chatStreamController.ts`, `backend/services/conversationService.ts` và `backend/repositories/chatTurnRepository.ts`. Kiểm tra replay request trước validation head cho lượt mới. Ghim snapshot trong transaction claim, kiểm tra quyền cả khi retry. Kiểm tra nhánh retry xóa turn và event cũ không làm mất revision cần đọc.
- [ ] Trong `backend/services/{conversationTurnService,agentService}.ts`, resolve ref theo user và revision chính xác trước provider. Lỗi resolve phải dừng rõ ràng, không tự lấy head. Giữ giới hạn tool khi soạn và kiểm tra execution token.
- [ ] Tại ranh giới checkpoint, tạo bản sao messages đã rút gọn trước khi ghi. Dùng `backend/utils/agentMessages.ts` để xử lý lịch sử, giữ định danh và thứ tự call/result. Test ngay checkpoint trước khi tool chạy, tool sai JSON, nhiều call cùng lượt, ngắt stream và các vòng provider tiếp theo. Không làm mất arguments cần thiết của tool khác.
- [ ] Test actor khác không đọc được ref, user sửa C trong lúc retry, turn cũ không có trường mới và context ngoài skill. Tách test của fallback cũ khỏi đường ghi ref.

### 4. Hoàn tất lượt, sự kiện và lịch sử — A1–A5

- [ ] Mở rộng `backend/types/IChatStream.ts`. Chuyển đề xuất đã validate từ `conversationTurnService.ts` sang bước finish nội bộ. Không chuyền nội dung vào payload public bền vững.
- [ ] Trong `backend/repositories/chatStreamRepository.ts`, dùng transaction kết thúc hiện có cho append, CAS head, terminal event và finalResult. Lưu ref cho cả nhánh reply blocks và text. Kiểm tra race với cancel, worker mất token, timeout, duplicate finish và hai tab. Nếu head đã đổi, tạo bản sao độc lập theo spec.
- [ ] Cập nhật `backend/utils/conversationView.ts`, `backend/services/{conversationService,chatEventStreamService}.ts` và đường lấy snapshot. Kiểm tra cả load lịch sử, reconnect, `turn.finished`, `resultRef` và client cũ. Hydrate cho client legacy ở biên trả dữ liệu, kiểm tra quyền trước khi đọc và dùng cơ chế giới hạn kích thước có sẵn.
- [ ] Đối chiếu raw DB với baseline bước 1 bằng cùng marker. Thử Markdown gần 10.000 ký tự có Unicode, lỗi lần ghi cuối, replay SSE nhiều lần. Mục tiêu là không có marker trong các trường có cấu trúc ngoài revision mới. Báo riêng byte cho snapshot, ref, biên nhận và event.

### 5. HTTP và lưu skill chính thức — A2, A3, A4

- [ ] Thêm route/controller cho draft theo quy ước `backend/routes/skillRoutes.ts`, ghép vào router AI. Kiểm tra auth, no-store, requestId, status và mã lỗi. Không tin userId, target, baseVersion hoặc enabled từ model. Đọc chéo tài khoản phải tương đương ID không tồn tại.
- [ ] Tách phần ghi dùng chung của `backend/repositories/userSkillRepository.ts` và `backend/services/personalSkillService.ts` để nhận Mongo session từ thao tác publish. Giữ nguyên đường CRUD hiện tại. Kiểm tra cả tạo mới, quota 50, bản tắt, target bị xóa và 409 version.
- [ ] Thêm `backend/services/test/agentDraft.integration.test.ts`. Mô phỏng commit thành công nhưng mất response, hai lần bấm lưu, lỗi sau tăng quota và race save/discard. Xác minh chỉ có một skill, quota đúng, không ghi đè bản đã thay đổi và retry trả cùng biên nhận.

### 6. Editor, bubble và thẻ chat — A2, A3, A5

- [ ] Mở rộng `frontend/src/shared/types/domain.ts`, thêm `shared/services/agentDraftService.ts` dưới `frontend/src` và query keys theo session. Chỉ cache snapshot theo chủ, draftId và revision. Hủy request và bỏ dữ liệu cũ khi đổi tài khoản.
- [ ] Nối `frontend/src/features/agent/pageContext.ts`, `features/tasks/hooks/useConversationChat.ts` và `shared/services/chatStreamService.ts`. Chụp form khi gửi, ghi snapshot nếu cần, kiểm tra lại binding sau await. Khi lỗi giữ tin nhắn, không gửi lượt thiếu context. Retry dùng đúng ref và requestId ban đầu.
- [ ] Theo ref qua `chatStreamReducer.ts`, `useChatRunStream.ts`, `useConversationSession.ts` và `shared/services/replyService.ts`. Không tự áp dụng khi replay hoặc chuyển session. Thẻ lịch sử resolve khi cần. Hỗ trợ action chọn thẻ để sửa tiếp, mở bản sao và trạng thái hết hạn.
- [ ] Cập nhật `features/agent/skills/{SkillDraftCard,SkillAuthoringControls}.tsx`, `features/v2/pages/SkillEditorPage.tsx` và locale EN/VI. Giữ Undo, diff, guard rời trang, explicit save và form tắt. Không để router state chứa Markdown. Giữ editor thủ công hoạt động nếu chưa tạo draft.
- [ ] Kiểm tra Playwright desktop/mobile ở hai ngôn ngữ. Gửi A, nhận B, sửa C khi đang chờ, mở lại B, retry A, lưu C, đổi account giữa lúc tải, mở thẻ hết hạn. Kiểm tra cả API thật trên DB test với provider giả lập và bộ fixture độc lập. Phân biệt kết quả hai bộ.

### 7. Dọn dữ liệu và rollout P1 — A4, A5

- [ ] Thêm lệnh cleanup theo lô có dry run, tham khảo `backend/services/attachmentService.ts`. Không dùng TTL của turn để xóa draft. Kiểm tra lại hạn, trạng thái và lượt đang chạy trong transaction. Test clock giả, chạy lặp, hai worker, crash giữa lô, xóa tài khoản và bản đã publish.
- [ ] Cập nhật `docs/ai/personal-skills.md` và `docs/agent-chat-architecture.md` khi triển khai. Ghi rõ thời hạn, dữ liệu còn trong transcript, cách tắt writer, dừng cleanup và đọc cả hai định dạng khi rollback.
- [ ] Triển khai reader trước, kiểm chứng mixed-version, bật writer theo nhóm nhỏ rồi client. Theo dõi lỗi resolve, xung đột và dung lượng so baseline. Nếu mất ref hoặc có sai quyền, ngừng ghi, dừng dọn, giữ reader và điều tra. Không xóa dữ liệu cũ trong đợt này.

### 8. P2 riêng — A6

- [ ] Sau khi P1 được nghiệm thu, bổ sung listing có cursor, UI trong `SkillsPage.tsx`, mở lại draft theo ID và lịch sử theo revision. Kiểm tra phân trang ổn định, đổi tài khoản và cảnh báo sắp hết hạn.
- [ ] Thêm autosave khoảng 2 giây với fake timer, coalescing, một request mỗi editor, flush trước send/save, trạng thái offline và guard rời trang. Không tự lưu form trắng lúc mount hoặc tạo thêm request khi chỉ hydrate.
- [ ] Kiểm tra hai thiết bị, 409, restore bằng append và thao tác gõ trong lúc lưu. Chỉ bật sau khi xác định giới hạn dung lượng và chính sách giữ các mốc autosave có tham chiếu.

## Lệnh xác minh dành cho giai đoạn triển khai

Các lệnh dưới đây chưa chạy trong nhánh tài liệu. Thực thi từ thư mục package tương ứng. Dùng pnpm theo package.json. Cấu hình `CHAT_TEST_MONGO_URI` trỏ tới replica set dùng riêng cho test. Không dùng DB thật của người dùng.

**Backend**

```bash
pnpm exec vitest run validations/pageContext.test.ts services/test/personalSkillsRuntime.test.ts
pnpm exec vitest run repositories/test/agentDraftRepository.integration.test.ts services/test/agentDraft.integration.test.ts services/test/chatStreamingLifecycle.integration.test.ts services/test/chatStreamingHttp.integration.test.ts services/test/personalSkills.integration.test.ts
pnpm test
pnpm run lint
pnpm run format:check
pnpm run build
```

**Frontend**

```bash
pnpm exec vitest run src/features/tasks/hooks/test/chatStreamReducer.test.ts
pnpm test
pnpm run test:e2e bubble-skill page-context v2-chat-two-modes v2-skill-editor
pnpm run lint
pnpm run format:check
pnpm run build
```

Bổ sung lệnh chạy harness API thật vào kế hoạch khi tạo harness ở bước 6. Báo số test chạy, skip, lỗi, các flow Playwright đã quan sát, kết quả so sánh dung lượng A1 và phần chưa xác minh. Không kết luận pass toàn bộ nếu thiếu DB hoặc browser.
