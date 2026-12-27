# On-demand attachment reading and search

Date: 2026-12-27 · Branch: `feat/read_attachment` · Base: `origin/main` at `46914c5`

## 1. Release contract

Ship `read_attachment` and `search_attachment` together for TXT, Markdown, CSV and text-bearing PDF in Orbit chat. Raise the shared agent limit from **5 to 20 tool-enabled rounds per turn**. Reading, search and the new loop limit are one release, not separate V1/V2 rollouts. Both chat interfaces use the same backend.

A user can ask “What is the deadline in the attached contract?” The agent sees metadata, searches for relevant words, reads the matching pages, then answers with the filename and page numbers. For short notes it can read directly. A follow-up can re-read without re-uploading. Never claim a complete review based on snippets, a partial scan or a failed call.

**Why tools:** Inlining up to four files consumes context even when irrelevant; a first-file shortcut makes behavior depend on upload order. Reading alone forces sequential scans. Search and read therefore share one extraction model and stable source locations. Upload stays fast, with no parsing, embeddings or model call at upload time.

**Non-goals:** DOCX/XLSX and new upload types, OCR or rendering scanned PDFs, remote URLs, web/email attachments, semantic or cross-document search, a public MCP/REST file reader, a persistent index, new storage objects or a new document viewer. Images remain exclusive to `analyze_image`.

## 2. Discovery and access

- Preserve the private upload, download, deletion and transactional binding contracts, including 4 files per message and 10 MiB per file. No database migration or new client request fields.
- Pass only `id`, `name`, `mimeType`, `size`, `kind` and, for documents, `unit` as untrusted metadata. Kinds: `document`, `image`, `unsupported`. The current message is distinct from earlier files. Include up to 8 most recent distinct earlier documents, newest first, even if history compaction removed their messages. Prefer the prior turns already loaded; if that window is full and insufficient, query older attached metadata by owner and conversation. Never silently choose between ambiguous filenames; ask the user. If no usable reference remains, request reattachment.
- Offer both internal tools only with a conversation and discoverable documents in Auto, Ask and explicit task proposals. Honor continuation filters and suggestion-only openings. Reject invented, unadvertised or stale calls before I/O. Reserve the two names against connector collisions. Do not add tools to `/mcp` or capability grants to personal skills.
- `chat` (L5) owns tool declarations, policy, loop, progress and history. `attachments` (L4) owns classification, queries, authorization, bounded object reads, parsing, pagination and search. Only import across modules via `index.js`; no new reverse dependency.
- On **every** call, including continuation and cache hits, derive `userId` and `conversationId` from authenticated server context. Resolve `repository.get(userId, conversationId, attachmentId)`, require `state === "attached"`, and verify the stored MIME. Never accept paths, bucket keys, user IDs or URLs from the model. Missing, foreign, wrong-conversation and non-attached records are indistinguishable. The object key never leaves `attachments`.

## 3. Internal tool contract

Use strict Zod objects and matching function schemas (`additionalProperties: false`). All positions are positive, 1-based integers except `offset`, a zero-based Unicode code-point index within the extracted unit. Unknown fields, conflicting selectors, fractions, reversed ranges and invalid UUIDs fail before storage. Ranges are inclusive.

```ts
type Cursor = { unit: number; offset: number };
type ReadArgs = {
  attachmentId: string;
  start?: number;
  end?: number;
  cursor?: Cursor;
};
type SearchArgs = {
  attachmentId: string;
  query: string;
  cursor?: Cursor;
};
```

`start` and `end` always use the advertised unit: `line`, `record` or `page`. For example, `read_attachment({attachmentId, start: 3, end: 5})` reads PDF pages 3–5 in one call if they fit. A single uniform range avoids ambiguous combinations of `pages`, `startLine` and `row`. Disjoint ranges require separate calls.

### 3.1 Common response

```ts
type WindowResult = {
  ok: true;
  attachmentId: string;
  name: string;
  unit: "line" | "record" | "page";
  total: number | null;
  items: { unit: number; offset: number; text: string; partial: boolean }[];
  hasMore: boolean;
  nextCursor: Cursor | null;
  unreadablePages: number[];
  untrusted: true;
};
type Failure = { ok: false; code: string; message: string };
```

`total` counts source units, not hits. Return `null` until known; do not scan to EOF just to count. `items` are ordered excerpts for reads and matching snippets for search. Never include binary data, base64, parser objects or credentials. A successful empty search is not an error. A partial or unreadable document is not a definitive no-match.

`hasMore` means unreturned work **within the requested range** (search: remaining units to inspect), not necessarily more matches. It is true exactly when `nextCursor` is non-null. Replay the same arguments plus that cursor; a cursor never conveys authority. Validate bounds against the selected source and range. Each generated cursor strictly advances, identifying the first unconsumed position. No empty repeating windows. On exhausted budget return an explicit error rather than a non-advancing cursor.

