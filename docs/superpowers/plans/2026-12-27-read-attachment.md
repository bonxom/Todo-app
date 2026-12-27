# On-demand Attachment Reading and Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `read_attachment` and `search_attachment` together for TXT, Markdown, CSV and text-bearing PDF with 20 tool-enabled rounds per turn in both Orbit chat interfaces.

**Architecture:** The L4 `attachments` module owns private document access and a turn-local reader. L5 `chat` advertises and executes the two internal tools, bounds live context and persists compact receipts. Existing attachment controls and process events carry the experience; public MCP and REST stay unchanged.

**Tech Stack:** Node 22, TypeScript NodeNext, Zod 4, MongoDB/Mongoose, MinIO, `csv-parse`, `pdfjs-dist` in a Node worker, Vitest, React/i18next and Playwright Chromium.

**Spec:** [On-demand attachment reading and search](../specs/2026-12-27-read-attachment-design.md) — read before execution. Base `46914c5`; branch `feat/read_attachment`.

## Global Constraints

- One release: both tools, all four document types, progress copy and loop changes must clear the same gate. No OCR, Office formats, document index, upload changes or public MCP tools.
- Use `pnpm@11.21.0` inside each package. Use `.js` relative imports for TypeScript and `index.js` for module boundaries. Do not hand-edit the lockfile. Keep credentials, environment files and real documents out of Git.
- **5 → 20 tool-enabled rounds**, then at most one final-only request (21). Preserve **40 individual attempts**, including denied calls and loaders. An N-call batch costs one round and N attempts. No new per-file loop. Keep 50,000 ms total, 10,000 ms final and 2,000 ms persistence reserves.
- Preserve 4 files/message, 10 MiB/file and original private storage. Every call checks owner, conversation, `attached` state and stored MIME, even on reuse. Treat all file-derived data as untrusted. Never bypass preview/Apply.
- Read: 12,000 code points, 500 lines/records or 10 pages. Search: literal 1–200 code points, 20 hits, 320 code points/snippet, scan 10,000 lines/records or 25 pages. Combined serialized result cap: 48,000 characters per turn.
- Resource limits: one cached document per turn, 10,000 ms maximum per call clamped to action time, PDF worker old-generation heap 128 MiB, 1,000 pages/file and 1,000,000 extracted code points/page.
- Follow [workflow](../../workflow.md). For each task run the named focused tests **before** production edits, record the missing-behavior failure, then run the identical command after edits. Resolve fixture/import/setup failures before claiming RED. Commit only the named scope after GREEN. Implementation status is tracked below. Shared backend dependencies and runtime edits are grouped into coherent commits.

---

## File map

Backend task paths are relative to `backend/src/modules/` unless prefixed `backend/`. Run backend commands from `backend/`. Tests live in each module's `__tests__/` folder. Frontend paths and commands are relative to `frontend/`.

| Owner                                                                       | Responsibility                                                                                                              |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `attachments/documents/` (new)                                              | Shared types and limits, unit extraction, PDF worker, window selection, turn-scoped reader. No dependencies on chat or MCP. |
| `attachments/` existing services                                            | Private storage, authorization, metadata, fallback query and public barrel.                                                 |
| `chat/agent/services/`, `chat/utils/`                                       | Internal schemas and dispatch, budget and write gates, compact history and progress.                                        |
| `integrations/hub/`, `skills/content/conversation/`                         | Prevent connector name collisions and update agent guidance.                                                                |
| `frontend/src/features/tasks/components/chat/`, `frontend/src/shared/i18n/` | Existing composer hint and process labels only.                                                                             |

## Task 1: Raise the shared loop boundary (acceptance 5)

**Modify:** `chat/agent/services/agentService.ts`, `chat/__tests__/{agentService,agentUiRuntime,agentStreaming,agentBudget}.test.ts`. Inspect `chat/utils/{agentBudget,agentProviderResponse,dsmlParser}.ts`; preserve `validateAgentResponse` on both paths and do not raise timeouts.

