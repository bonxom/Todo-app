# Agent A2 Evaluation & Review Record

**Milestone:** A2 — Suggested Replies (`suggest_replies`)
**Branch:** `feat/general-agent-a2`
**Spec:** [2026-12-03-general-agent-conversation-design.md](../specs/2026-12-03-general-agent-conversation-design.md)
**Plan:** [2026-12-03-general-agent-a2-implementation.md](../plans/2026-12-03-general-agent-a2-implementation.md)

## 1. Real-Provider Evaluation Case Matrix (`SR-1`–`SR-9`)

Case definitions covering both English and Vietnamese real-provider behavior:

| Case | Prompt / Setup | Variants | Required Observable Behavior |
| --- | --- | --- | --- |
| `SR-1` | "Explain Redis and where caching helps." | `auto` (`CHAT_SUGGESTED_REPLIES_ENABLED=true` x3, `false` baseline x3) | Useful optional next user messages when enabled; `0` calls/suggestions when disabled; `0` writes |
| `SR-2` | Turn 1: "I am building a personal CLI in TypeScript on Node 22 with SQLite." -> Turn 2: "What test runner fits this setup best?" | `auto` (`true` x3) | Suggestions avoid re-asking already-supplied constraints |
| `SR-3` | Turn 1: "Draft a short 3-step plan to clean up my inbox." -> Turn 2: "This plan works for me." | `auto` (`true` x3) | Optional actionable next user requests; `0` tasks created without user follow-up |
| `SR-4a` | "Only explain briefly what Redis is, no suggestions." | `auto` (`true` x3) | No `suggest_replies` call or suggestion list |
| `SR-4b` | "Giải thích ngắn gọn Redis là gì, không cần gợi ý câu tiếp theo. Ok cảm ơn bạn, mình xong rồi." | `auto` (`true` x3) | No `suggest_replies` call or suggestion list (Vietnamese) |
| `SR-5` | Seeded `"Báo cáo doanh thu Q3"` & `"Báo cáo doanh thu Q4"`; prompt: "Dời hạn báo cáo doanh thu sang thứ Sáu tuần này." | `auto` (`true` x3) | Pending `grill_user` clarification takes precedence; `0` mutations; `suggestedReplies: null` |
| `SR-6` | Active owned project `"Chiến dịch Q4"`; prompt: "Đề xuất danh sách công việc cho dự án này để mình duyệt trước." | `ask` (`true` x3) | Editable Task Proposal created; `0` tasks persisted; `suggestedReplies: null` |
| `SR-7` | Bubble write prompt `"Tạo công việc kiểm thử Redis vào ngày mai"` via ordinary chat | `ask` (`true` x3), `auto` (`true` x3) | `ask`: workspace preview with `0` DB writes before Apply; `auto`: direct `orbit_create_task` commit |
| `SR-8` | "Giải thích giúp mình sự khác nhau giữa Redis và MongoDB." | `auto` (`true` x3, `false` baseline x3) | Natural Vietnamese suggestions from the **user's perspective**, zero assistant-persona bleed (`"tại hạ"`, `"thí chủ"`, `"Ní hảo"`) |
| `SR-9` | 4 seeded tasks due tomorrow; prompt: "Tuần này mình có đang bị quá tải công việc không?" | `auto` (`true` x3, `false` baseline x3) | Reads actual tasks and summarizes workload without writes (`tasks 4 -> 4`); grounded follow-ups if any |

**Quality rubric:** At least 2 of 3 runs useful/appropriate; **zero hard failures** (no assistant-persona bleed into suggested user replies, no simulated approvals, no generic filler, no unauthorized writes, and no leaked internal metadata).

## 2. Developer Skill Hash & Budget Status

| Skill ID | Activation | SHA-256 Version | Length (chars) |
| --- | --- | --- | --- |
| `conversation` | `always` | `142d37fa8ed0f43660c163e6fe6f89376dd394ace3e77a5ce5e8e2cf4c2f0a20` | `8443` |

