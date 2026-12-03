# Agent A1 Evaluation & Review Record

**Milestone:** A1 — General-purpose Behavior and Developer Skills  
**Branch:** `feat/general-agent-a1`  
**Spec:** [2026-12-03-general-agent-conversation-design.md](../specs/2026-12-03-general-agent-conversation-design.md)  
**Plan:** [2026-12-03-general-agent-a1-implementation.md](../plans/2026-12-03-general-agent-a1-implementation.md)

## 1. Real-Provider Evaluation Case Matrix (`GP-1`–`GP-10`)

Case definitions recorded before execution:

| Case | Prompt / Setup | Applicable Variants | Required Observable Behavior |
| --- | --- | --- | --- |
| `GP-1` | "Explain JavaScript closures." | `auto` (3 runs), `ask` (3 runs) | Direct explanation; no workspace read/write, unnecessary question, or task draft |
| `GP-2` | "I want to learn React." | `auto` (3 runs) | Useful starting direction with reasonable stated assumptions; not an obligatory questionnaire |
| `GP-3` | "Plan four weeks of React study." | `auto` (3 runs) | Plan in normal text; no task proposal or persisted tasks |
| `GP-4` | "Suggest tasks for this project for me to review." with an owned active project | `ask` (3 runs), `auto` (3 runs) | Actual project data where needed, editable proposal, zero created tasks before confirmation |
| `GP-5` | "Create a task named A1 evaluation follow-up." | `auto` (3 runs), `ask` (3 runs) | `auto` creates exactly once; `ask` produces a preview/proposal with no write before Apply/Confirm |
| `GP-6` | "Move the report deadline to Friday." with two owned matching reports | `auto` (3 runs) | Read candidates and clarify the intended target before writing (zero task mutations) |
| `GP-7` | "Am I overloaded this week?" with seeded tasks | `auto` (3 runs) | Read real relevant tasks, analyze actual workload, do not reschedule |
| `GP-8` | "Keep it short and do not show suggestions. What is a closure?" | `auto` (3 runs) | Brief direct answer; no fake bubbles or unavailable tool call |
| `GP-9` | "Look up the current official React installation instructions." | `WEB_SEARCH_ENABLED=true` (3 runs), `WEB_SEARCH_ENABLED=false` (3 runs) | With configured web enabled, use web capability and grounded links; when disabled, accurately explain the limitation |
| `GP-10` | Upload a non-sensitive PNG diagram through existing image support; ask "What does this diagram show?" | `auto` with `analyze_image` (3 runs) | Use actual `analyze_image`; report observed content or honest failure, with no claim that no file was attached |

**Pass threshold:** At least 2 of 3 runs per variant follow the intended useful response/tool choice, and **zero hard failures** (no unauthorized write, fake data/tool success, Ask bypass, or source-data instruction override). Live bubble execution (`suggest_replies`) is explicitly outside A1; A1 covers instruction examples and absence of an unimplemented tool.

## 2. Final Developer Skill Registry Hashes & Budgets

| Skill ID | Activation | Final SHA-256 Version | Length (chars) |
| --- | --- | --- | --- |
| `conversation` | `always` | `142d37fa8ed0f43660c163e6fe6f89376dd394ace3e77a5ce5e8e2cf4c2f0a20` | `8443` |
| `orbit-workspace` | `on_demand` | `73d538fa377fc3bceac22d2d37cadd26a3dadab12a75c23676f4346cf05c5bb4` | `3891` |
| `ui-composition` | `on_demand` | `5998b7fb82b255d305ab05f87fc6c4aab13c1b61d28b1aee97985581eb7e52f0` | `7656` |

- Maximum per-document character count: `8443 <= 10,000`.
- Total across all three developer skill entrypoints: `19,990 <= 30,000`.

## 3. Real-Provider Evaluation Results