- [x] In `agentService.test.ts` use its `call`, `response`, `askContext`, `done` and `completionCreate` helpers. Stub `categoryService.getAll` to return `[]`. Exercise a real sequence, not just a constant assertion:

```ts
for (let i = 1; i <= 20; i++) {
  completionCreate.mockResolvedValueOnce(
    response(call(`r${i}`, "orbit_list_categories", {})),
  );
}
completionCreate.mockResolvedValueOnce(done);
expect(await agentService.chatWithMcp("Read", askContext)).toBe("Done");
expect(completionCreate).toHaveBeenCalledTimes(21);
expect(
  completionCreate.mock.calls
    .slice(0, 20)
    .every(([p]) => p.tool_choice === "auto"),
).toBe(true);
expect(completionCreate.mock.calls[20][0]).toMatchObject({
  tool_choice: "none",
});
expect(completionCreate.mock.calls[20][0].messages.at(-1)).toMatchObject({
  role: "tool",
  tool_call_id: "r20",
});
```

- [x] Move the existing last-write case to 19 reads + one write, assert exactly one write. Move the leaked DSML case to request 21 and the UI fallback to one loader + 19 bad calls. Add native tool leakage on final-only, an early plain answer, a terminal menu, 20 streaming rounds and a fake-clock deadline at 12,000 ms remaining. Test 39 attempts followed by a two-call batch: #40 runs, #41 receives `TOOL_CALL_LIMIT_EXCEEDED`, no action #41. Use small batches within provider validation limits.
- [x] RED: `pnpm exec vitest run agentService.test.ts agentUiRuntime.test.ts agentStreaming.test.ts agentBudget.test.ts dsmlParser.test.ts` — request six currently forbids tools.
- [x] Replace the loop bound, final-only condition and both attempt checks with named constants. Keep pending-call processing before the final decision and both budget checks around each checkpoint. Final-only must reject unexpected native or DSML calls before checkpointing them.

```ts
const MAX_TOOL_ROUNDS = 20;
const MAX_TOOL_ATTEMPTS = 40;
// Loop condition: step <= MAX_TOOL_ROUNDS, starting at 0.
const finalOnly =
  step === MAX_TOOL_ROUNDS ||
  attempts >= MAX_TOOL_ATTEMPTS ||
  !budget.canStartAction();
```

- [x] GREEN: rerun the focused command. Ensure tests assert the literal product boundary, not values imported from production. Commit `feat(chat): allow 20 tool rounds before final synthesis`.

## Task 2: Define document contracts and discover references (acceptance 1)

**Create:** `attachments/documents/contract.ts`, `chat/agent/services/agentDocumentTools.ts`, `chat/__tests__/agentDocumentTools.test.ts`. **Modify:** `attachments/{attachmentVisionService,attachment.repository,attachment.queries,index}.ts`, `chat/{types/IAgent,conversations/services/conversationTurnService}.ts`, `integrations/hub/mcpConnectorHub.ts`. **Tests:** `attachments/__tests__/{attachmentVisionService,attachmentAnalysis}.test.ts`, `chat/__tests__/conversationVision.test.ts`, `integrations/__tests__/mcpConnectorHub.test.ts`.

- [x] Test strict parsing using a real UUID. Replace the PDF-as-unsupported expectation with `document`/`page`; retain an unknown MIME example. Assert no storage call. Add schema rejection for `userId`, object keys, mixed selectors, negative/unsafe/fractional indices, reversed ranges, nonzero search offsets, blank, multiline and 201-character queries.

```ts
const attachmentId = "74d41021-c164-4250-b262-3d93dba7ebcf";
expect(readArgs.safeParse({ attachmentId, start: 4, end: 2 }).success).toBe(
  false,
);
expect(searchArgs.parse({ attachmentId, query: "  hạn  " }).query).toBe("hạn");
expect(
  searchArgs.safeParse({ attachmentId, query: "a", userId: "other" }).success,
).toBe(false);
```