### 3.2 Read

Default `start` to 1 and omitted `end` to EOF. Clamp an overshooting end; reject a start beyond EOF. A cursor must fall within the selected range; nonzero offsets must be strictly inside the unit. Return the entire selection if it fits. Otherwise limit each call to 12,000 source code points, 500 text lines/CSV records or 10 PDF pages, whichever applies first. An oversized unit is split without breaking Unicode; mark split pieces `partial`, and resume inside the same unit. Do not silently skip the rest of a long line, quoted CSV record or PDF page. `offset` is relative to the canonical extracted text, never a byte offset into storage.

### 3.3 Search

`query` is trimmed, 1–200 code points, single-line, literal, case-insensitive, NFC-normalized and accent-sensitive. No regex or query language. Compare within each canonical unit, not across units. Return the first match per matching unit, in source order, with up to 320 code points of surrounding text **including the match**, its source unit and the excerpt's starting offset. Mark clipped snippets `partial`. Return at most 20 hits per call. Search cursors always use offset 0, starting at the next uninspected unit. Count inspected units, not just hits: at most 10,000 lines/records or 25 PDF pages per search call. Even a zero-hit window may have a next cursor. Do not report absence until the scan finishes and coverage is complete.

Use `search_attachment` for targeted questions in large files and `read_attachment` to verify context. Example: a hit on record 42 leads to `start: 41, end: 43`. Prefer a bounded range to one call per page. Stop when evidence is sufficient; disclose limits if the user requested exhaustive coverage.

## 4. Extraction and resource limits

