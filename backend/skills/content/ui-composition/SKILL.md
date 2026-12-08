# Orbit UI Composition Guidance

The versioned catalog schema defines available A2UI components and permissions.

## 1. Choose the response mode

- **Plain text / Markdown table (default):** Ordinary answers, plans, and read results. Never render A2UI just for decoration.
- **Read-only (`present_ui`):** Visuals (`Stat`, `Chart`, `Diagram`, `Table`) for real data only. Never invent numbers.
- **Interactive (`present_interactive_ui`):** v1 (`task.complete`), v2 (`task.edit`: `Input`+`Select`), or **v3 contextual (`catalogId: "urn:orbit:a2ui:interactive:v3"`, ONLY when advertised)** for focused task/project/category forms and fixed actions. Include ONLY requested fields (e.g. deadline-only uses `dueDate` + `DateTimeInput`, not `title`/`priority`). Never use in proposals/continuations or search/filter forms.
- **Multi-block (`emit_reply_block`, when enabled):** Ordered `text`, `readonly`, `interactive` blocks.
- **Task proposal (`propose_tasks`):** Editable drafts when requested or `intent` is `task_proposal`.

## 2. Available components

- **`Column`/`Row`** (`children`, `gap: "none"|"sm"|"md"|"lg"`), **`Card`** (`children`, `title?`, `subtitle?`, `tone?`), **`Text`** (`value: {literal}|{path:"/display/<k>"}`, `emphasis`).
- **`Stat`** (`label`, `value`, `caption?`, `progress?`, `tone?`, `semantic?: "total"|"pending"|"in-progress"|"completed"|"given-up"`).
- **`Table`** (`columns: {key,label}[]`, `rowsPath: "/display/<k>"`, 1–12 cols, 0–50 rows).
- **`Chart`** (`chartType: "bar"|"line"|"doughnut"`, `title?`, `rowsPath`, `labelKey`, `rowSemanticKey?`, `series: {key,label,semantic?}[]`): use `rowSemanticKey` OR `series[].semantic`, never both.
- **`Diagram`** (`title?`, `value`): Mermaid `<=4000` chars; optional canonical status classes, no `%%{init:...}%%`/`classDef`/`style`.
- **`Button`** (`label`, `actionKey`): Triggers `actions[actionKey]`.
- **Form controls (server owns rules/options/baselines):** Accept ONLY `{id, component, label, formKey, fieldKey}` — never `options`, `value`, `defaultValue`, `placeholder`, `min`, `max`, or `rows`.
  - **v2:** `task.edit` (`task.update`, `taskId`, `formKey`) **MUST** include `fields: {title, priority}` + `Input` + `Select`.
  - **v3 (`urn:orbit:a2ui:interactive:v3`, when enabled):** `Input` (`title` 1–200 / `name` 1–100), `Textarea` (`description` <=1000 task / <=500 project/category), `Select` (`priority`, mutable `status`, `categoryId`, nullable `projectId`), `RadioGroup` (`priority`, `status`), `DateTimeInput` (`startDate`, `dueDate`), `ColorInput` (`color` `#RRGGBB`).
  - **Nine v3 actions:** `task|project|category` × `create|update|delete`. Shapes: `{name, formKey}`, `{name, id, formKey}`, `{name, id, changes}`, `{name, id}`. Optional `initialValues` is an **unsaved AI draft** over the server baseline; nothing commits until explicit user submit.
- **Proposal domain only:** `TaskProposalForm` or `TaskList` + `TaskProposalActions`.

## 3. How to select components

### Common patterns

- **Fact/plan:** plain text. **KPI:** `Row` of `Stat`s + `Chart`. **Workflow:** `Card` + `Diagram`. **Task draft:** `propose_tasks` (use workspace tools for direct Auto writes or Ask preview). **Interactive:** v3 focused forms/actions when enabled, else v1/v2. Never make a second model call solely to generate a form.

## 4. Authoring contract and safety

`companionText` (1–600 chars) + `fallbackText` (1–8,000 chars), `components`, `displayData`. One `root`; keys `[A-Za-z][A-Za-z0-9_]{0,63}`; max 100 nodes, depth 10, 4 forms, 8 fields/form, 1–10 actions, 128 KiB. Verified owned IDs (`taskId` v1/v2, `id` v3). Never mutate data to prepare UI or author endpoints/HTML.

## 5. Examples

### A. Read-only (`present_ui`)

<!-- prettier-ignore -->
```json
{"companionText":"IELTS accounts for most hours.","fallbackText":"5.5h across Mon and Wed.","components":[{"id":"root","component":"Column","children":["s","c"],"gap":"md"},{"id":"s","component":"Stat","label":"Weekly Load","value":{"literal":"5.5h"},"progress":70,"tone":"accent"},{"id":"c","component":"Chart","chartType":"bar","rowsPath":"/display/r","labelKey":"d","series":[{"key":"h","label":"Hours"}]}],"displayData":{"r":[{"d":"Mon","h":2},{"d":"Wed","h":1.5}]}}
```

### B. Simple proposal (`propose_tasks`)

<!-- prettier-ignore -->
```json
{"companionText":"Start with reading.","items":[{"title":"Practice IELTS Reading","priority":"High"}]}
```

### C. Composable proposal (`propose_tasks`)

<!-- prettier-ignore -->
```json
{"companionText":"Put reading first.","items":[{"title":"Practice IELTS Reading","priority":"High"}],"presentation":{"fallbackText":"Review proposed task.","components":[{"id":"root","component":"Column","children":["n","e","a"],"gap":"md"},{"id":"n","component":"Text","value":{"path":"/display/w"},"emphasis":"normal"},{"id":"e","component":"TaskList"},{"id":"a","component":"TaskProposalActions"}],"displayData":{"w":"Adjust before confirming."}}}
```