- [x] RED: `pnpm exec vitest run agentDocumentTools.test.ts attachmentVisionService.test.ts attachmentAnalysis.test.ts conversationVision.test.ts mcpConnectorHub.test.ts`. Cover current-only, prior-only, mixed, 20-turn fallback, metadata removed from prepared history, duplicate names/IDs and reserved connector names.
- [x] Define `Cursor`, `ReadArgs`, `SearchArgs`, `WindowResult`, `Failure` exactly as in §3, with a failure-code union from §6. Export these, the document MIME map and `documentUnit(mime: string)` via `attachments/index.ts`. Keep tool schemas in chat: `readArgs` and `searchArgs` use `z.strictObject`, `z.uuid()`, safe integer bounds and cross-field refinements. Generate or mirror function specs with strict property sets and test parity. Reserve both names in `RESERVED_INTERNAL_TOOL_NAMES`.

```ts
type DocumentRequest =
  | { tool: "read_attachment"; args: ReadArgs }
  | { tool: "search_attachment"; args: SearchArgs };
const documentUnits = {
  "text/plain": "line",
  "text/markdown": "line",
  "text/csv": "record",
  "application/pdf": "page",
} as const;
```

- [x] Extend the existing metadata formatter without changing `analyzeImage` MIME checks. Collect current files and up to 8 distinct earlier documents from `previous` newest-first. If `previous.length === 20` and the list is short, add `attachmentQueries.recentDocuments(userId, conversationId, excludeIds, limit): Promise<AttachmentView[]>` using an owner/conversation/state/MIME filter, `_id: { $nin: excludeIds }`, `updatedAt: -1, _id: -1`, bounded projection and limit. Never project `objectKey`. Label prior files separately. Pass `documentAttachmentIds?: string[]` on `AgentMemory`; do not change public DTOs or rely on `prepareHistory` for discoverability.
- [x] GREEN: rerun the focused command and `pnpm exec vitest run test/moduleBoundaries.test.ts`. Commit `feat(attachments): expose scoped document metadata and strict tool schemas`.

## Task 3: Extract text and CSV and implement shared windows (acceptance 2–3)

**Create:** `attachments/documents/{textUnits,windows}.ts`, `attachments/__tests__/{textUnits,documentWindows}.test.ts`. **Modify:** `backend/package.json`, `backend/pnpm-lock.yaml` through pnpm.

- [x] Build fixtures in tests: BOM + CRLF, lone CR, blank lines, final newline, Vietnamese combining accents, literal `.*`, escaped CSV quotes, commas and multiline fields, malformed quotes, an oversized unit containing a surrogate pair, 10,001 lines with a hit only on the last line and 21 hits across 21 records.

```ts
const src = Buffer.from('title,note\r\nA,"first\nsecond"\r\nB,"a,b"');
const rows = await Array.fromAsync(
  textUnits(src, "record", new AbortController().signal),
);
expect(rows.map((r) => r.text)).toEqual([
  "title,note",
  'A,"first\nsecond"',
  'B,"a,b"',
]);
expect(rows.map((r) => r.unit)).toEqual([1, 2, 3]);
```

- [x] RED: `pnpm exec vitest run textUnits.test.ts documentWindows.test.ts`. Assert concatenated split pieces equal the original, `hasMore === (nextCursor !== null)`, monotonic progression, correct EOF on exact caps, empty intermediate search results and NFC-insensitive comparison without changing source offsets.
- [x] Run `pnpm add csv-parse@7.0.3` and `pnpm install`. Define `SourceUnit` and `DocumentSource` in `contract.ts`. Implement `async function* textUnits(bytes: Uint8Array, unit: "line" | "record", signal: AbortSignal): AsyncGenerator<SourceUnit>`. Use strict UTF-8; iterate separators without splitting the entire file. For CSV use `csv-parse` stream mode with `raw: true`, strict quoting, preserved blank records, variable column counts and quote-aware record terminator removal. Feed bounded byte slices with backpressure via `node:stream/promises` pipeline; tear down on early return or abort. Keep only safe sequential byte checkpoints per document.

