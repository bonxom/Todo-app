# Bàn giao Agent workspace actions — 2026-11-29

## Trạng thái khi dừng

User yêu cầu **dừng an toàn và để agent khác tiếp tục**. Không tiếp tục implementation trong lượt bàn giao này. Phần chính đã triển khai, các lượt kiểm tra cuối được ghi bên dưới; chưa chốt delivery cuối hoặc commit.

- Repo: `/home/bonxom/Code/TodoApp`.
- Nhánh: `chore/a2ui-milestone-3-review`, upstream cùng tên.
- HEAD vẫn là `af7368a6b11427b1287028816082e9b7e68b1a71`.
- **Toàn bộ thay đổi của đợt này còn trong working tree, gồm file mới untracked. Chưa commit/push/merge/stash. Không reset hoặc clean chúng.**
- Spec/plan cũ của Milestone 3 không bị sửa. Đừng triển khai lại plan 2026-11-28 hoặc đợt Milestone 3 đã hoàn tất trước HEAD này.
- Các worker đã hoàn tất hoặc bị interrupt; không còn worker implementation chạy.
- Test fixtures do root tạo đã được dừng. Seed shutdown đã thoát 0 và dọn database tạm. Không dừng MongoDB test có sẵn ở 27034, backend/frontend thường dùng ở 4000/5000, hoặc service của user.

## Yêu cầu đã chốt với user

1. Cả **Auto và Ask** đều `grill_user` khi thiếu quyết định quan trọng.
2. Đủ rõ: **Auto thực hiện luôn**, kể cả workflow nhiều bước; **Ask đưa một preview chỉnh được và chờ Apply**.
3. Đọc/tìm kiếm trả kết quả ngay, không cần duyệt.
4. User tự bấm action/Apply là xác nhận, không thêm vòng Ask nữa.
5. Project/Category cần CRUD đầy đủ, thao tác hàng loạt và workflow kết hợp task/project/category.
6. **Sửa hướng thiết kế quan trọng:** user đã bác bỏ bảng kết quả UI cố định. **Bỏ hẳn form/bảng lọc trong ảnh; không thay bằng grid/table UI mới.** Agent dùng text/bảng Markdown cho kết quả đọc. UI mới chỉ phục vụ preview thay đổi hoặc contextual actions hữu ích.

Nguồn chính: [spec mới](../specs/2026-11-29-agent-workspace-actions.md), [plan mới](../plans/2026-11-29-agent-workspace-actions.md). Cả hai được tạo trước code trong đợt này và đã cập nhật theo việc user bác bỏ result grid. Checkbox trong plan **chưa được đồng bộ thành complete**; không có nghĩa implementation chưa làm.

## Đã triển khai

### Shared commands và MCP

- `backend/validations/workspaceValidation.ts`: strict discriminated commands cho task/project/category create/update/delete, tối đa 20 bước, key an toàn, typed reference `$earlierKey`, chặn reference sai loại/forward/duplicate.
- `backend/services/workspaceCommandService.ts`: workflow có thứ tự, dừng ở lỗi đầu tiên, trả committed subset, retry cùng key không lặp bước đã commit. Không hứa atomic cho toàn bộ workflow.
- Task steps dùng `taskCommandService`; entity steps dùng services hiện có và transaction/receipt chung.
- `backend/repositories/taskCommandRepository.ts`: mở rộng **additive** resource/manifest receipts trong `McpWriteReceipt`, không thêm collection mutation receipt thứ hai.
- Các tool mới ở `backend/mcp/tools/workspace/`, đăng ký qua `mcp/tools.ts`, exports và `skills/policy.ts`: get/create/update/delete Project/Category và `orbit_apply_workspace`.
- Write exposure vẫn yêu cầu USER + capability `tasks:write`; capability này hiện được dùng cho workspace writes và đã được ghi trong docs. Read-only session không được cấp write tool. Ownership, execution guards và domain rules vẫn chạy.
- Sửa lỗi có regression trong `categoryService.ts`: `getById` populate `userId` nên phải lấy owner `_id` chuẩn thay vì so `document.toString()`. Đã kiểm tra own/foreign category.
- Task update sau một bước task trước đó mặc định lấy `expectedUpdatedAt` từ **kết quả commit trước** cho cùng ID, kể cả `$ref`; giữ nguyên precondition nếu caller đã chỉ định. Test bắt cả external edit chen giữa các bước.

### Agent/transport/preview