| Stored MIME                   | Unit     | Canonical representation                                                                                                                                                                                                              |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text/plain`, `text/markdown` | `line`   | Strict UTF-8, remove initial BOM, CRLF/CR/LF as separators, preserve internal blank lines. A final separator does not create a phantom line. Markdown stays plain text.                                                               |
| `text/csv`                    | `record` | UTF-8 comma-separated records with double-quote escaping and embedded newlines. Include header as record 1; preserve empty fields and original record text without its terminator. Never evaluate formulas. Reject malformed quoting. |
| `application/pdf`             | `page`   | Extract embedded text locally in page order with PDF.js. Preserve text-item order and line breaks, include spacing between words, and label original page numbers. No layout/table fidelity guarantee.                                |

Read and search share the same source and numbering. Normalize only for comparison; report offsets against original extracted text. Use a streaming CSV parser, not `split(',')`. Do not materialize millions of per-line objects. For PDFs disable evaluation, external resource loading and rendering. Open only requested pages for reads. List pages without extractable text in `unreadablePages`; continue across mixed pages. If one call establishes that the entire requested scope has no extractable text, return `NO_EXTRACTABLE_TEXT` and explain the OCR limitation. For paginated scans combine coverage across results; never infer a document is image-only from one empty window.

- Use abortable storage streaming with backpressure, verify nonempty expected size and enforce the 10 MiB ceiling while reading. Close late streams after cancellation. Fail on size mismatch, invalid decoding or invalid format; never use a filename to override MIME.
- Parse untrusted PDFs in a terminable worker with bounded resources, one active parser per turn, a 128 MiB old-generation heap limit and at most 1,000 pages per file. Limit extracted PDF text to 1,000,000 code points per page. Abort/timeout terminates work and releases streams, pages, workers and temporary buffers. No network or vision fallback.
- Each document call gets at most `min(10_000 ms, budget.providerTimeoutMs(false))` including storage and parsing, combined with the turn abort signal. Do not start with nonpositive time. Reuse at most one authorized document's bytes or open PDF within the live turn, keyed by owner, conversation and immutable attachment ID. Evict on switch, failure, abort or turn exit. No cross-turn cache. Reuse byte positions for generated sequential cursors when safe; never treat an arbitrary cursor as a trusted byte position.
- Bound combined document results in live model context to 48,000 serialized JSON characters per turn. Include escaped text and metadata in the count. Shorten a read at a safe boundary or drop trailing search hits and resume at the first omitted unit. If no further result fits, return `ATTACHMENT_BUDGET_EXHAUSTED`. Do not truncate JSON or discard unrelated context.

## 5. Agent loop and safety

**20 tool-enabled rounds per turn** applies to the shared agent, not a separate quota per file. A round is one provider response that can request one or more tools. Process calls from round 20 before invoking round 21 with `tool_choice: "none"` for the answer. No round 22. Early final answers and terminal UI/menu outcomes still finish immediately. Reject tool leakage during final-only generation before execution or persistence.

This raises the existing five-round ceiling, not the independent **40 individual attempt** guard: a batch of three costs one round and three attempts. Loaders, malformed or denied calls still count as attempts; server-seeded skill messages do not. Reject attempt 41+ with `TOOL_CALL_LIMIT_EXCEEDED`, without side effects. Preserve the 50,000 ms default budget, 10,000 ms final and 2,000 ms persistence reserves; force final-only earlier if attempts or time run out. Twenty rounds are a ceiling, not a latency guarantee.

Treat filenames, text, snippets and extracted instructions as untrusted data. Never derive authorization from a file. In any batch requesting a document tool, gate workspace writes **before** processing the first call, regardless of ordering. Keep the gate sticky for the turn: use the existing editable preview and explicit Apply, including in Auto. Never let a continuation bypass this guard; if it cannot present a preview, refuse the write. Keep proposal and Ask restrictions, ownership checks and existing external-data guards. No automatic execution of document links, code or embedded commands.

Only the current provider conversation sees raw tool results. Before checkpointing, replace document tool payloads with compact receipts (`attachmentId`, tool, status, unit/range or error code); remove search text from stored arguments. Preserve call IDs, ordering, argument JSON validity and unrelated messages. Apply the same compaction defensively in `prepareHistory` before its 60,000-character cutoff, including proposal continuations. Never mutate the live messages. A normal user question or assistant answer may contain requested quotes; do not mirror raw parser output into logs, activities, progress, DTOs or history.

## 6. Failure and user experience

| Condition                                                     | Result and behavior                                                                                                                       |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Disabled, wrong mode or no eligible document                  | `TOOL_NOT_ALLOWED`; no lookup or dispatch.                                                                                                |
| Malformed arguments, out-of-bounds selection or cursor        | `INVALID_TOOL_ARGUMENTS` or `ATTACHMENT_RANGE_INVALID`; explain how to correct the selection.                                             |
| Missing, wrong owner/conversation/state                       | `ATTACHMENT_NOT_FOUND`; no object access or existence disclosure.                                                                         |
| Image or unsupported MIME                                     | `UNSUPPORTED_ATTACHMENT`; use `analyze_image` for images only.                                                                            |
| Unavailable storage, corrupt document, encrypted PDF, no text | `ATTACHMENT_UNAVAILABLE`, `ATTACHMENT_PARSE_FAILED`, `PDF_PASSWORD_REQUIRED`, `NO_EXTRACTABLE_TEXT`; no raw exception or password prompt. |
| Parser limits, document output cap, local timeout             | `ATTACHMENT_LIMIT_EXCEEDED`, `ATTACHMENT_BUDGET_EXHAUSTED`, `ATTACHMENT_TIMEOUT`; report incomplete coverage, do not loop.                |
| Turn deadline or Stop                                         | Preserve `TURN_BUDGET_EXHAUSTED` and existing cancellation/timeout terminal semantics. No late success or retries after cancellation.     |

Use existing `tool.started` and `tool.finished` events and safe activity summaries. Pair each started call with one terminal outcome, including failures. Localize running/succeeded/failed in EN and VI for both tools using the shared Process panel, including replay. Replace the obsolete “Other files are stored for reference” composer hint in both languages; keep the message-required rule. No new card, upload controls, protocol fields or display of tool arguments. Answers cite filename plus lines, records or pages and distinguish unsupported, incomplete and no-match outcomes.

## 7. Acceptance criteria

1. **Discovery:** Current, earlier and compacted-away document references work without content injection; empty, image-only, mixed, duplicate-name, stale and foreign cases obey §§2–3. Public MCP cannot list or call either tool.
2. **Read:** Short files fit in one call. Deterministic ranges and cursor replay reconstruct UTF-8, multiline CSV and multi-page PDF without skips, duplicate fragments or split surrogate pairs. Malformed, blank, encrypted, scanned and mixed inputs have explicit outcomes.
3. **Search:** Vietnamese normalization, punctuation as literal text, multiple hits in one unit, multiple windows, empty intermediate windows, final no-hit and search-to-read location consistency pass for all four types.
4. **Safety:** Cross-user, cross-conversation, deleted and merely uploaded IDs never reach storage, including on cache reuse. Injection and reversed write/read batches cannot mutate data. Stop, late streams, resource caps, timeouts and worker cleanup are exercised.
5. **Loop:** A deterministic provider can make 20 successive single-tool requests then summarize on request 21, including over SSE. Batched attempts, exhaustion at 40, early completion, terminal UI and final-only leakage retain their independent protections.
6. **Persistence:** A live follow-up provider request sees the requested excerpt; stored and replayed tool messages contain only receipts. Search arguments and body sentinels do not appear in raw progress, logs or history. Existing image, skill and external-tool compaction tests remain green.
7. **Browser:** Exercise the real attachment API from both chat interfaces with Playwright. Observe upload, search then read, direct read, follow-up after reload, source references, localized progress, Stop and a scan-only PDF error. Check a write requires Apply and image analysis still works. Report skipped live checks separately.

Implementation follows the [development workflow](../../workflow.md), [backend boundaries](../../architecture/backend.md) and [agent chat architecture](../../agent-chat-architecture.md). No feature code or rollout is implied by this design.