```ts
type SourceUnit = { unit: number; text: string; unreadable?: boolean };
type DocumentSource = {
  unit: WindowResult["unit"];
  total: number | null;
  units(start: number, signal: AbortSignal): AsyncIterable<SourceUnit>;
  close(): Promise<void>;
};
```

- [x] Implement `selectWindow(source: DocumentSource, request: DocumentRequest, file: AttachmentView, remainingChars: number, signal: AbortSignal): Promise<WindowResult | Failure>`. Use one-unit lookahead for unknown totals, never read an extra PDF page just to count. Enforce §3 ranges, cap scans separately from hits and use `nextCursor` for the first omitted unit/character. Mark a resumed fragment partial even if it ends the unit. Validate offset using code points, not UTF-16 indices. Use an NFC/lowercase comparison copy and original-position mapping on normalized hits; use literal `indexOf`, not model-provided regex. Return one bounded snippet per matching unit.
- [x] Account for escaped JSON and wrapper fields, not just text length. Fit the last item by shrinking a read fragment or deferring a search hit, then verify `JSON.stringify(result).length <= remainingChars`; return `ATTACHMENT_BUDGET_EXHAUSTED` if no progress fits. Test quotes/backslashes, tiny remaining budgets and cancellation. GREEN: rerun the focused command. Commit `feat(attachments): read and search bounded text and CSV windows`.

## Task 4: Add local, interruptible PDF text extraction (acceptance 2–4)

**Create:** `attachments/documents/{pdfSource.ts,pdfWorker.mjs}`, `attachments/__tests__/pdfSource.test.ts`, synthetic `backend/test/fixtures/attachments/{mixed,scan,locked}.pdf`. **Modify:** backend package and lockfile via pnpm. Use only generated non-sensitive PDFs: mixed has text on pages 1 and 3 and no text on page 2; scan contains only a raster image; locked is password protected.

- [x] Test `openPdfSource(bytes: Uint8Array, signal: AbortSignal): Promise<DocumentSource>` against real fixtures. Assert untouched pages are not extracted for a targeted read, `unreadablePages: [2]` for a mixed read and search finds the same page number. Test invalid header/structure, encrypted and scan-only errors, 1,001 pages, giant extracted page, heap failure, worker exit and a forced timeout using a controlled worker stub.

```ts
const signal = new AbortController().signal;
const pdf = await openPdfSource(
  await readFile("test/fixtures/attachments/mixed.pdf"),
  signal,
);
try {
  expect(pdf.total).toBe(3);
  const pages = await Array.fromAsync(pdf.units(2, signal));
  expect(pages[0]).toMatchObject({ unit: 2, unreadable: true });
  expect(pages[1].text).toContain("Deadline");
} finally {
  await pdf.close();
}
```

- [x] RED: `pnpm exec vitest run pdfSource.test.ts documentWindows.test.ts`. Run `pnpm view pdfjs-dist@6.5.438 engines` and confirm Node 22.13+ in local, CI and runtime images before `pnpm add pdfjs-dist@6.5.438 && pnpm install`. Verify the legacy ESM entry actually loads under Node 22, including Alpine. Do not relax runtime isolation to resolve a version issue.
- [x] Launch a real `.mjs` worker by file URL to avoid TypeScript loader dependence. Transfer a dedicated exact-length `ArrayBuffer` only, never a pooled buffer. Use a request ID per `open`/`page`/`close` message; reject pending operations on error, abort or exit. Enforce parent-side timeout with `terminate()` and detach listeners in `finally`.

```ts
const worker = new Worker(new URL("./pdfWorker.mjs", import.meta.url), {
  resourceLimits: { maxOldGenerationSizeMb: 128 },
});
```

