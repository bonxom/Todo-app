# Android M1 — Core Workspace design

**Status:** Implemented on the feature branch. See the [M1 verification review](../reviews/2026-12-31-android-m1-review.md). **Base:** M0 (`d692277`). See [roadmap](../../roadmap.md), [Android architecture](../../android/architecture.md) and [backend invariants](../../../../docs/architecture/backend.md#domain-invariants).

## 1. Outcome and boundaries

A signed-in person can organize tasks in categories and projects, schedule them, and see the same changes in Tasks and Calendar. These are two views of personal tasks, not separate event stores. Both USER and ADMIN use the same owner-scoped REST endpoints. No backend or web changes. No admin data, chat, statistics, notifications, recurring events, background sync, offline write queue or offline authentication.

Keep M0's Kotlin/Compose Material 3 stack, minSdk 26, compile/target 36, dev/prod separation, Mint light/dark and EN/VI. Add `:feature:tasks`, `:feature:calendar`, `:feature:categories`, `:feature:projects`. Only `:app` connects their typed routes via callbacks. Pass IDs or local day keys, never whole entities. Screens and ViewModels stay internal. Features depend only on core model/common/data/ui/designsystem and test-only testing. Keep transport, persistence and session coordination behind `:core:data`.

**Choice:** cache confirmed query results in Room and apply temporary changes in memory. Network-only cannot serve offline reads; downloading the entire workspace on launch delays first paint and wastes data. A persisted write queue would require conflict and replay semantics absent from REST. M1 therefore promises previously fetched results, not a complete offline replica.

## 2. Native flows

### A. Tasks and shared editor

- Replace the Tasks placeholder, retaining the five tabs. Show search, status and project chips (including standalone), a Manage menu for Categories/Projects, and a create FAB. Submit trimmed search via IME; clearing or changing a filter starts page 1. Keep selection, list position and query when returning from detail. Show title, status text/icon, priority, due time and available action. Load more without duplicate IDs or losing previous rows on failure.
- Detail opens by ID from Tasks, Calendar or a parent. Show description, assignments, times, status, edit, applicable transitions and confirmed delete. The same editor handles create/edit; prefill the selected active project, category or calendar day. Do not silently attach an inactive project. Preserve drafts on validation/network failure and rotation, discard only on explicit cancellation or success; confirm leaving a dirty form. Prevent duplicate submits. Clear user-bound navigation and drafts on session change.
- Require a trimmed title (1–200), description ≤1000, priority `Low|Medium|High` (default `Medium`), optional category/project and optional start/due. Allow due-only and unscheduled tasks. Reject newly inverted ranges; let legacy inverted records open for correction. Send only changed fields on edit. Explicitly clearing description sends an empty string; clearing a date or project sends JSON null. Reset category to the default, not a translated name. No-op saves disabled.
- REST creation defaults to `in-progress`, not the model's `pending`. Pending → Start; in-progress → Finish or Give up; completed/given-up → Restore to in-progress. Never chain Start + Give up. Although [Web actions](../../../../frontend/src/features/v2/components/TaskStatusActions.tsx) expose Give up for pending, the [service](../../../../backend/src/modules/tasks/task.service.ts) rejects it. On stale state reload the task and explain the conflict.

### B. Categories and projects

- Manage → list → detail with linked paged tasks → edit/delete. Offer create from each list. Open a linked task in the shared detail. Return to the previous list after delete and clear any now-invalid scope. Both forms require trimmed name 1–100 and description ≤500; surface duplicate-name errors inline. Do not silently seed missing defaults locally.
- Identify `Uncategorized` by its exact server name before localization. Disable all edits and deletion. Confirm that deleting another category reassigns tasks to the owner's default (or null if unavailable), never deletes them. Verify by refetch, not by assuming the ID.
- Projects have `#RRGGBB` color, `active|completed` and a server summary. Display counts and completion rate. Only enable Complete on a fresh active project with `summary.canComplete`; allow reopening via `active`. A nonempty project with only completed or given-up tasks qualifies; rate counts completed only. Never infer eligibility from loaded rows. Rejected completion refreshes the summary. Exclude completed projects for new assignments but preserve an existing unchanged link. Confirm deletion unlinks tasks, not deletes them.

### C. Calendar

- Default to month with selected-day agenda. Offer week and chronological timeline, previous/next period and Today. Week shows seven local days; timeline groups a month's due tasks by local date with period navigation. Show selected dates and counts accessibly. Tap a day to create with editable due date/time; tap a task for shared detail, edit, status and delete. Reschedule with an explicit date/time picker; edit endpoints to resize or clear a schedule. No drag-only operation or desktop grid requirement. Unscheduled tasks remain in Tasks.
- Group by `dueDate`, never `startDate`. Use `java.time` and the current IANA zone. A period is `[local start, next local start)`; REST comparisons are inclusive, so send the second boundary minus **1 ms**. Convert each boundary separately; never add 24 hours for a day. Send timestamps with explicit offsets or `Z`. Only `/today-deadlines` accepts `timeZone` here; it excludes terminal tasks and is not the calendar feed. Requery on zone change and recompute Today at local midnight/resume.
- Moving by day preserves local wall times and calendar-day span for both endpoints, including midnight starts; due-only stays due-only. Editing times explicitly changes only the chosen fields. Reject nonexistent DST times with a correction prompt; for overlaps show the chosen offset, preserve the existing offset if valid, otherwise choose the earlier occurrence. Compare resolved instants. A move across periods removes the old occurrence and refreshes both periods. See [Web date behavior](../../../../frontend/src/features/v2/calendar/calendarDragDates.ts).

### D. Shared states

Use lifecycle-aware StateFlow, localized resources and M0 semantic colors plus labels (pending neutral, in-progress blue, completed green, given-up amber). Minimum 48 dp targets; TalkBack names for icon actions, selected dates and disabled reasons. Keep save reachable with IME, large text and narrow widths. Distinguish initial loading, empty/create, no matches/reset, failure/retry, loading more, stale cache with last successful sync and refreshing with content. Never show a failed or partial fetch as zero tasks.

## 3. REST contract

Use M0's authenticated Retrofit client and existing refresh/revocation rules. Sources: [task routes](../../../../backend/src/modules/tasks/task.routes.ts), [validation](../../../../backend/src/modules/tasks/task.validation.ts), [controller](../../../../backend/src/modules/tasks/task.controller.ts), [categories](../../../../backend/src/modules/categories/category.service.ts), [projects](../../../../backend/src/modules/projects/project.service.ts), [Web dashboard](../../../../frontend/src/features/v2/pages/DashboardPage.tsx) and [calendar](../../../../frontend/src/features/v2/pages/CalendarPage.tsx).

| Resource under `/api` | Read | Write |
| --- | --- | --- |
| `tasks` | `GET /tasks` with optional `search` (≤200, literal title/description), `status`, `projectId` (ID or `standalone`), paired `startDate,endDate` on due time; `GET /tasks/:id` | POST collection without status; PUT item with changed fields; DELETE item |
| Task lifecycle | Refresh detail after conflict | PUT `/tasks/:id/start`, `/finish` or `/give-up` under the same ID, no payload; restore via PUT item `{ "status": "in-progress" }` |
| `categories` | GET collection/item; linked tasks via `GET /tasks/category/:categoryId` | POST collection, PUT/DELETE item; name and description only |
| `projects` | GET collection/item with summary; linked tasks via `GET /tasks?projectId=:id` | POST collection, PUT/DELETE item; name, description, color; status on update only |

- Task pages: `pageNo` from 1, `pageSize` 20 (100 for calendar; max 100), `{data, pageInfo:{pageNo,pageSize,totalCount,totalPage}}`. Keep server order for lists. Never send `categoryId` on the general list. Calendar follows all pages of its visible range, deduplicates IDs and sorts by due instant then ID. Bound traversal to the first reported page count; on inconsistent page metadata mark incomplete and offer fresh reload. No unbounded retries.
- Category/project lists are arrays; single GETs return documents. POST/PUT return `{message,task|category|project}`; DELETE needs only success. Decode Mongo `_id`, optional/null fields, populated `{_id,...}` or scalar relationship IDs; ignore extra fields, especially nested user data. Do not substitute agent DTOs using `id`. Normalize instants and keep only allowlisted workspace fields. Never send `userId`, summary, timestamps managed by the server or populated objects. Omit absent category on create, use `uncategorized` on reset. Distinguish omitted start (server default) from explicitly absent start (`null`).
- Keep validation and duplicate errors near the field. For inaccessible/missing detail remove stale access and refresh parent; distinguish missing assignment from missing task. Do not sign out on ordinary domain errors. Terminal auth failure follows M0. Never log request bodies, search terms or personal data.

## 4. Consistency, privacy and recovery

1. Migrate `orbit.db` v1 → v2 without destructive fallback, retaining `sync_metadata`. Normalize task, category and project rows by `(ownerId,id)`. Store ordered task query membership by owner, canonical filter/range/zone, page size, page and position. Record successful timestamps and page metadata including empty results. Exact query hits only; never filter a partial list and call it complete. A list refresh replaces membership, not unrelated entities. Parent collection snapshots replace only that owner's collection. Bound cached task queries to the 20 most recently refreshed per owner; prune unreferenced rows except the open detail. No raw search text in keys (hash canonical keys).
2. Read only under `Authenticated(user,sessionRevision)`. Observe owner-scoped Room flows; revalidate on entry, pull-to-refresh and reconnect. Keep last good data on failure; label incomplete coverage. Stage multi-page calendar reads until complete before replacing a good snapshot. Offline in an established session allows cached browsing only, with writes disabled and an explanation. A cold offline launch remains on M0 BootstrapError with Retry/Sign out; never infer identity from Room. Online cold restart can reuse the same owner's cache after `/auth/me`.
3. Bind every request, observer, overlay and write to owner and revision. Serialize session invalidation with final cache commits; cancel obsolete work and reject late responses even for the same owner after re-login. No lock held across HTTP. On logout, self-delete or terminal revocation clear overlays, membership, entities and metadata through `SessionCacheCleaner`; preserve theme/language. Prevent old data resurfacing even if cleanup fails (block reuse until cleanup succeeds).
4. Optimistic task create/edit/delete/status/schedule use an in-memory per-task overlay shared by both tabs; use unique local creation IDs. Show creates as pending separately from authoritative page counts. Only one pending operation per item; independent rows may proceed. Hide deleted/nonmatching rows, update visible matching rows and calendar days, and mark affected summaries stale. Cancel or fence pre-mutation reads. On success replace with server data, invalidate affected queries and project summaries, refresh visible scopes and mark others stale. On rejection remove only that operation, preserving other successes. A timeout after send is an unknown outcome: reconcile by refresh before another submission, never automatically replay POST or claim failure/success without evidence.
5. Parent writes wait for confirmation. On delete invalidate affected task memberships, details, pickers and summaries together, then reload. Never keep a deleted parent selectable. A confirmed write followed by failed refresh is saved-but-stale, not a failed write. Revalidate on return from background; no realtime multi-client guarantee.

## 5. Acceptance and evidence

| ID | Observable gate |
| --- | --- |
| A1 | Search, status, standalone/project and category pages return correct IDs beyond page 1. Rapid query changes cannot restore stale rows. Empty, no matches and retry differ. |
| A2 | Create, read, edit, clear fields, start a seeded pending task, finish, restore, give up and delete from both entry points. No duplicate submits. A failure rolls back across tabs without undoing another success. |
| A3 | Category and project CRUD preserve tasks after deletion. Protected default, duplicate names, active/completed assignment, empty versus mixed terminal summaries and reopen behave as specified. |
| A4 | Week/month/timeline agree across midnight, month/year boundaries, Asia/Ho_Chi_Minh and America/New_York DST changes. More than 100 tasks, failed page 2, moving, resizing and unscheduling never give a falsely complete calendar. |
| A5 | Upgrade v1, cached empty vs missing, offline browsing, failed refresh, reconnect, process restart, account switch, late response, failed cleanup and revocation show no cross-session data. |
| A6 | EN/VI, light/dark, large text, IME, TalkBack, rotation, back navigation and M0 auth/profile pass; module boundaries and both debug builds pass. |

Use JVM, MockWebServer, Room/Robolectric and Compose tests plus live dev APK against a disposable local backend on emulator/device. Record exact commands, observed outcomes, evidence and gaps in the M1 review only after execution. No release or parity claim from planning alone.