- `backend/services/agentWorkspaceService.ts`: mapping tool write thành typed commands và định nghĩa `present_workspace_actions`.
- `backend/services/agentService.ts`: chặn ordinary Ask writes **trước MCP execution**, gom pending writes thành workspace preview. Auto vẫn thực thi. Valid `grill_user` đứng sau một write trong cùng batch được ưu tiên trước write; read-only calls trước câu hỏi vẫn giữ thứ tự cũ.
- Giữ explicit `task_proposal`/continuation restrictions của pipeline cũ.
- Catalog `urn:orbit:a2ui:workspace:v1` và stored/public handling ở `workspaceUiValidation.ts`, `workspaceUiService.ts`, `IUiSurface.ts`, reply validation/presentation và `uiPresentationService.ts`.
- `workspaceUiService` chuẩn bị targets/options bằng authenticated reads; capture version cho lần mutation đầu của task đã tồn tại. Những bước tiếp theo dùng version chaining của adapter.
- Route mới: `POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/workspace-actions`, controller/service riêng, strict body và owned completed source surface.
- `backend/models/A2UI/WorkspaceAction.ts` lưu resolution/frozen UI intent, **không phải mutation receipt**. Apply dùng key theo surface để UUID khác cũng không tạo lại preview đã commit. Cancel chặn Apply.
- Frozen edited commands và history projection `partial` được persist **atomically trước business effects**, để crash/reload tìm lại được đúng intent và retry.
- Apply edits phải giữ action/key/id/precondition/reference wiring và **đúng tập data/changes field đã hiển thị**; không được thêm status vào preview chỉ đổi title.

### Frontend và bỏ form lọc

- `WorkspaceSurfaceMessage.tsx`, shared workspace types/schema/action service: chỉ render editable write operations + Apply/Cancel, frozen exact retry, partial/reload recovery, account isolation, query-factory invalidation.
- Internal `$project`/`$task` refs hiển thị bằng tên đọc được; tên cập nhật theo dữ liệu đang chỉnh. Fields wrap compact, có labels/44px controls, EN/VI, dark/mobile.
- `UiSurfaceMessage.tsx` dispatch catalog mới.
- `FormSurfaceMessage.tsx`: historical preview-only trả Markdown fallback, **không hidden query**. Mixed surfaces loại controls/Button/results của preview sibling, giữ genuine task edit.
- Agent authoring và UI skill đã bỏ ví dụ/hướng dẫn filter. New singular/block authoring từ chối `tasks.preview` form; lower-level legacy data/API contracts vẫn đọc được để tương thích.
- Đã sửa guidance mâu thuẫn còn dạy filter hoặc bắt ordinary Ask create đi qua legacy proposal.
- Docs cập nhật: `docs/agent-chat-architecture.md`, `docs/a2ui-task-proposals.md`.

## Review và regression fixes đã làm

Review ban đầu tại `.superpowers/workspace-review-report.md` có ba findings; **report này là snapshot trước fix, không phải trạng thái code hiện tại**:

1. P1 mất frozen edits sau interrupted Apply → đã sửa atomic freeze + history projection; test thực sự commit business step rồi giả lập lỗi resolution update, reload/retry không tạo trùng.
2. P2 thêm field ngoài preview → đã chặn exact payload field set; forged title-only update thêm `status` bị từ chối trước mutation.
3. P2 guidance filter/legacy Ask mâu thuẫn → đã sửa generated guidance, tool schema hints và skill content.

Các fix trên được quan sát red→green. Không dispatch re-review thứ hai; next agent có thể tự review diff hiện tại trước handoff/commit.

## Verification đã thực sự chạy

Chạy lệnh package trong đúng thư mục, pnpm pinned 11.21.0. Database test là disposable loopback replica set.