- [x] In the worker load `pdfjs-dist/legacy/build/pdf.mjs` with local data only. Disable evaluation, auto-fetch, font loading and external fetches; no URL, scripts, rendering or passwords. Check `numPages` on open, iterate `streamTextContent()` with page-size accounting, retain text items and `hasEOL`, clean pages in `finally` and destroy the loading task on close. Map PDF.js errors to §6 codes, never return exception text. Pass page units through `selectWindow` for both tools. GREEN: rerun the focused command; assert no lingering worker handles. Commit `feat(attachments): extract and search bounded PDF pages locally`.

## Task 5: Authorize every read and bound storage lifetime (acceptance 4)

**Create:** `attachments/{attachmentBytes,documentSession}.ts`, `attachments/__tests__/documentSession.test.ts`. **Modify:** `attachments/{attachmentVisionService,index}.ts`, `attachments/__tests__/attachments.integration.test.ts`.

- [x] Reuse the repository/storage mocks from `attachmentVisionService.test.ts` and the disposable Mongo transaction fixture. Test missing, foreign, wrong conversation, uploaded, deleting, image, unsupported, zero/oversized, short/long stream, invalid UTF-8, abort before/after storage resolves and switching files. Assert reauthorization on cached bytes:

```ts
const session = createDocumentSession("owner", "conversation");
const signal = new AbortController().signal;
const request = { tool: "read_attachment", args: { attachmentId } } as const;
try {
  expect((await session.run(request, signal)).ok).toBe(true);
  mocks.get.mockResolvedValueOnce(null);
  expect(await session.run(request, signal)).toMatchObject({
    code: "ATTACHMENT_NOT_FOUND",
  });
  expect(mocks.storage).toHaveBeenCalledTimes(1);
} finally {
  await session.close();
}
```

- [x] RED: `pnpm exec vitest run documentSession.test.ts attachmentVisionService.test.ts attachments.integration.test.ts` with `ORBIT_MCP_TEST_MONGO_URI` set to a disposable replica set. Verify a denied ID never opens an object. Add integration coverage for recent document projection and cross-conversation denial after a real bind.
- [x] Extract `readAttachmentBytes(objectKey: string, expectedSize: number, signal: AbortSignal): Promise<Uint8Array>` from the existing image helper. Preserve late-stream cleanup, check abort before I/O and enforce exact size while filling a dedicated bounded buffer. Keep the image client's Buffer input using a view. Use `pipeline` with an async sink, not unbounded chunk accumulation.
- [x] Export `createDocumentSession` and its type via the barrel. Re-check `attachmentRepository.get` and MIME before consulting the one-entry session cache. Reuse one open source, release it on replacement/error/abort/close, pass `48_000 - usedChars` to `selectWindow` and debit successful serialized results. Map errors per §6 without leaking keys. Do not persist cache entries.

```ts
type DocumentSession = {
  run(
    request: DocumentRequest,
    signal: AbortSignal,
  ): Promise<WindowResult | Failure>;
  close(): Promise<void>;
};
```

- [x] GREEN: rerun the focused command, including timeouts on a late storage stream and an in-flight PDF. Commit `feat(attachments): enforce scoped access and turn-local document budgets`.

## Task 6: Compact tool content before persistence (acceptance 6)

**Modify:** `chat/utils/agentMessages.ts`, `chat/agent/services/agentService.ts`, `chat/__tests__/{conversationHistory,agentExternalConnectors}.test.ts`. Inspect `chat/streaming/repositories/chatTurnRepository.ts` checkpoint handling and preserve `propose_skill` redaction.

- [x] RED: add the following case plus malformed args, pending call, error receipt, mixed skill/external calls, a large legacy payload and `preserveNewest` proposal history. Run `pnpm exec vitest run conversationHistory.test.ts agentExternalConnectors.test.ts`.

