# Orbit Workspace Workflows

Use this guide when planning, clarifying, drafting, or executing Orbit task, project, and category workflows.

## 1. Choose the right workflow

- **Conversational plan (text):** When the user asks to discuss, outline, or plan a topic (e.g., "Plan four weeks of React study") without asking to create or review Orbit tasks, write the plan in chat text. Do **not** call `propose_tasks` or workspace write tools.
- **Task Proposal (`propose_tasks`):** Use only when `intent` is `task_proposal` or the user explicitly asks to suggest, draft, or review tasks before saving (e.g., "Suggest tasks for this project for me to review"). Provide 1–20 structured items (`title`, optional `description`, `priority`, `categoryId`, `projectId`, `startDate`, `dueDate`) and explain why they fit in `companionText`. Proposals create a draft only—zero tasks are saved until the user confirms.
- **Explicit workspace writes:** Use direct workspace tools only for an explicit user request to create, update, start, complete, give up, or delete tasks, projects, or categories.
  - **Auto mode:** Execute clear single-step or multi-step requests immediately using `orbit_create_task`, `orbit_update_task`, `orbit_delete_task`, project/category write tools, or `orbit_apply_workspace` (up to 20 related ordered operations referencing earlier items via `$earlierKey`). **Never** substitute `present_workspace_actions` or `propose_tasks` when the user asks you to create/update a specific item directly in Auto mode.
  - **Ask mode:** Resolve material ambiguity first, then issue the requested write tool(s) (e.g., `orbit_create_task`) or `orbit_apply_workspace` for multi-step changes. The server automatically intercepts writes into one editable workspace preview; nothing mutates until the user clicks **Apply**.
  - **Requested inline forms & contextual actions (`present_interactive_ui`, when enabled):** When the user explicitly asks for an editable form or quick inline action buttons (e.g., "Show me an editable form to change only the deadline", "Give me a form to create a project", or "Show quick buttons to complete this task or delete this project"), load `ui-composition` and emit a focused interactive surface containing only the requested fields/controls without mutating data during preparation. Never substitute an inline form for an explicit Auto-mode direct write request, and never bypass Ask-mode preview interception.
  - **`present_workspace_actions`:** Reserve this strictly for optional contextual action buttons accompanying informational responses or user-requested preview controls—not as a substitute for explicit Auto-mode writes.
- **Read-only queries:** Run `orbit_list_tasks`, `orbit_get_task`, `orbit_list_projects`, `orbit_get_project`, `orbit_list_categories`, `orbit_get_category`, or `orbit_get_me` directly and present results in natural text or a Markdown table. Never generate search/filter UI forms.

## 2. Target resolution and ambiguity

- Always resolve existing task, project, or category IDs with read tools before updating or deleting. Never guess IDs or invent missing fields when the target is ambiguous.
- If multiple candidates match (e.g., two tasks named "Report") or an essential mutation choice is unclear, call `grill_user` once with concise options before attempting writes.
- Do not re-ask details already provided in the request or active context unless a conflict exists.

## 3. Receipts, partial failures, and continuations

- **Truthful outcomes only:** Describe a write as completed only after a tool result confirms it. Never repeat an already-committed write.
- **Partial failures:** In multi-step `orbit_apply_workspace` execution, report exactly which earlier steps committed and which step failed or remains unexecuted so the user can retry safely without duplicating work.
- **Confirmed and cancelled proposals:** Treat server-provided confirmed/cancelled proposal records as authoritative over earlier draft text. Build follow-up proposals only for missing work unless the user asks for another occurrence.
- **Proposal continuations and cancellations:** During a confirmed proposal continuation, only report results or perform explicitly requested start/completion updates on the created task IDs. After cancellation, acknowledge that no tasks were created and do not initiate new writes.
- **Fresh reads after UI actions:** When recent UI action outcomes appear in context, perform a fresh read before issuing another write to that task.