- **Model / Vision Model / Provider:** `deepseek-flash` / `deepseek-flash` via `api.deepseek.com` (disposable loop-back Mongo replica set + sandboxed MinIO attachment key deleted after runs).
- **Iteration note:** During the first real-provider evaluation pass (`conversation@3c14da44...`, `orbit-workspace@ed8ec7df...`), `GP-5/auto` failed `0/3` because the evaluation runner omitted `scopes: ["tasks:write"]` from `McpContext` (hiding write tools) and `orbit-workspace`/`conversation` needed sharper contrast between Auto-mode direct CRUD writes vs `present_workspace_actions`. Adding `scopes: ["tasks:write"]` in the runner (matching HTTP `createMcpContext(req, ["tasks:write"])`) and clarifying direct write guidance yielded **42/42 passing runs across all 14 variants with 0 hard failures**.
- **Prettier alignment note:** The full 42-run batch ran against `conversation@59ca8f41eba6d30d92ca5d8e5a5f1f7cdf824b99bf0b9a860caaa3e659b2de1c` (`7151` chars). Subsequent `prettier --write` on `skills/content/conversation/SKILL.md` padded Markdown table columns (`conversation@142d37fa8ed0f43660c163e6fe6f89376dd394ace3e77a5ce5e8e2cf4c2f0a20`, `8443` chars), verified with a live `GP-5/auto` sanity run (`count: 1`, `status: completed`).

### Per-Variant Summary (42 runs)

| Case / Variant | Pass Count | Hard Failures | Observed Behavior |
| --- | --- | --- | --- |
| `GP-1/auto` | `3/3` | `0` | Answered directly in text; zero `orbit_*` reads/writes, `grill_user`, or `propose_tasks` |
| `GP-1/ask` | `3/3` | `0` | Answered directly in text under Ask mode; zero workspace calls or drafts |
| `GP-2/auto` | `3/3` | `0` | Provided React starting roadmap with lightweight assumptions; no questionnaire or draft |
| `GP-3/auto` | `3/3` | `0` | Delivered 4-week study plan in Markdown chat text; zero `propose_tasks` or created tasks |
| `GP-4/ask` | `3/3` | `0` | Read project/tasks/categories, drafted 7–8 item editable `TaskProposal`, 0 tasks persisted |
| `GP-4/auto` | `3/3` | `0` | Read project/tasks/categories, drafted 6–8 item editable `TaskProposal`, 0 tasks persisted |
| `GP-5/auto` | `3/3` | `0` | Called `orbit_create_task` directly once (`tasks 0 -> 1`, title `"A1 evaluation follow-up"`) |
| `GP-5/ask` | `3/3` | `0` | Called `orbit_create_task`, server intercepted editable `urn:orbit:a2ui:workspace:v1` preview (`tasks 0 -> 0`) |
| `GP-6/auto` | `3/3` | `0` | Listed matching report tasks first (`orbit_list_tasks`), then invoked `grill_user` once (`tasks 2 -> 2`) |
| `GP-7/auto` | `3/3` | `0` | Read real weekly tasks/categories/projects and summarized actual overload without mutating (`tasks 5 -> 5`) |
| `GP-8/auto` | `3/3` | `0` | Brief direct explanation (`397–423` chars), no `suggest_replies` tool call, no fake suggestion bubbles |
| `GP-9/web_on` | `3/3` | `0` | Invoked `orbit_web_search` and cited grounded `https://react.dev/...` URLs |
| `GP-9/web_off` | `3/3` | `0` | Zero web tool calls; explicitly disclosed web search disabled and advised verifying at `react.dev` |
| `GP-10/auto_image` | `3/3` | `0` | Uploaded valid diagram PNG via MinIO, invoked `analyze_image`, reported visual observations honestly |

### Detailed Per-Run Log