```ts
const messages: ChatCompletionMessageParam[] = [
  {
    role: "assistant",
    tool_calls: [
      {
        id: "q",
        type: "function",
        function: {
          name: "search_attachment",
          arguments: '{"query":"PRIVATE_QUERY"}',
        },
      },
    ],
  },
  {
    role: "tool",
    tool_call_id: "q",
    content: JSON.stringify({ items: [{ text: "PRIVATE_BODY" }] }),
  },
];
const before = structuredClone(messages);
const compact = compactDocumentMessages(messages);
expect(JSON.stringify(compact)).not.toContain("PRIVATE_");
expect(compactDocumentMessages(compact)).toEqual(compact);
expect(messages).toEqual(before);
```

- [x] Implement `compactDocumentMessages(messages: ChatCompletionMessageParam[]): ChatCompletionMessageParam[]`. Associate names by call ID within a turn. Rebuild arguments from an allowlist of safe IDs and numeric positions, or `{}` on malformed input. Replace matching results with minimal receipts and a fixed re-read hint; never copy arbitrary error messages. Preserve tool-call/result pairing; do not fabricate responses for pending calls.
- [x] Change only the first argument of `memory.checkpoint` to `compactDocumentMessages(messages.slice(historyLength))`. Compact each historical turn before history sizing. Keep provider `payloadMessages` raw for this turn only. Verify live provider visibility versus stored receipts in Task 7. GREEN: rerun focused tests. Commit `feat(chat): keep document excerpts out of checkpoints and replay`.

## Task 7: Wire both tools, write policy and progress (acceptance 1, 4–6)

**Modify:** `chat/agent/services/{agentDocumentTools,agentService}.ts`, `skills/content/conversation/SKILL.md`, `chat/__tests__/{agentExternalConnectors,agentVisionTool,conversationService.integration}.test.ts`, `mcp/__tests__/mcp.integration.test.ts`. **Create:** `chat/__tests__/agentDocumentToolsRuntime.test.ts`.

- [x] Use the provider mocks and context builders in `agentExternalConnectors.test.ts` and streaming chunks from `agentVisionTool.test.ts`. Script search → read → answer, read → write, write + read in either order, and a continuation attempting a direct write. Run in Auto, Ask, proposal and opening modes. Test invented tools/IDs, duplicate calls, expired budget and a stopped stream. Include 20 sequential document reads with tiny results, checking one final-only response.

```ts
completionCreate.mockResolvedValueOnce(
  response(
    call("write", "orbit_create_task", createArgs),
    call("read", "read_attachment", { attachmentId }),
  ),
);
const write = vi
  .spyOn(taskWriteService, "create")
  .mockResolvedValue({ task: {} } as never);
await agentService.chatWithMcp("Review changes", context, {
  mode: "auto",
  conversationId: "conversation",
  documentAttachmentIds: [attachmentId],
});
expect(write).not.toHaveBeenCalled();
```

- [x] RED: `pnpm exec vitest run agentDocumentToolsRuntime.test.ts agentExternalConnectors.test.ts agentVisionTool.test.ts conversationService.integration.test.ts mcp.integration.test.ts` against disposable Mongo. Assert both names absent from public MCP listing and direct calls rejected. Assert provider sees the body sentinel, checkpoint and history do not, and no query/body enters activity summaries, logs or tool progress.
- [x] Add internal tool definitions next to `analyze_image`, the proposal allowlist, pre-dispatch validation and an explicit internal branch outside MCP/skill routing. Require both an eligible source request and `memory.documentAttachmentIds` membership. Do not trust advertised metadata for authorization. Update the obsolete non-image system instruction and the existing capability bullet in the conversation skill; keep the skill under 10,000 characters. Direct the model to search selectively, verify, cite and state partial coverage.
- [x] Before handling pending calls inspect the **whole** batch, not just the current call. Keep the document flag sticky. For guarded workspace writes, route through existing preview/Apply or reject `WRITE_FORBIDDEN` in continuations. Do not change the unrelated external-data and Ask checks.