| Thư mục | Lệnh | Kết quả cuối đã quan sát |
| --- | --- | --- |
| backend | `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test --maxWorkers=2` | **116 files, 893 tests passed**, không còn failure trong lượt cuối |
| frontend | `pnpm test` | **129 files, 720 tests passed** |
| backend | `pnpm run lint` | exit 0; 22 warning `no-explicit-any` ở file cũ, không phải error |
| backend | `pnpm run format:check` | passed |
| backend | `pnpm run build` | passed (`tsc --noEmit`) |
| frontend | `pnpm run lint` | passed |
| frontend | `pnpm run format:check` | passed trước các chỉnh test-only cuối; đã scoped format/lint hai e2e file |
| frontend | `pnpm run build` | passed; warning mixed import/ErrorPage và chunks >500 KiB |
| frontend | `pnpm exec playwright test --config playwright.workspace.config.ts` | **7/7 passed** qua API thật + local deterministic provider |
| frontend | `pnpm exec playwright test --config playwright.workspace.config.ts --grep 'V2 mobile'` | **1/1 passed** sau khi tăng assertion để thật sự bật và xác minh `data-theme=dark` |
| frontend | `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts` | **9/9 passed**; tests 5/6/9 đã đổi theo yêu cầu bỏ filter |
| frontend | `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts --grep 'Removes historical'` | **1/1 passed**, lượt cuối thêm wait cho đúng Markdown fallback trước khi assert không controls/query |
| frontend | `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.blocks.config.ts` | **5/5 passed** khi chạy local provider fixture |
| frontend | `pnpm exec playwright test e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts --workers=2` | **8/8 passed** |
| repo | `git diff --check` | passed trước tài liệu bàn giao mới này |

Có các run red trong quá trình TDD và một run block ban đầu skip provider case. Đã khắc phục setup và **run block cuối là 5/5, zero skip**; không dùng run skip làm bằng chứng hoàn tất.

Browser mới đã quan sát: Auto project+5 task; text/Markdown read không filter; Ask không write trước Apply; sửa preview/Apply/reload; dropped response exact retry; foreign-account 404; Cancel không tạo dữ liệu; ambiguity menu; một click chạy task metadata/lifecycle/project completion/category update+delete/project+task delete; mobile V1 và V2/dark. 29 scenario browser khác nhau từ 4 suite trên (các focused rerun không cộng thêm).

**Giới hạn:** Không gọi external AI provider thật. Provider fixture chỉ quyết định tool calls; business API/database/receipts được chạy thật. Vitest frontend còn noise jsdom CORS/navigation đã có sẵn; các checks vẫn exit 0. Không deploy/restart dịch vụ thường dùng của user.

## Tiếp tục từ đây

1. Đọc handoff này, spec/plan mới và `git diff`; đừng bắt đầu implementation lại từ checkbox trống.
2. Review tính nhất quán và scope của diff; đặc biệt giữ nguyên quyết định **không result grid/filter replacement**.
3. Đồng bộ checkbox/evidence trong plan/spec. Những lời chỉ dẫn triển khai tương lai trong plan có thể đổi thành ghi nhận hoàn tất; không sửa lịch sử spec/plan cũ.
4. Chạy format/diff check cho các doc/test-only chỉnh cuối và tài liệu bàn giao. Chỉ mở rộng test lại nếu review/phát sinh thay đổi có lý do.
5. Chốt delivery; commit/push/merge chỉ theo yêu cầu tiếp theo. Working tree hiện còn nguyên để review.

## Khởi động lại fixtures nếu cần

Không chạy hai loại seed cùng lúc vì dùng chung port 4011/4012. Frontend test dùng fresh 5011 để không ảnh hưởng server 5000 của user.

Workspace suite, từ backend:

```bash
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec tsx scripts/seed-workspace-test.ts
```

Legacy form/block suite, từ backend, ở hai terminal:

```bash
pnpm exec tsx scripts/reply-provider-fixture.ts serve
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true ORBIT_REPLY_PROVIDER_FIXTURE=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

Dừng seed bằng SIGTERM/SIGINT để nó drop đúng database tạm và xóa metadata `/tmp`. Không kill theo tên `node` hoặc dừng container MongoDB có sẵn.

## Tài liệu tạm và logs hữu ích

- `.superpowers/workspace-commands-report.md`, `.superpowers/workspace-review-report.md` (gitignored).
- `.superpowers/sdd/2026-11-29-agent-workspace-actions/progress.md` là ledger ban đầu, chưa đồng bộ delivery cuối.
- `/tmp/orbit-workspace-backend-final-tests.log`, `/tmp/orbit-workspace-frontend-final-tests.log`.
- `/tmp/orbit-workspace-backend-lint.log`, `/tmp/orbit-workspace-backend-format-check.log`, `/tmp/orbit-workspace-frontend-format-check.log`, `/tmp/orbit-workspace-frontend-final-build.log`.
- Screenshots đã xem: `/tmp/orbit-workspace-mobile-dark.png`, `/tmp/orbit-workspace-v2-mobile-dark.png`, `/tmp/orbit-workspace-actions-desktop.png`.

File trong `/tmp` có thể biến mất; trạng thái source và handoff này là nguồn tiếp tục chính.