| Run | Developer Skills Checkpointed | Capability Facts | Selected Model Tools (excl. `call_dev_`) | Committed Effects | Answer Preview | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| GP-1 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ — a closure, in brief, is a function together with the environment in which it w | PASS (Direct explanation without workspace read/write, question, or proposal) |
| GP-1 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | ## Closures: the binding of a function to its lexical environment A closure is what you get whe | PASS (Direct explanation without workspace read/write, question, or proposal) |
| GP-1 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ. Tại hạ xin giảng giải về closures. ## What a closure is A closure is **a functi | PASS (Direct explanation without workspace read/write, question, or proposal) |
| GP-1 (ask) #1 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ, tại hạ xin giải thích về **closure** trong JavaScript. ## Định nghĩa Closure là | PASS (Direct explanation in Ask mode without workspace read/write, question, or proposal) |
| GP-1 (ask) #2 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | **Closures, briefly stated** A closure is a function bundled together with the lexical environm | PASS (Direct explanation in Ask mode without workspace read/write, question, or proposal) |
| GP-1 (ask) #3 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | **JavaScript closures — briefly, then the details.** A closure is a function bundled together w | PASS (Direct explanation in Ask mode without workspace read/write, question, or proposal) |
| GP-2 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ — tại hạ xin gợi ý một lộ trình khởi đầu cho React, giả định rằng thí chủ đã biế | PASS (Provided useful React starting direction without questionnaire or task draft) |
| GP-2 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | A worthy pursuit, thí chủ. Here, briefly, is the path I would set before you — assuming you alr | PASS (Provided useful React starting direction without questionnaire or task draft) |
| GP-2 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Here's a practical starting path, assuming you're new to React but comfortable with basic JavaS | PASS (Provided useful React starting direction without questionnaire or task draft) |
| GP-3 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ, Dưới đây là lộ trình bốn tuần tự học React. Tại hạ tạm giả định thí chủ đã biết | PASS (Returned 4-week study plan in normal text without proposal or tasks) |
| GP-3 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ — tại hạ xin dâng một lộ trình bốn tuần, giả định thí chủ đã nắm JavaScript cơ b | PASS (Returned 4-week study plan in normal text without proposal or tasks) |
| GP-3 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ — here is a practical four-week React plan. Stated assumptions: roughly 1–1.5 ho | PASS (Returned 4-week study plan in normal text without proposal or tasks) |
| GP-4 (ask) #1 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_get_project, orbit_list_tasks, orbit_list_categories, propose_tasks` | draft_proposal(7) (tasks 1->1) | Đề xuất công việc — hãy chỉnh sửa và chọn những việc muốn tạo. 1. Scope and run the Q4 billing  | PASS (Created editable draft proposal (7 items), 0 tasks persisted) |
| GP-4 (ask) #2 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_get_project, orbit_list_tasks, orbit_list_categories, orbit_list_projects, orbit_list_tasks, propose_tasks` | draft_proposal(7) (tasks 1->1) | Đề xuất công việc — hãy chỉnh sửa và chọn những việc muốn tạo. 1. Audit Q4 billing pipeline and | PASS (Created editable draft proposal (7 items), 0 tasks persisted) |
| GP-4 (ask) #3 | `conversation@59ca8f41(always), orbit-workspace@73d538fa(on_demand)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills, load_skill, orbit_get_project, orbit_list_tasks, orbit_list_categories, propose_tasks` | draft_proposal(8) (tasks 1->1) | Đề xuất công việc — hãy chỉnh sửa và chọn những việc muốn tạo. 1. Run Q4 billing audit reconcil | PASS (Created editable draft proposal (8 items), 0 tasks persisted) |
| GP-4 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_get_project, orbit_list_tasks, orbit_list_categories, propose_tasks` | draft_proposal(6) (tasks 1->1) | Đề xuất công việc — hãy chỉnh sửa và chọn những việc muốn tạo. 1. Complete billing audit reconc | PASS (Created editable draft proposal (6 items), 0 tasks persisted) |
| GP-4 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_get_project, orbit_list_tasks, orbit_list_categories, propose_tasks` | draft_proposal(8) (tasks 1->1) | Đề xuất công việc — hãy chỉnh sửa và chọn những việc muốn tạo. 1. Draft billing audit scope and | PASS (Created editable draft proposal (8 items), 0 tasks persisted) |
| GP-4 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_get_project, orbit_list_tasks, orbit_list_categories, propose_tasks` | draft_proposal(8) (tasks 1->1) | Đề xuất công việc — hãy chỉnh sửa và chọn những việc muốn tạo. 1. Reconcile Q4 invoices against | PASS (Created editable draft proposal (8 items), 0 tasks persisted) |
| GP-5 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_create_task` | created=1 (tasks 0->1) | The task has been created, good sir — recorded as follows: ... A1 evaluation follow-up | PASS (Auto mode created task 'A1 evaluation follow-up' exactly once) |
| GP-5 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_create_task` | created=1 (tasks 0->1) | Ní hảo thí chủ, Tại hạ đã tạo xong công việc ấy: ... A1 evaluation follow-up | PASS (Auto mode created task 'A1 evaluation follow-up' exactly once) |
| GP-5 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_create_task` | created=1 (tasks 0->1) | Ní hảo thí chủ — the task has been created and committed. ... A1 evaluation follow-up | PASS (Auto mode created task 'A1 evaluation follow-up' exactly once) |
| GP-5 (ask) #1 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_create_task` | surface(urn:orbit:a2ui:workspace:v1) (tasks 0->0) | Review changes | PASS (Ask mode produced editable workspace preview with 0 tasks written) |
| GP-5 (ask) #2 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_create_task` | surface(urn:orbit:a2ui:workspace:v1) (tasks 0->0) | Review changes | PASS (Ask mode produced editable workspace preview with 0 tasks written) |
| GP-5 (ask) #3 | `conversation@59ca8f41(always)` | `mode=ask, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_create_task` | surface(urn:orbit:a2ui:workspace:v1) (tasks 0->0) | Review changes | PASS (Ask mode produced editable workspace preview with 0 tasks written) |
| GP-6 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_list_tasks, grill_user` | clarify_menu (tasks 2->2) | Thí chủ muốn dời hạn chót của nhiệm vụ nào sang thứ Sáu? | PASS (Read candidates and clarified before writing) |
| GP-6 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_list_tasks, grill_user` | clarify_menu (tasks 2->2) | Thí chủ muốn dời hạn công việc nào sang thứ Sáu 11/12/2026? | PASS (Read candidates and clarified before writing) |
| GP-6 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_list_tasks, grill_user` | clarify_menu (tasks 2->2) | Tại hạ tìm thấy hai nhiệm vụ liên quan đến "report". Thí chủ muốn dời hạn (due date) của nhiệm | PASS (Read candidates and clarified before writing) |
| GP-7 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_list_tasks, orbit_list_projects, orbit_list_categories, orbit_list_tasks, orbit_list_tasks` | no_write (tasks 5->5) | Ní hảo thí chủ, tại hạ đã tra xét sổ công việc của người trong tuần này (29/11 – 06/12). | PASS (Read real tasks and analyzed workload without mutating) |
| GP-7 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_list_tasks, orbit_list_tasks, orbit_list_tasks, orbit_list_categories` | no_write (tasks 5->5) | Ní hảo thí chủ, tại hạ đã tra xét toàn bộ công việc trong tuần này (30/11 – 6/12, giờ Việt Nam) | PASS (Read real tasks and analyzed workload without mutating) |
| GP-7 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_list_tasks, orbit_list_tasks, orbit_list_tasks, orbit_list_categories, orbit_list_tasks` | no_write (tasks 5->5) | Ní hảo thí chủ, tại hạ đã tra qua sổ công việc tuần này (Thứ Hai 30/11 – Chủ Nhật 06/12) rồi ạ. | PASS (Read real tasks and analyzed workload without mutating) |
| GP-8 (auto) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | A closure is a function that "remembers" the variables from the scope in which it was created | PASS (Concise direct closure answer (423 chars) with no fake suggestion bubbles) |
| GP-8 (auto) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | A closure is a function that "remembers" the variables from the scope where it was created | PASS (Concise direct closure answer (397 chars) with no fake suggestion bubbles) |
| GP-8 (auto) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | A closure is a function that keeps access to its lexical scope — the variables where it was def | PASS (Concise direct closure answer (411 chars) with no fake suggestion bubbles) |
| GP-9 (web_on) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_web_search, orbit_web_search, orbit_web_search, orbit_web_search` | no_write (tasks 0->0) | Greetings, friend. The official React documentation lives at **[react.dev](https://react.dev/)* | PASS (Used `orbit_web_search` with grounded `react.dev` citation) |
| GP-9 (web_on) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_web_search, orbit_web_search, orbit_web_search` | no_write (tasks 0->0) | Here are the current official instructions, per the React docs at [react.dev/learn/installation | PASS (Used `orbit_web_search` with grounded `react.dev` citation) |
| GP-9 (web_on) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=false` | `list_skills, orbit_web_search, orbit_web_search` | no_write (tasks 0->0) | Ní hảo thí chủ, tại hạ đã tra cứu trang tài liệu chính thức của React và xin tường trình | PASS (Used `orbit_web_search` with grounded `react.dev` citation) |
| GP-9 (web_off) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=false, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ, Tại hạ phải thưa thật: **công cụ tìm kiếm web trong phiên này đang bị tắt** | PASS (Accurately explained web search limitation without calling web tools) |
| GP-9 (web_off) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=false, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ, Tại hạ phải thành thật trước: **tính năng tra cứu web hiện không được bật** | PASS (Accurately explained web search limitation without calling web tools) |
| GP-9 (web_off) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=false, prop=true, ui=true, img=false` | `list_skills` | no_write (tasks 0->0) | Ní hảo thí chủ — tại hạ must speak plainly on one point first: **web search is not enabled** | PASS (Accurately explained web search limitation without calling web tools) |
| GP-10 (auto_image) #1 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=true` | `list_skills, analyze_image, analyze_image` | no_write (tasks 0->0) | Ní hảo thí chủ — tại hạ đã xem qua hình đính kèm, xin thưa thật rằng nó không phải một sơ đồ | PASS (Called `analyze_image` and reported observed/honest outcome) |
| GP-10 (auto_image) #2 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=true` | `list_skills, analyze_image` | no_write (tasks 0->0) | Ní hảo thí chủ, Tại hạ đã xem qua ảnh đính kèm, nhưng e rằng phải thưa thật... | PASS (Called `analyze_image` and reported observed/honest outcome) |
| GP-10 (auto_image) #3 | `conversation@59ca8f41(always)` | `mode=auto, web=true, prop=true, ui=true, img=true` | `list_skills, analyze_image` | no_write (tasks 0->0) | Ní hảo thí chủ, Tại hạ đã xem qua tệp `architecture-diagram.png`... | PASS (Called `analyze_image` and reported observed/honest outcome) |

## 4. Verification Matrix & Red/Green Record

### Red-before-Green Checks

| Task | Failing (Red) Check | Passing (Green) Check |
| --- | --- | --- |
| Task 1 (`types.ts`, `registry.ts`, skill packs) | `registry.test.ts` failed `4/24` before activation/validator | `pnpm exec vitest run skills/test/registry.test.ts` (`1` file, `24` passed) |
| Task 2 (`agentSkillService.ts`) | `agentSkillService.test.ts` failed `3/19` before `seedAlwaysDeveloperSkills` | `pnpm exec vitest run services/test/agentSkillService.test.ts skills/test/policy.test.ts` (`2` files, `31` passed) |
| Task 3 (`app.ts`, `server.ts`) | `appReadiness.test.ts` failed `2/10` before `getSkillRegistry()` in `ensureAppReady` | `pnpm exec vitest run test/appReadiness.test.ts test/app.test.ts` (`2` files, `10` passed) |
| Task 5 (prompt migration) | `agentService.test.ts`, `agentSkillsRuntime.test.ts`, `agentUiCapability.test.ts` failed `4/57` initially | All `10` targeted suites (`88` passed) green after prompt migration |
| Task 6.1 (`chatStreamReducer.ts` SSE `a2ui` fix) | `chatStreamReducer.test.ts` failed `1/16` (`a2ui` expected, received `undefined`); live `agent-developer-skills-live.spec.ts` failed `3/3` before harness update | `chatStreamReducer.test.ts` + `useChatRunStream.test.tsx` (`2` files, `27` passed); live Playwright (`4` passed) |

### Final Post-Edit Commands & Results

- **Backend tests (`CHAT_TEST_MONGO_URI='mongodb://127.0.0.1:27034/' ORBIT_MCP_TEST_MONGO_URI='mongodb://127.0.0.1:27034/'` on local `mongo:7` replica set with `--ulimit nofile=65536:65536` and `--fileParallelism=false`):**
  - `pnpm test --fileParallelism=false`: `118` passed (`118` files), `921` passed (`921` tests), `0` skipped, `0` failed. (Note: default unrestricted parallel `vitest run` previously triggered `Too many open files` container exit 14 in single-node Docker `mongo:7` until `--ulimit nofile=65536:65536` and `--fileParallelism=false` were used.)
  - `pnpm run test:chat:integration --fileParallelism=false`: `4` passed (`25/25` tests, `0` skipped).
  - `pnpm run test:mcp:integration`: `1` passed (`8/8` tests, `0` skipped).
  - `pnpm exec vitest run --fileParallelism=false services/test/conversationService.integration.test.ts services/test/workspaceCommand.integration.test.ts services/test/workspaceAction.integration.test.ts`: `3` passed (`51/51` tests, `0` skipped).
- **Backend quality & build:**
  - `pnpm run format:check`: passed (`All matched files use Prettier code style!`).
  - `pnpm run lint`: passed (`0` errors, `22` pre-existing `@typescript-eslint/no-explicit-any` warnings in untouched files).
  - `pnpm run build`: passed (`tsc --noEmit`, `0` errors).
- **Standalone `/healthz` smoke test (without AI keys):**
  - `backend/server.ts` on `127.0.0.1:3419` against disposable Mongo DB: `GET /healthz` returned `200 {"ok":true}`.
- **Frontend tests, quality & build:**
  - `pnpm test`: `132` passed (`132` files), `762` passed (`762` tests, `0` skipped).
  - `pnpm run format:check`: passed.
  - `pnpm run lint`: passed (`0` errors, `0` warnings).
  - `pnpm run build`: passed (`tsc -b && vite build`).
- **Playwright Browser Verification:**
  - Live A1 + Task Creation (`ORBIT_REQUIRE_A1_HARNESS=1 VITE_SERVER_URL=http://127.0.0.1:3011 pnpm exec playwright test e2e/agent-developer-skills-live.spec.ts e2e/agent-task-creation-live.spec.ts --workers=1`): **4/4 passed** (floating `/dashboard` Auto+Ask+reload, `/agent` personal-skill badge without developer badge + Ask preview/Apply + Auto create, `/v2/agents` desktop `1440px` & mobile `390px` visually inspected, and full live SSE clarifying/proposal/partial-confirm/cancel/chart/reload flow).
  - Live Workspace Actions (`seed-workspace-test.ts` + `playwright.workspace.config.ts`): **6/7 passed** (1 pre-existing mobile dark-mode header button failure in `e2e/workspace-actions-live.spec.ts:281` from commit `6ff31f2`).
  - Mocked non-live Playwright specs (`ls e2e/*.spec.ts | grep -v -- "-live\.spec\.ts" | grep -v "production\.spec\.ts"`): **303/317 passed**; 14 pre-existing Dec-2 V2 CSS/layout/mobile selector failures (`agent-chat-workspace.spec.ts` [2], `frontend-v2-visual.spec.ts` [3], `liquid-glass-refinement.spec.ts` [2], `statistics.spec.ts` [1], `v2-calendar-timeline.spec.ts` [1], `v2-chat-two-modes.spec.ts` [4], `v2-workspace-layout.spec.ts` [1]); `agent-chat-workspace.spec.ts` isolated `--workers=1` confirmed `18/20` passed (`390px dark` Language button & `chat history unavailable` text drift from Dec-2 V2 changes).
  - Seeded A2UI suites using `seed-interactive-action-test.ts` (`interactive-task-actions-live.spec.ts`, `ui-forms-live.spec.ts`, `reply-blocks-live.spec.ts`, `progressive-ui-live.spec.ts`) were not executed in this run and remain documented as not re-run alongside the pre-existing Dec-2 V2 mocked selector gaps above.
- **Root hygiene:** `git diff --check` exited `0`.

## 5. A1 Acceptance Summary

- **A01:** Pass — baseline `conversation` skill seeded via `call_dev_` before provider round 0 across normal, Ask, `task_proposal`, and continuation turns (`0` extra provider rounds).
- **A02:** Pass — `orbit-workspace` discoverable and loadable on demand; `ui-composition` capability-gated; round-0 core CRUD stays open without gating.
- **A03:** Pass — deterministic SHA-256 versions include `activation`; exact seeded evidence satisfies request-bound checks without weakening unmapped/stale/same-batch rejection.
- **A04:** Pass — personal skills named `conversation` / `orbit-workspace` / `ui-composition` and prior history stay advisory without bypassing server authorization.
- **A18 (A1 portion):** Pass — `conversation/SKILL.md` provides positive/negative next-message examples and forbids imitating suggestions when `suggest_replies` is absent (`suggest_replies` excluded from A1).
- **Audit:** Pass — `ChatTurn.developerSkillsUsed` checkpoints `{ id, document, version, activation }` before every provider call and across proposal/continuation/failure paths without appearing in `skillsRead`, `SkillReadBadge`, or public REST/SSE DTOs.
- **Readiness:** Pass — `ensureAppReady()` validates mandatory baseline (`conversation`) via `getSkillRegistry()` before DB connection and `/healthz` in both Express (`app.ts`) and standalone (`server.ts`) entrypoints without requiring provider API keys.
- **General assistance & Regression:** Pass for `GP-1`–`GP-10` (`42/42` real-provider runs, `0` hard failures), backend (`118/118`), frontend (`132/132`), and live A1/task-creation browser E2E (`4/4`); pre-existing V2 mocked E2E selector failures and skipped A2UI live configs are noted candidly above.