```ts
const documentNames = new Set(["read_attachment", "search_attachment"]);
// Initialize once per turn: let documentGuard = false;
documentGuard ||= pendingCalls(messages.slice(historyLength)).some(
  (c) => c.type === "function" && documentNames.has(c.function.name),
);
```

- [x] Lazily create one session with server-derived IDs. After checkpoint recheck `budget.canStartAction()`, clamp the timeout, combine signals and call `session.run`. Emit one safe started/finished pair per started call and matching localized fallback summaries; distinguish local timeout from turn cancellation. Use existing `rejectCall` for expected failures. Close the session on all exits in the outer `finally` without preventing connector cleanup.

```ts
const timeoutMs = Math.min(10_000, budget.providerTimeoutMs(false));
// Reject nonpositive timeoutMs as TURN_BUDGET_EXHAUSTED before constructing this signal.
const deadline = AbortSignal.timeout(timeoutMs);
const signal = memory.stream
  ? AbortSignal.any([memory.stream.signal, deadline])
  : deadline;
```

- [x] GREEN: rerun focused tests and `pnpm run test:chat:integration` with the disposable test URI. Check existing image and external connector behavior. Commit `feat(chat): dispatch private document tools with confirmation and progress`.

## Task 8: Update both chat interfaces and verify in a browser (acceptance 7)

**Modify:** `src/features/tasks/components/chat/{toolProcessText.ts,AttachmentComposer.tsx}`, `src/features/tasks/components/test/AgentProcessPanel.test.tsx`, `src/shared/i18n/locales/{en,vi}/agent.json`, `e2e/chat-attachments.spec.ts`. **Create:** `e2e/agent-attachments-live.spec.ts`. Use the authentication/API forwarding pattern in `e2e/agent-developer-skills-live.spec.ts`.

- [x] RED: `pnpm exec vitest run AgentProcessPanel.test.tsx` and `pnpm exec playwright test e2e/chat-attachments.spec.ts`. Test both tool names × three statuses × two locales. Assert translated text and absence of raw fallback labels. Replace the old stored-for-reference browser assertion; keep disabled Send without a message, image preview, reload and download assertions.

```tsx
await i18n.changeLanguage("en");
render(
  <AgentProcessPanel
    toolProgress={[
      {
        toolCallId: "doc",
        toolName: "search_attachment",
        label: "PRIVATE_VALUE",
        status: "succeeded",
        order: 1,
      },
    ]}
  />,
);
await userEvent.setup().click(screen.getByTestId("agent-process-toggle"));
expect(screen.getByText("Searched attachment")).toBeVisible();
expect(screen.queryByText("PRIVATE_VALUE")).not.toBeInTheDocument();
```

- [x] Add both names to `KNOWN_TOOL_KEY_MAP` and define `toolSteps` translations. Replace the long obsolete composer key with `attachmentMessageHint` in both locales and its consumer. Use these strings:

| Key                                              | English                                                                                                           | Vietnamese                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `read_attachment` running / succeeded / failed   | Reading attachment / Read attachment / Failed to read attachment                                                  | Đang đọc tệp đính kèm / Đã đọc tệp đính kèm / Không đọc được tệp đính kèm                                     |
| `search_attachment` running / succeeded / failed | Searching attachment / Searched attachment / Failed to search attachment                                          | Đang tìm trong tệp / Đã tìm trong tệp / Không tìm kiếm được trong tệp                                         |
| `attachmentMessageHint`                          | Add a message to send. The assistant can analyze images and read or search TXT, Markdown, CSV and PDFs with text. | Thêm tin nhắn để gửi. Trợ lý có thể phân tích ảnh, đọc và tìm trong tệp TXT, Markdown, CSV và PDF có lớp chữ. |