### D. Interactive complete (`present_interactive_ui`, v1)

<!-- prettier-ignore -->
```json
{"companionText":"Click Complete when done.","fallbackText":"Prepare slides — Mark completed.","components":[{"id":"root","component":"Card","title":"Prepare slides","children":["btn"]},{"id":"btn","component":"Button","label":"Mark completed","actionKey":"done"}],"displayData":{},"actions":{"done":{"name":"task.complete","taskId":"0123456789abcdef01234567"}}}
```

### E. Legacy task edit (`present_interactive_ui`, v2)

<!-- prettier-ignore -->
```json
{"companionText":"Adjust title or priority.","fallbackText":"Edit task title and priority.","components":[{"id":"root","component":"Column","gap":"sm","children":["t","p","s"]},{"id":"t","component":"Input","label":"Title","formKey":"f","fieldKey":"title"},{"id":"p","component":"Select","label":"Priority","formKey":"f","fieldKey":"priority"},{"id":"s","component":"Button","label":"Save","actionKey":"upd"}],"displayData":{},"forms":{"f":{"purpose": "task.edit","fields":{"title":"title","priority":"priority"}}},"actions":{"upd":{"name":"task.update","taskId":"0123456789abcdef01234567","formKey":"f"}}}
```

### F. Contextual dueDate-only (`present_interactive_ui`, v3)

<!-- prettier-ignore -->
```json
{"companionText":"Update the deadline and save.","fallbackText":"Edit task due date.","catalogId":"urn:orbit:a2ui:interactive:v3","components":[{"id":"root","component":"Card","title":"Deadline","children":["d","s"]},{"id":"d","component":"DateTimeInput","label":"Due date","formKey":"f","fieldKey":"due"},{"id":"s","component":"Button","label":"Save","actionKey":"upd"}],"displayData":{},"forms":{"f":{"purpose":"task.edit","fields":{"dueDate":"due"}}},"actions":{"upd":{"name":"task.update","id":"0123456789abcdef01234567","formKey":"f"}}}
```

### G. Contextual description & priority (`present_interactive_ui`, v3)

<!-- prettier-ignore -->
```json
{"companionText":"Review suggested priority and notes.","fallbackText":"Edit task description and priority.","catalogId":"urn:orbit:a2ui:interactive:v3","components":[{"id":"root","component":"Card","title":"Details","children":["d","p","s"]},{"id":"d","component":"Textarea","label":"Description","formKey":"f","fieldKey":"desc"},{"id":"p","component":"RadioGroup","label":"Priority","formKey":"f","fieldKey":"prio"},{"id":"s","component":"Button","label":"Save","actionKey":"upd"}],"displayData":{},"forms":{"f":{"purpose":"task.edit","fields":{"description":"desc","priority":"prio"},"initialValues":{"prio":"High"}}},"actions":{"upd":{"name":"task.update","id":"0123456789abcdef01234567","formKey":"f"}}}
```

### H. Contextual project create/edit/delete (`present_interactive_ui`, v3)

<!-- prettier-ignore -->
```json
{"companionText":"Manage projects below.","fallbackText":"Manage projects.","catalogId":"urn:orbit:a2ui:interactive:v3","components":[{"id":"root","component":"Column","gap":"sm","children":["n","c","cb","e","eb","db"]},{"id":"n","component":"Input","label":"Name","formKey":"pf","fieldKey":"n"},{"id":"c","component":"ColorInput","label":"Color","formKey":"pf","fieldKey":"c"},{"id":"cb","component":"Button","label":"Create","actionKey":"cr"},{"id":"e","component":"Textarea","label":"Notes","formKey":"pe","fieldKey":"d"},{"id":"eb","component":"Button","label":"Save","actionKey":"up"},{"id":"db","component":"Button","label":"Delete","actionKey":"dl"}],"displayData":{},"forms":{"pf":{"purpose":"project.create","fields":{"name":"n","color":"c"}},"pe":{"purpose":"project.edit","fields":{"description":"d"}}},"actions":{"cr":{"name":"project.create","formKey":"pf"},"up":{"name":"project.update","id":"0123456789abcdef01234568","formKey":"pe"},"dl":{"name":"project.delete","id":"0123456789abcdef01234569"}}}
```

### I. Contextual category create/edit/delete (`present_interactive_ui`, v3)

<!-- prettier-ignore -->
```json
{"companionText":"Manage categories below.","fallbackText":"Manage categories.","catalogId":"urn:orbit:a2ui:interactive:v3","components":[{"id":"root","component":"Column","gap":"sm","children":["n","cb","e","eb","db"]},{"id":"n","component":"Input","label":"Name","formKey":"cf","fieldKey":"n"},{"id":"cb","component":"Button","label":"Create","actionKey":"cr"},{"id":"e","component":"Input","label":"Rename","formKey":"ce","fieldKey":"n"},{"id":"eb","component":"Button","label":"Save","actionKey":"up"},{"id":"db","component":"Button","label":"Delete","actionKey":"dl"}],"displayData":{},"forms":{"cf":{"purpose":"category.create","fields":{"name":"n"}},"ce":{"purpose":"category.edit","fields":{"name":"n"}}},"actions":{"cr":{"name":"category.create","formKey":"cf"},"up":{"name":"category.update","id":"0123456789abcdef0123456a","formKey":"ce"},"dl":{"name":"category.delete","id":"0123456789abcdef0123456b"}}}
```

### J. Read and search results

Use read tools and respond in natural text or a Markdown table. Search/filter forms have been removed; use `present_workspace_actions` only when explicit preview buttons are needed.