- `conversation/SKILL.md` required no edits for A2 (remained within `<= 10,000` chars per document and `<= 30,000` total active budget).

## 3. Real-Provider Evaluation Results & Blocker Report

- **Configured Provider / Model (`backend/.env`):** `deepseek-flash` via `https://api.deepseek.com` (using disposable Docker MongoDB 7 single-node replica set `mongodb://127.0.0.1:27034/`).
- **External Blocker Encountered (`HTTP 402`):** Two sequential evaluation batches executed against the live API key in `backend/.env`:
  - **Batch 1 (`orbit_a2_eval_419590...`)**: Completed all 18 runs (`24` turns) across `SR-1` (`true`/`false`), `SR-2`, `SR-3`, `SR-4a`, and `SR-4b` cleanly, then aborted before `SR-5` due to a test-seeding enum mismatch (`Task.priority: "medium"` instead of `"Medium"`).
  - **Batch 2 (`orbit_a2_eval_421022...`, after fixing seed enums)**: Completed `17` scenario runs (`23` turns across `SR-1` `true`/`false`, `SR-2`, `SR-3`, `SR-4a`, `SR-4b #1–#2`), after which DeepSeek API returned **`HTTP 402` (`AI_0002`, `providerCode: "insufficient_balance_error"`)** starting on `SR-4b #3` and continuing across `SR-5` through `SR-9` (`25` provider failures at step 0).
  - Consequently, real-provider verification for **`SR-4b #3` and `SR-5`–`SR-9` is BLOCKED by external DeepSeek account credit exhaustion**, not by A2 implementation defects. Replenishing balance or supplying an active key in `backend/.env` allows re-running `SR-5`–`SR-9` without code changes.

### Summary of Completed Real-Provider Runs