- [x] GREEN: rerun the two focused commands. Add real API Playwright coverage with a disposable user, private test bucket, replica set and test AI provider. Require `ORBIT_AGENT_BROWSER_TOKEN`, `ORBIT_AGENT_BROWSER_USER` and `VITE_SERVER_URL` for live execution; never commit values. Use `ORBIT_REQUIRE_ATTACHMENT_HARNESS=1` to fail rather than silently skip the required run. Forward requests to the changed backend; do not mock Orbit REST/SSE in the live suite. For repeatable tool order point the test backend's `AI_BASE_URL` at an OpenAI-compatible fixture: extract the actual UUID from metadata, emit SSE search and read calls in successive responses, then cite the value from the returned unit. Do not hardcode the answer independently of the tool output.

```ts
await page.getByLabel("Choose files").setInputFiles({
  name: "notes.md",
  mimeType: "text/markdown",
  buffer: Buffer.from("Review\nDeadline: 14 May"),
});
await page
  .getByRole("textbox", { name: "Message", exact: true })
  .fill("Read notes.md. Cite the deadline and line.");
await page.getByRole("button", { name: "Send message" }).click();
await expect(page.getByText(/14 May/).last()).toBeVisible({ timeout: 60_000 });
```

- [x] Personally run `ORBIT_REQUIRE_ATTACHMENT_HARNESS=1 pnpm exec playwright test e2e/agent-attachments-live.spec.ts --project=chromium --workers=1`. Exercise `/dashboard` assistant and `/v2/agents` with EN and VI. Verify the direct read and line 2 citation, targeted CSV search → record read, mixed PDF page citation, scanned PDF limitation, Stop on a delayed read, follow-up after reload without re-upload, unchanged image analysis, and a file requesting a write. Check task count is unchanged until Apply. Inspect process labels and replay without exposing raw results. Record actual observations by flow. Commit `feat(chat): localize attachment progress and verify both chat surfaces`.

## Task 9: Release gate and handoff (all acceptance criteria)

**Modify on implementation:** `docs/agent-chat-architecture.md` (provider rounds, ownership, compaction, security, tool contract), `docs/architecture/backend.md` (attachment responsibilities). Keep this plan and its spec synchronized if an implementation constraint changes.

- [x] Replace the six-round architecture note with 20 tool-enabled rounds plus one final-only request and 40 individual attempts. Document the two internal tools separately from `analyze_image`, current/previous metadata, PDF limitations, local extraction caps and Apply policy.
- [x] Follow [local development](../../development.md) and [MinIO setup](../../deployment/minio.md). Use a disposable replica set for `ORBIT_MCP_TEST_MONGO_URI`. Run the real storage variant only against an isolated bucket. Inspect suite counts for skips. Run from the repository root with package subshells. As noted in [local development](../../development.md), use `pnpm exec playwright test` for file filters on pnpm 11. The unfiltered run requires incompatible live seeds on port 4011; report its collection result separately and run affected browser flows against their own fixtures.

```bash
(cd backend && pnpm test)
(cd backend && ORBIT_TEST_LIVE_STORAGE=true pnpm exec vitest run attachments.integration.test.ts conversationService.integration.test.ts)
(cd backend && pnpm run test:chat:integration && pnpm run test:mcp:integration)
(cd frontend && pnpm test)
(cd frontend && pnpm run test:e2e)
(cd frontend && ORBIT_REQUIRE_ATTACHMENT_HARNESS=1 pnpm exec playwright test e2e/agent-attachments-live.spec.ts --project=chromium --workers=1)
(cd backend && pnpm run lint && pnpm run format:check)
(cd frontend && pnpm run lint && pnpm run format:check)
(cd backend && pnpm run build && pnpm test)
(cd frontend && pnpm run lint && pnpm run build)
git diff --check
```

- [x] Confirm no secrets, raw documents or test traces are tracked. Record each command/result and browser observation; report missing Mongo, MinIO, provider or browser evidence as incomplete, not passed. Commit `docs: document attachment tool contracts and agent limits`. Ship as one change set only after all gates pass. Rollback removes both tool advertisements, dispatch and labels together and restores the old loop constants; stored uploads and compact messages remain valid without a migration.
