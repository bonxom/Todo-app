# Orbit UI Composition Guidance

The versioned catalog schema defines the available A2UI components and permissions.

## 1. Choose the response mode

- **Plain text or Markdown table (default):** Ordinary answers, explanations, conversational plans, and task/project/category read results. Do not render A2UI just for decoration.
- **Read-only UI (`present_ui`):** Use only when structured visuals (`Stat`, `Chart`, `Diagram`, `Table`) meaningfully clarify real data, metrics, schedules, or system flows. Never invent numbers.
- **Interactive UI (`present_interactive_ui`):** Existing owned tasks (`Button` -> `task.complete`; when forms enabled, `Input`/`Select` + `task.update`). Never in proposals/continuations or for search/filter forms.
- **Multi-block (`emit_reply_block`, when enabled):** Ordered `text`, `readonly`, `interactive` blocks before finishing.
- **Task proposal (`propose_tasks`):** Editable drafts when the user explicitly requests task suggestions/review or `intent` is `task_proposal`. Omit `presentation` unless visuals aid confirmation.

## 2. Available components

- **`Column` / `Row`** (`children`, `gap: "none"|"sm"|"md"|"lg"`): Vertical root vs 2–3 peer `Stat`/`Card`.
- **`Card`** (`children`, `title?`, `subtitle?`, `tone?: "default"|"accent"|"muted"`): Group nodes.
- **`Text`** (`value: {literal}|{path:"/display/<k>"}`, `emphasis: "normal"|"muted"|"heading"`).
- **`Stat`** (`label`, `value`, `caption?`, `progress?: 0..100`, `tone?: "default"|"accent"|"success"|"warning"|"danger"`, `semantic?: "total"|"pending"|"in-progress"|"completed"|"given-up"`): Use `semantic` for task-status KPIs (`total`/`pending` neutral, `in-progress` blue, `completed` green, `given-up` amber) regardless of language.
- **`Table`** (`columns: {key,label}[]`, `rowsPath: "/display/<k>"`): 1–12 cols, 0–50 rows.
- **`Chart`** (`chartType: "bar"|"line"|"doughnut"`, `title?`, `rowsPath`, `labelKey`, `rowSemanticKey?`, `series: {key,label,semantic?}[]`): For task-status breakdown charts, set `rowSemanticKey` (on single-series `bar`/`doughnut`, where every row carries canonical role `"total"|"pending"|"in-progress"|"completed"|"given-up"`) or `series[].semantic` (on `bar`/`line`). Never use both together, and leave generic categorical/project charts unannotated.
- **`Diagram`** (`title?`, `value`): Mermaid (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`), `<=4000` chars. For task-workflow nodes with known status, you may attach canonical classes `status-pending`, `status-in-progress`, `status-completed`, or `status-given-up`; never author `%%{init:...}%%`, `classDef`, or `style` color overrides.
- **`Button`** (`label` 1–120 chars, `actionKey`): Triggers `actions[actionKey]`.
- **Forms (when enabled):** `Input`, `Select`, `Slider` accept ONLY `{id, component, label, formKey, fieldKey}` — **never** `options`, `value`, `defaultValue`, `placeholder`, `min`, `max`, or `rows` (server supplies seeds/options/validators and rejects extra props).
  - `task.edit` (`task.update`, `taskId`, `formKey`): **MUST** include BOTH `fields: {title, priority}` AND render BOTH `Input` (`title`) + `Select` (`priority`) in the form, even when editing only priority or title.
- **Proposal domain only:** `TaskProposalForm` or `TaskList` + `TaskProposalActions`.

## 3. How to select components

### Common patterns

- **Fact or conversational plan:** plain text. **KPI:** `Row` of `Stat`s + `Chart` (only when real numbers benefit from visual comparison). **Workflow:** `Card` + `Diagram`. **Requested task draft:** `propose_tasks` (use workspace write tools for direct explicit task creation). **Rich tasks:** visuals + `TaskList` + `TaskProposalActions`. **Interactive:** `Button` (`task.complete`), or `v2` form when editing.

## 4. Authoring contract and safety

UI tools take top-level `companionText` (1–600 chars) + `fallbackText` (1–8,000 chars), `components`, `displayData`.

- Write the user-facing takeaway once in `companionText` in the user's language; avoid repeating identical paragraphs inside the surface.
- One `root`; every other node has one parent; no cycles/duplicates/dangling refs. Keys `[A-Za-z][A-Za-z0-9_]{0,63}`; max **100 nodes**, **depth 10**.
- `present_ui`: no task/`Button`/actions. `present_interactive_ui`: verified `taskId` from read tools, **1–10 `actions`**. Never mutate tasks just to render UI; never author IDs/revisions/endpoints/HTML. Limits: **128 KiB**, **16 A2UI messages**.

## 5. Examples

### A. Read-only dashboard (`present_ui`)

```json
{
  "companionText": "IELTS accounts for most hours this week.",
  "fallbackText": "5.5h across Monday and Wednesday.",
  "components": [
    {
      "id": "root",
      "component": "Column",
      "children": ["s", "c"],
      "gap": "md"
    },
    {
      "id": "s",
      "component": "Stat",
      "label": "Weekly Load",
      "value": { "literal": "5.5h" },
      "progress": 70,
      "tone": "accent"
    },
    {
      "id": "c",
      "component": "Chart",
      "chartType": "bar",
      "rowsPath": "/display/r",
      "labelKey": "d",
      "series": [{ "key": "h", "label": "IELTS (h)" }]
    }
  ],
  "displayData": {
    "r": [
      { "d": "Mon", "h": 2 },
      { "d": "Wed", "h": 1.5 }
    ]
  }
}
```

### B. Simple task proposal (`propose_tasks`)

```json
{
  "companionText": "Start with reading then a workout.",
  "items": [
    { "title": "Practice IELTS Reading", "priority": "High" },
    { "title": "Upper-body workout", "priority": "Medium" }
  ]
}
```

### C. Composable task proposal (`propose_tasks`)

```json
{
  "companionText": "Put reading first while focus is fresh.",
  "items": [{ "title": "Practice IELTS Reading", "priority": "High" }],
  "presentation": {
    "fallbackText": "Review and confirm the proposed task.",
    "components": [
      {
        "id": "root",
        "component": "Column",
        "children": ["n", "e", "a"],
        "gap": "md"
      },
      {
        "id": "n",
        "component": "Text",
        "value": { "path": "/display/why" },
        "emphasis": "normal"
      },
      { "id": "e", "component": "TaskList" },
      { "id": "a", "component": "TaskProposalActions" }
    ],
    "displayData": { "why": "Adjust before confirming." }
  }
}
```

### D. Interactive task completion (`present_interactive_ui`, v1)

```json
{
  "companionText": "Click Complete when done.",
  "fallbackText": "Prepare slides — Mark completed.",
  "components": [
    {
      "id": "root",
      "component": "Card",
      "title": "Prepare slides",
      "children": ["txt", "btn"]
    },
    {
      "id": "txt",
      "component": "Text",
      "value": { "path": "/display/s" },
      "emphasis": "normal"
    },
    {
      "id": "btn",
      "component": "Button",
      "label": "Mark completed",
      "actionKey": "done"
    }
  ],
  "displayData": { "s": "Ready to complete from chat." },
  "actions": {
    "done": { "name": "task.complete", "taskId": "0123456789abcdef01234567" }
  }
}
```

### E. Interactive task edit form (`present_interactive_ui`, v2 forms enabled)

```json
{
  "companionText": "Adjust the title or priority below and save.",
  "fallbackText": "Edit form for task (title and priority).",
  "components": [
    {
      "id": "root",
      "component": "Column",
      "gap": "sm",
      "children": ["t", "p", "save"]
    },
    {
      "id": "t",
      "component": "Input",
      "label": "Title",
      "formKey": "f",
      "fieldKey": "title"
    },
    {
      "id": "p",
      "component": "Select",
      "label": "Priority",
      "formKey": "f",
      "fieldKey": "priority"
    },
    {
      "id": "save",
      "component": "Button",
      "label": "Save",
      "actionKey": "upd"
    }
  ],
  "displayData": {},
  "forms": {
    "f": {
      "purpose": "task.edit",
      "fields": { "title": "title", "priority": "priority" }
    }
  },
  "actions": {
    "upd": {
      "name": "task.update",
      "taskId": "0123456789abcdef01234567",
      "formKey": "f"
    }
  }
}
```

### F. Read and search results

Use ordinary read tools to obtain actual data. Respond directly in natural text or a Markdown table. Search/filter forms have been removed; never generate a tasks.preview form, query Slider, prerequisite filtering UI, or a fixed result grid. Use present_workspace_actions only when useful action controls are explicitly needed; it binds typed workspace commands for a direct user click without mutating during preparation.