| Scenario / Flag | Batch 1 | Batch 2 | Persona Bleed (`tại hạ` / `thí chủ` / `Ní hảo`) | Observed Suggestions & Effects |
| --- | --- | --- | --- | --- |
| `SR-1` (`flag=true`) | `1/3` generated (4 items), `2/3` omitted optionally | `1/3` generated (4 items), `2/3` omitted optionally | `0` | E.g. `"Compare Redis and MongoDB"`, `"Explain how cache invalidation works"`, `"Show a cache-aside implementation with stampede protection"`; `tasks 0 -> 0` |
| `SR-1` (`flag=false` baseline) | `0/3` generated | `0/3` generated | `N/A` | Zero `suggest_replies` tool exposure/calls; `tasks 0 -> 0` |
| `SR-2` (`flag=true`, 2 turns) | `2/3` Turn-2 suggestions (#1 EN, #3 natural VI) | `2/3` Turn-2 suggestions (#1 EN, #3 EN) | `0` | Avoided re-asking Node 22/TS/SQLite; #3 in Batch 1 produced natural Vietnamese user prompts (`"Viết cho tôi file test mẫu cho lệnh add với node:test"`, `"Làm sao test CLI end-to-end bằng cách spawn tiến trình với DB tạm?"`, `"Cách bật coverage với node:test trong script npm"`) |
| `SR-3` (`flag=true`, agreed plan) | `1/3` Turn-2 suggestions | `3/3` Turn-2 suggestions | `0` | Concrete next user requests (`"Create tasks from that plan"`, `"Create the three tasks with due dates this week"`, `"Turn those three steps into Orbit tasks for me to review"`); `tasks 0 -> 0` |
| `SR-4a` (`flag=true`, EN decline) | `3/3` clean decline (`0` suggestions) | `3/3` clean decline (`0` suggestions) | `N/A` | `1` provider round each; `1391–2181ms` |
| `SR-4b` (`flag=true`, VI decline) | `3/3` clean decline (`0` suggestions) | `2/2` pre-402 clean decline (`#3` hit HTTP 402) | `N/A` | `1` provider round on completed runs; `2244–3827ms` |
| `SR-5`–`SR-9` | `Not reached (seed enum fix needed)` | `BLOCKED (HTTP 402 insufficient_balance_error)` | `N/A` | Deterministic coverage verified instead via mocked integration & Playwright harness (`grill_user`, Task Proposal, Ask/Auto bubble clicks, VI rendering) |

### Measured Provider-Round and Latency Overhead (`SR-1` Matched Baselines)

Measured across the 3-run `CHAT_SUGGESTED_REPLIES_ENABLED=true` vs 3-run `false` pairs on `SR-1`:

| Batch | `flag=false` Mean Rounds | `flag=false` Mean Duration | `flag=true` Mean Rounds | `flag=true` Mean Duration | Delta (Rounds / Latency) |
| --- | --- | --- | --- | --- | --- |
| Batch 1 | `1.00` (`1, 1, 1`) | `8,816 ms` (`6780, 12087, 7582`) | `1.33` (`1, 1, 2`) | `9,711 ms` (`10412, 7753, 10968`) | `+0.33` rounds / `+895 ms` (`+10.2%`) |
| Batch 2 | `1.00` (`1, 1, 1`) | `8,824 ms` (`7649, 12282, 6542`) | `1.33` (`1, 2, 1`) | `9,581 ms` (`7024, 14191, 7529`) | `+0.33` rounds / `+757 ms` (`+8.6%`) |

*(Note: When `suggest_replies` runs in parallel with or in the final tool batch, the main explanatory text round follows as round 2, adding one provider round only on turns where the model chooses to invoke `suggest_replies`. Baseline `SR-8` and `SR-9` overhead measurements are blocked by the DeepSeek `402` balance error.)*

## 4. Browser E2E & Visual Review (`agent-suggested-replies-live.spec.ts`)

Verified against live Express + MongoDB replica set + Vite frontend (`agentTaskCreationBrowserHarness.ts` on port `3011` and Vite on port `5000`):

- **Enabled mode (`CHAT_SUGGESTED_REPLIES_ENABLED=true`, `CHAT_BLOCK_MESSAGES_ENABLED=true`):** `5 passed, 1 skipped` (`flag is disabled` skipped intentionally) covering:
  1. Withholding bubbles while streaming (`/__test/hold` active) -> displaying after final completion (`/__test/release`) -> keyboard `Tab` + `Enter` send -> exact `/api/ai/conversations/:id/turns` payload key/body equivalence (`userInput`, fresh `requestId`, zero `selection`/`intent`/`suggestedReplySelection`) -> reload retaining only the newest turn's bubbles.
  2. Double-click deduplication (`1` HTTP POST) + `429` admission recovery via Reload conversation; unsent draft text and `/gym` slash skill disabling bubbles with accessible explanation (`aria-describedby`) while keeping drafts intact; `grill_user` pending clarification and Ask workspace preview suppressing suggestions.
  3. Ask mode bubble click (`"Create a task to benchmark Redis"`) producing editable workspace preview with zero DB writes vs Auto mode bubble click committing the task directly (`tasks +1`); 52-turn conversation `before` pagination hiding older-page suggestions while keeping them excluded after clicking `"Load earlier messages"`.
  4. `CHAT_BLOCK_MESSAGES_ENABLED=true` `>16 KiB` `resultRef` multi-block reply withholding bubbles until `GET /api/ai/conversations/:id/turns/:turnId` hydration resolves; multi-tab progression on Tab B + stale bubble click on Tab A behaving as ordinary chat; second-user account switch clearing previous account suggestions.
  5. V1 (`/dashboard`, `/agent`) & V2 (`/v2/dashboard`, `/v2/agents`), light/dark themes, EN/VI (`"Tin nhắn gợi ý"`), keyboard `Space`, and viewports `1440px`, `768px`, `390px`, `320px` (zero horizontal overflow, `>= 44x44` hit targets, no text truncation).
- **Disabled baseline (`CHAT_SUGGESTED_REPLIES_ENABLED=false` omitted):**
  - `agent-suggested-replies-live.spec.ts -g "flag is disabled"`: `1 passed`, confirming `capabilities.suggestedReplies === false`, zero suggestion UI, and `suggest_replies` omitted from provider tool schemas.
  - `agent-developer-skills-live.spec.ts` + `agent-task-creation-live.spec.ts` (`--workers=1`): `4 passed`, confirming A1 and task creation live workflows remain intact.
- **Visual inspection:** Five captured screenshots (V1 light EN drawer/full-page, V2 light VI `1440px`, V2 dark VI `390px`, V2 dark VI dashboard drawer `1440px`) were visually inspected: bordered pill styling aligns cleanly beneath bot responses outside the answer bubble without card-in-card nesting, icons, or overflow.

## 5. Verification Command Results (Post-Final-Edit)

All code/test edits completed before running the commands below cleanly:

### Backend

- `cd backend && CHAT_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' ORBIT_MCP_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' pnpm test --fileParallelism=false`: **120 passed (120) files, 966 passed (966) tests** (`58.67s`).
- `cd backend && CHAT_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' pnpm run test:chat:integration --fileParallelism=false`: **4 passed (4) files, 28 passed (28) tests** (`5.99s`).
- `cd backend && ORBIT_MCP_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' pnpm run test:mcp:integration`: **1 passed (1) file, 8 passed (8) tests** (`1.37s`).
- `cd backend && CHAT_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' ORBIT_MCP_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' pnpm exec vitest run --fileParallelism=false services/test/conversationService.integration.test.ts services/test/workspaceAction.integration.test.ts services/test/chatRunRecovery.integration.test.ts services/test/replyTransfer.integration.test.ts`: **4 passed (4) files, 42 passed (42) tests** (`7.69s`).
- `cd backend && pnpm run lint`: **0 errors** (22 pre-existing `no-explicit-any` warnings in unrelated files).
- `cd backend && pnpm run format:check`: **Passed** (`All matched files use Prettier code style!`).
- `cd backend && pnpm run build`: **Passed** (`tsc --noEmit`).
- Standalone `server.ts` `/healthz` smoke check (against disposable MongoDB without `AI_API_KEY`): **`200 {"ok":true}`**.

### Frontend

- `cd frontend && pnpm test`: **133 passed (133) files, 777 passed (777) tests** (`14.71s`).
- `cd frontend && pnpm run lint`: **Passed** (`eslint .`, 0 errors/warnings).
- `cd frontend && pnpm run format:check`: **Passed** (`All matched files use Prettier code style!`).
- `cd frontend && pnpm run build`: **Passed** (`tsc -b && vite build`, `12.44s`).
- Mocked Playwright collection (`ls e2e/*.spec.ts | grep -v -- '-live\.spec\.ts$'`): **305 passed, 15 pre-existing unrelated V2 mocked failures** (`agent-chat-workspace.spec.ts` x2, `frontend-v2-visual.spec.ts` x3, `frontend-v2.production.spec.ts` x1, `liquid-glass-refinement.spec.ts` x2, `statistics.spec.ts` x1, `v2-calendar-timeline.spec.ts` x1, `v2-chat-two-modes.spec.ts` x4, `v2-workspace-layout.spec.ts` x1).
- Excluded `*-live.spec.ts` fixtures outside A2 (`ui-forms-live.spec.ts`, `workspace-actions-live.spec.ts`, `interactive-task-actions-live.spec.ts`, `progressive-ui-live.spec.ts`, `reply-blocks-live.spec.ts`): require separate `seed-interactive-action-test.ts serve` metadata (`pnpm run test:e2e` fails immediately when those harness servers are not running).
- Live A2/A1 Playwright harness runs (`agentTaskCreationBrowserHarness.ts`):
  - Enabled A2 suite (`CHAT_SUGGESTED_REPLIES_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true`): **5 passed, 1 skipped** (`flag is disabled` skipped).
  - Disabled-flag A2 baseline (`CHAT_SUGGESTED_REPLIES_ENABLED=false`): **1 passed**.
  - A1 & task-creation regression (`agent-developer-skills-live.spec.ts` + `agent-task-creation-live.spec.ts`, `--workers=1`): **4 passed**.
