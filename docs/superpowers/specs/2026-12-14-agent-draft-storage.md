# AgentDraft — lưu bản nháp skill theo phiên bản

**Trạng thái** — Đề xuất để review sau [PR #63](https://github.com/bonxom/Todo-app/pull/63), dựa trên `main@3846a22`. Chưa triển khai. [Kế hoạch](../plans/2026-12-14-agent-draft-storage.md).

## 1. Hành vi người dùng cần giữ

Khi người dùng nhờ Orbit sửa một skill, họ có thể mở lại đúng nội dung từng đề xuất trong chat. Một câu trả lời đến muộn không được xóa phần vừa gõ. Chỉ thao tác **Lưu kỹ năng** mới tạo hoặc cập nhật `UserSkill`. Draft không xuất hiện trong `list_skills`, không cấp quyền cho agent và không trừ quota skill.

Ví dụ với một skill đang tắt ở phiên bản 7, người dùng gửi nội dung A, agent đề xuất B, sau đó người dùng sửa thành C. Thẻ chat cũ luôn mở B. Retry lượt gốc luôn đọc A. Lưu C phải kiểm tra phiên bản 7 và giữ trạng thái tắt trừ khi người dùng đã thay đổi nó. Nếu server đã có phiên bản 8, giữ C trong editor và báo xung đột.

### Phạm vi

| Giai đoạn | Phần người dùng nhận được | Giới hạn |
| --- | --- | --- |
| P1 — lưu trữ và replay | Snapshot khi gửi, đề xuất AI, mở lại từ chat, chống ghi đè, lưu chính thức, dọn dữ liệu | Chưa tự lưu thao tác gõ. Giữ cảnh báo rời trang và Undo hiện có. |
| P2 — tiếp tục soạn | Autosave, danh sách draft, lịch sử và khôi phục trên thiết bị khác | Hoạt động mặc định cùng P1. Không đồng bộ gõ phím thời gian thực. |

Chỉ hỗ trợ `kind: "skill"`. Giữ nguyên ID task, ID project và khoảng ngày calendar trong [Page Context](2026-12-13-agent-page-context.md). Không thêm chat, agent hoặc bộ lưu trữ mới cho các trang này. Không tự chuyển đổi dữ liệu cũ khi deploy.

## 2. Vấn đề trên main

[Skill Authoring](2026-12-13-bubble-skill-authoring.md) gửi toàn bộ form trong `ChatTurn.pageContext`. Kết quả có thể lặp lại trong `finalResult.skillDraft`, payload `turn.finished` của `ChatTurnEvent` và arguments của `propose_skill` trong `ChatTurn.messages` khi checkpoint. Gỡ chip chỉ dừng đính kèm ở lượt sau. Đổi riêng trường `pageContext` vẫn để lại các bản sao khác.

Tách **nội dung bất biến**, **con trỏ bản hiện hành** và **tham chiếu từ lượt chat**. Chỉ lưu trong RAM sẽ mất khả năng replay sau khi restart. Lưu một bản mới nhất duy nhất sẽ làm thẻ cũ hiển thị sai. Không dùng hash làm khóa cấp quyền hoặc chia sẻ nội dung giữa các tài khoản.

## 3. Mô hình dữ liệu đề xuất

| Đối tượng | Trường và ràng buộc |
| --- | --- |
| `AgentDraft` | UUID, `userId`, `kind`, `status: draft / saved / discarded`, `headRevision`, `targetSkillId?`, `baseVersion?`, `createdAt`, `updatedAt`, `expiresAt`, biên nhận lưu nếu có. Không chứa Markdown. Index danh sách theo chủ, trạng thái, thời điểm và ID. |
| `AgentDraftRevision` | `userId, draftId, revision` duy nhất, số nguyên dương tăng dần. Mỗi dòng chứa đúng một snapshot, hash, nguồn editor/agent/restore, thời điểm và khóa thao tác. Index duy nhất trên chủ, draft và khóa thao tác để retry không tạo thêm dòng. |
| `ChatTurn` | Đầu vào skill lưu `{kind, draftId, draftRevision, revision}`. Kết quả thành công lưu `skillDraftRef: {draftId, draftRevision, revision?}`. Các sự kiện bền vững dùng cùng ref. Lượt chat thuần có thể không có đầu vào. |
| `UserSkill` | Tiếp tục là nguồn chính thức. Draft sửa skill giữ cặp ID và phiên bản gốc đã được server kiểm tra. Bản sao mở từ thẻ lịch sử không mang theo đích ghi. |

Ba giá trị cần phân biệt rõ.

- `revision` trong Page Context là UUID dùng một lần của giao diện. Dùng để đối chiếu phản hồi với form đã gửi. Không dùng làm số phiên bản trong DB.
- `draftRevision` là số snapshot trên từng draft. `expectedHeadRevision` chống cập nhật đồng thời.
- `baseVersion` là phiên bản `UserSkill` ban đầu, chuyển thành `expectedVersion` khi cập nhật chính thức. Không tự nâng sau khi refetch.

Snapshot editor chứa `name, description, instructions, enabled`. Cho phép trường text rỗng khi đang soạn, giữ nguyên khoảng trắng, giới hạn lần lượt 80, 500 và 10.000 ký tự. Đầu ra của model chỉ được gửi ba trường text hợp lệ theo schema hiện tại. Server giữ `enabled` từ bản đầu vào, mặc định bật với skill mới. Không nhận quyền, ID đích, phiên bản hay trạng thái lưu từ model.

Hash SHA-256 trên JSON UTF-8 của mảng cố định gồm kind, ba trường text và enabled. So hash và nội dung với **head cùng draft** sau khi kiểm tra chủ và phiên bản. Gửi lại cùng nội dung trả về head hiện tại. A → B → A là ba mốc có chủ ý. P1 không thêm kho blob để khử trùng giữa các mốc không liên tiếp. Không tạo thêm bản sao nội dung trong metadata, khóa thao tác hoặc log.

## 4. Luồng ghi và đọc P1

### Đính kèm và gửi

1. Mở editor, gõ, mở bubble hoặc gỡ chip chưa phát sinh ghi draft. Khi gửi, chụp form và UUID hiện tại một lần. Nếu form mới hoặc có thay đổi, tạo snapshot theo API bên dưới. Nếu đã có snapshot khớp, dùng lại ref.
2. Gửi ref trong `POST /api/ai/conversations/:conversationId/turns`. Server xác thực chủ của conversation, draft và snapshot, đối chiếu head khi nhận lượt mới. Gắn ref trong transaction claim hiện có. Không lấy nội dung từ ID do model cung cấp.
3. Cùng requestId và cùng tham số trả lại lượt cũ kể cả khi head đã đổi. Khác ref hoặc nội dung là 409. Kiểm tra replay trước kiểm tra head mới. Retry một lượt thất bại đọc đúng snapshot đã ghim, không đổi sang head. Nếu ghi snapshot thành công nhưng gửi lỗi, retry dùng lại ref và khóa thao tác gốc.
4. Chỉ tải nội dung cần cho lượt hiện tại vào bộ nhớ khi dựng request cho provider. Giữ chính sách tool khi soạn skill. Lọc arguments của `propose_skill` trên bản sao ghi checkpoint ngay từ lần ghi đầu tiên, kể cả JSON sai hoặc tool bị từ chối. Giữ ID, tên tool và cặp call/result hợp lệ. Không sửa messages còn dùng trong vòng chạy.
5. Trong chat thuần, yêu cầu tạo skill sinh draft khi có đề xuất hợp lệ. Với yêu cầu sửa tiếp thẻ cũ, client đính kèm ref cụ thể khi người dùng chọn thẻ. Nếu không rõ bản nào, hỏi lại. Không ngầm lấy draft mới nhất toàn tài khoản.

### Kết thúc lượt và xung đột

- Chỉ công bố đề xuất cuối hợp lệ khi turn hoàn thành và không chờ interaction. Kiểm tra execution token, ghi snapshot đầu ra, ref, terminal result và event trong cùng transaction kết thúc. Khóa thao tác dựa trên turn ID. Cancel, timeout, lỗi hoặc worker mất quyền không được đẩy head hay công bố kết quả. Snapshot đầu vào có thể còn để retry.
- Nếu head chưa đổi, tăng revision bằng cập nhật có điều kiện. Nếu thiết bị khác đã sửa hoặc lưu, giữ nguyên bản của họ và lưu đề xuất thành **bản sao độc lập** để xem trong chat, không có UUID tự áp dụng hay đích ghi. Nếu draft bị hủy hoặc hết hạn, bỏ đề xuất, không hồi sinh dữ liệu.
- Nếu chỉ có thay đổi cục bộ chưa gửi, server có thể đã ghi B. Editor giữ C, hiển thị so sánh và chờ người dùng chọn thay thế, tiếp tục từ C hoặc mở B thành bản sao. Không tự gửi C đè B. Chỉ tự áp dụng khi khớp tài khoản, binding, draft và UUID đã gửi, chưa consume, editor không bận. Replay, mở lịch sử hoặc hydrate lại không tự áp dụng lần hai.
- Thẻ chat lấy đúng phiên bản qua endpoint đọc có kiểm tra chủ. Hiển thị trạng thái tải, thử lại và “Bản nháp không còn khả dụng”. Không thay bằng head hoặc mất phần chat còn lại. Khi mở thành skill mới, tạo bản sao khi ghi lần đầu. Không đưa Markdown vào URL, router state hay localStorage.
- Với client cũ, có thể hydrate `skillDraft` vào response lúc đọc hoặc lúc phát SSE theo phiên bản giao thức. Không ghi response đã hydrate trở lại DB. Giới hạn kích thước SSE và cơ chế `resultRef` vẫn áp dụng. Tránh N+1 bằng tải theo nhu cầu hoặc truy vấn theo nhóm ref trong một trang.

## 5. Hợp đồng HTTP đề xuất

Dưới `/api/ai`, dùng auth và `Cache-Control: no-store`. Tên endpoint mới là đề xuất. Tất cả thao tác ghi có `requestId` để chống lặp. Cùng khóa khác payload trả 409. Biên nhận chỉ giữ fingerprint, ref kết quả và trạng thái, kể cả lần ghi không đổi nội dung. Dọn cùng draft. Server suy ra user từ session.

| Phương thức và đường dẫn | Hành vi |
| --- | --- |
| POST `/drafts` | Tạo từ form, có thể kèm cặp targetSkillId/baseVersion. Trả ID và revision 1. Khóa tạo duy nhất theo chủ và requestId. |
| POST `/drafts/:id/revisions` | Nhận expectedHeadRevision và form. Trả ref mới hoặc ref head nếu không đổi. |
| GET `/drafts/:id/revisions/:revision` | Đọc snapshot chính xác và metadata cần cho editor. Chủ khác và ID không có cùng trả 404. |
| POST `/drafts/:id/save` | Lưu head đã chỉ định, kiểm tra expectedHeadRevision, quyền và baseVersion. Trả biên nhận chứa skillId và version. |
| POST `/drafts/:id/discard` | Hủy có điều kiện trên head, chặn lần đọc mới ngay sau commit. Không xóa skill đã lưu. |
| GET `/drafts`, GET `/drafts/:id/revisions` | P2. Danh sách có cursor, metadata gọn, không trả Markdown cho cả danh sách. |

Lưu editor có draft phải flush nội dung hiện tại trước khi save. Trong một transaction, kiểm tra trạng thái, quota khi tạo mới và version khi sửa, ghi `UserSkill`, đổi draft sang saved và ghi biên nhận. Tái sử dụng logic hiện có với cùng session. Retry sau mất phản hồi trả cùng biên nhận và không tăng quota lần hai. Draft cũ đã lưu chỉ mở đọc hoặc sao chép. Editor V2 tạo draft khi lưu lần đầu nếu chưa có snapshot. API CRUD vẫn hỗ trợ client cũ.

Lỗi 400 cho sai cấu trúc, 404 cho thiếu hoặc sai chủ, 409 cho xung đột head/baseVersion/khóa, lỗi quota theo hợp đồng hiện có. Nếu tạo revision thành công nhưng save thất bại, giữ ref đó để thử lại. Chỉ trả 410 khi có thể kiểm chứng draft của chủ đã hết hạn. Không xóa form khi offline hoặc lỗi. Không fallback sang ghi ngoài transaction.

## 6. Vòng đời và P2

- Đề xuất để duyệt trước triển khai: draft chưa lưu hết hạn sau 30 ngày không ghi, draft saved giữ lịch sử 30 ngày sau lưu, discarded ngừng đọc ngay và dọn trong 24 giờ. Hiển thị ngày hết hạn trước khi người dùng dựa vào lịch sử. Không tự áp dụng chính sách này lên dữ liệu trước PR.
- Job dọn theo lô có dry run, kiểm tra lại trạng thái và hạn trong transaction. Không xóa snapshot đang được lượt hoạt động dùng. Claim và cleanup phải cùng ghi có điều kiện trên draft để tránh race. Không TTL riêng từng revision gây mất lịch sử trước hạn. Dọn revision, biên nhận hết hạn và metadata, hỗ trợ retry sau crash. Dọn theo chủ khi xóa tài khoản. Xóa hội thoại không được xóa draft còn dùng nơi khác. Không dùng `ChatTurn.expiresAt` làm hạn draft.
- P2 tự lưu sau khoảng 2 giây không gõ. Chỉ tạo draft sau thay đổi có ý nghĩa. Một request đang chạy mỗi editor, gộp thay đổi mới, bỏ phản hồi cũ, flush trước gửi hoặc lưu. Khi rời trang lúc chưa đồng bộ, giữ cảnh báo. Hiện “Đang lưu nháp”, “Đã lưu nháp”, “Chưa đồng bộ” tách biệt với lưu skill.
- P2 thêm mục Bản nháp ở Skills, mở head trên thiết bị khác, xem trước từng mốc và khôi phục bằng cách tạo revision mới. Khi có 409, giữ bản local để so sánh hoặc tách bản sao. Không dùng last-write-wins. Các lần tự lưu dùng chung thời hạn của draft. Chưa có quota riêng cho dung lượng.

## 7. Nghiệm thu và phát hành

| ID | Tình huống kiểm chứng | Kết quả |
| --- | --- | --- |
| A1 | Gửi A 10 lượt không thay đổi và không có đề xuất mới | Một snapshot A, 10 ref. Không có bản sao trường instructions trong dữ liệu có cấu trúc của turn, checkpoint hoặc event. |
| A2 | A → B → C, reload, replay SSE và retry | Thẻ B vẫn mở B, retry đọc A, C không bị thay thế. Không tạo revision do replay. |
| A3 | Hai tab, đổi tài khoản, hủy lượt, mất mạng sau commit | Không ghi chéo, không nhân đôi skill, không tự áp dụng đề xuất cũ. |
| A4 | Hết hạn, discard, cleanup chạy lại, draft đang được dùng | Không dangling content công khai, không xóa dữ liệu đang dùng, chat vẫn đọc được. |
| A5 | Dữ liệu cũ, mixed client, task/project/calendar và thẻ lớn | Lịch sử cũ đọc được, giới hạn stream giữ nguyên, context khác không đổi. |
| A6 | P2 gõ liên tục, offline, resume và restore | Gộp ghi, báo đúng trạng thái, mở đúng head, khôi phục tạo mốc mới. |

A1 áp dụng cho dữ liệu có cấu trúc do hệ thống ghi. Văn bản do người dùng tự dán hoặc agent trích trong câu trả lời có thể vẫn tồn tại trong transcript. Không hứa xóa toàn bộ nội dung chat khi hủy draft.

Với request inline từ client cũ, chuẩn hóa thành snapshot tại admission và dùng requestId để chống ghi trùng. Không suy đoán hai lượt độc lập dùng chung một draft khi thiếu ID ổn định. Chỉ cam kết A1 cho luồng có draftId.

Phát hành theo thứ tự backend tương thích cả hai định dạng, ghi ref mặc định → client → cleanup. Giữ đọc `skillContext`, `pageContext` inline và `finalResult.skillDraft` cũ. Không backfill tự động. Khi rollback, chọn bản đọc được ref và ngừng cleanup đến khi xác minh dữ liệu. Theo dõi tỷ lệ tái sử dụng head, byte theo loại bản ghi, lỗi resolve, xung đột, độ trễ và số draft dọn được. Không log nội dung.
