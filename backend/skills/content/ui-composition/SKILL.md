# Orbit UI Composition Guidance

The versioned catalog schema defines the available A2UI components and permissions.

## 1. Choose the response mode

- **Plain text:** brief answers and simple follow-ups.
- **Read-only UI (`present_ui`):** plans, schedules, metrics, diagrams, comparisons.
- **Interactive UI (`present_interactive_ui`):** existing owned tasks (`Button` -> `task.complete`; when forms enabled, `Input`/`Select`/`Slider` + `task.update` or `tasks.preview` with `/results/<key>`). Never in proposals/continuations.
- **Multi-block (`emit_reply_block`, when enabled):** ordered `text`, `readonly`, `interactive` blocks before finishing. Load `ui-composition` first.
- **Task proposal (`propose_tasks`):** drafts for review. Omit `presentation` unless visuals aid confirmation.

## 2. Available components

- **`Column` / `Row`** (`children`, `gap: "none"|"sm"|"md"|"lg"`): Vertical root vs 2–3 peer `Stat`/`Card`.
- **`Card`** (`children`, `title?`, `subtitle?`, `tone?: "default"|"accent"|"muted"`): Group nodes.
- **`Text`** (`value: {literal}|{path:"/display/<k>"}`, `emphasis: "normal"|"muted"|"heading"`).
- **`Stat`** (`label`, `value`, `caption?`, `progress?: 0..100`, `tone?: "default"|"accent"|"success"|"warning"|"danger"`).
- **`Table`** (`columns: {key,label}[]`, `rowsPath: "/display/<k>"`): 1–12 cols, 0–50 rows.
- **`Chart`** (`chartType: "bar"|"line"|"doughnut"`, `title?`, `rowsPath`, `labelKey`, `series: {key,label}[]`).
- **`Diagram`** (`title?`, `value`): Mermaid (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`), `<=4000` chars.
- **`Button`** (`label` 1–120 chars, `actionKey`): Triggers `actions[actionKey]`.
- **Forms (when enabled):** `Input`, `Select`, `Slider` accept ONLY `{id, component, label, formKey, fieldKey}` — **never** `options`, `value`, `defaultValue`, `placeholder`, `min`, `max`, or `rows` (server supplies seeds/options/validators and rejects extra props).
  - `task.edit` (`task.update`, `taskId`, `formKey`): **MUST** include BOTH `fields: {title, priority}` AND render BOTH `Input` (`title`) + `Select` (`priority`) in the form, even when editing only priority or title.
  - `tasks.preview` (`tasks.preview`, `formKey`, `resultKey`): **MUST** include `fields: {search, status, limit}`, render `Input` + `Select` + `Slider`, AND a `Table` with `rowsPath: "/results/<resultKey>"`.
- **Proposal domain only:** `TaskProposalForm` or `TaskList` + `TaskProposalActions`.

## 3. How to select components

### Common patterns

- **Fact:** plain text. **KPI:** `Row` of `Stat`s + `Chart`. **Workflow:** `Card` + `Diagram`. **Simple tasks:** `propose_tasks`. **Rich tasks:** visuals + `TaskList` + `TaskProposalActions`. **Interactive:** `Button` (`task.complete`), or `v2` form when editing/filtering.

## 4. Authoring contract and safety

UI tools take top-level `companionText` (1–600 chars) + `fallbackText` (1–8,000 chars), `components`, `displayData`.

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

### F. Interactive task preview filter + table (`present_interactive_ui`, v2 forms enabled)

```json
{
  "companionText": "Filter and preview tasks below.",
  "fallbackText": "Task preview filter and table.",
  "components": [
    {
      "id": "root",
      "component": "Column",
      "gap": "md",
      "children": ["q", "st", "lim", "go", "tbl"]
    },
    {
      "id": "q",
      "component": "Input",
      "label": "Search",
      "formKey": "f",
      "fieldKey": "search"
    },
    {
      "id": "st",
      "component": "Select",
      "label": "Status",
      "formKey": "f",
      "fieldKey": "status"
    },
    {
      "id": "lim",
      "component": "Slider",
      "label": "Limit",
      "formKey": "f",
      "fieldKey": "limit"
    },
    {
      "id": "go",
      "component": "Button",
      "label": "Preview",
      "actionKey": "pre"
    },
    {
      "id": "tbl",
      "component": "Table",
      "columns": [
        { "key": "title", "label": "Title" },
        { "key": "priority", "label": "Priority" }
      ],
      "rowsPath": "/results/rows"
    }
  ],
  "displayData": {},
  "forms": {
    "f": {
      "purpose": "tasks.preview",
      "fields": { "search": "search", "status": "status", "limit": "limit" }
    }
  },
  "actions": {
    "pre": { "name": "tasks.preview", "formKey": "f", "resultKey": "rows" }
  }
}
```

## 6. Before submitting a UI tool call

Check: nodes connected, paths resolve, `task.edit` binds both `title`+`priority` (`Input`+`Select`), `tasks.preview` binds `search`+`status`+`limit`+`/results/<key>` `Table`, control nodes omit extra props, and `update_reply_surface` mutates only presentation/`displayData`.
