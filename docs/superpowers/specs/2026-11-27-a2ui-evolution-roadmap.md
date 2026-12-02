# A2UI evolution roadmap

Status: Milestones 1–4 (action dispatch, block-based assistant messages, `interactive:v2` form controls, and progressive A2UI Stages P-A and P-B with durable replay and coherent surface updates) are implemented and verified behind their environment feature flags (`A2UI_INTERACTIVE_ENABLED`, `A2UI_FORMS_ENABLED`, `CHAT_BLOCK_MESSAGES_ENABLED`, `A2UI_PROGRESSIVE_ENABLED`, `A2UI_SURFACE_UPDATES_ENABLED`).

Milestone 4 completion audit, compatibility decisions, P1–P9 evidence and exact delivery commands: [2026-12-02 verification report](../reviews/2026-12-02-a2ui-milestone-4-verification.md). The later removal of `tasks.preview` filter forms is retained; live form-update acceptance uses the currently supported task-edit controls.

## Architectural decision

A2UI is another interaction channel for existing Orbit capabilities. It owns presentation, form state, event translation and conversation association. Task lifecycle, ownership, transactions, statistics and command idempotency belong to shared application services. REST, MCP and A2UI adapters preserve their own authentication and access policies while reusing those services.

Do not create an A2UI task engine, generic arbitrary-HTTP executor, model-authored handlers or a second mutation receipt collection. A generic dispatcher has a finite registry of typed commands. Registering a component does not grant permission to execute a command.

## Milestones

| Milestone                     | User-visible result                                                             | Dependency                                                                | Deliverables                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1. Action dispatch and Button | Complete an existing in-progress task from a chat surface                       | Existing task lifecycle and command receipts                              | [Spec](2026-11-27-a2ui-task-actions.md), [plan](../plans/2026-11-27-a2ui-task-actions.md)                   |
| 2. Block-based messages       | Interleave Markdown and multiple independent UI surfaces in one assistant reply | Existing message/history pipeline; does not require progressive rendering | [Spec](2026-11-28-a2ui-block-messages.md), [plan](../plans/2026-11-28-a2ui-block-messages.md)               |
| 3. Form controls              | Edit title/priority; preview tasks with search, status and result-count Slider  | Milestone 1; supports singular and block replies                          | [Spec](2026-11-28-a2ui-form-controls.md), [plan](../plans/2026-11-28-a2ui-form-controls.md)                 |
| 4. Progressive rendering      | Show completed blocks early, then incrementally update a surface                | Milestone 2; milestone 3 for dirty-form verification                      | [Spec](2026-11-28-a2ui-progressive-rendering.md), [plan](../plans/2026-11-28-a2ui-progressive-rendering.md) |

Slider now has a concrete milestone 3 use case: selecting task preview pageSize (1–50) through the existing task query. It changes local draft state until explicit submit and introduces no numeric task field. It is not a prerequisite for Button or task completion.

## Milestone 2 design direction: block-based messages

- Introduce a versioned ordered `blocks` representation at the application-message layer. Text and UI blocks have stable IDs; each UI block owns a stable surface ID. This is an Orbit message contract, not a change to the A2UI wire protocol.
- One logical assistant reply can contain text, a chart, more text, a task-action surface, and closing text. Reasoning/tool progress remain separate process metadata.
- Map legacy `text`/`companionText`/`surface`/`proposal` records to blocks on read. When blocks exist, they are canonical; do not render legacy fields again.
- Replace the terminal-only behavior of `present_ui` with an explicit emit-and-continue tool path. Keep proposal confirmation and `grill_user` pause semantics explicit; do not accidentally create multiple outstanding proposals.
- Persist blocks through final results, turn checkpoints, history pagination and snapshots. Model context receives bounded semantic summaries and authoritative outcomes, not rendered component JSON as instructions.
- First release permits multiple informational/action surfaces but at most one editable Task Proposal per reply. Each block has its own fallback and error boundary.
- Acceptance examples: two surfaces separated by text retain order after reload; one unsupported catalog falls back without removing siblings; existing proposal dirty-navigation and retries still work.

## Milestone 3 design direction: form controls

- Button exists from milestone 1; milestone 3 uses code-owned Input, Select and Slider implementations in interactive:v2, following the installed v0.9 binderless component pattern. No runtime upgrade or assumed built-in widget is required.
- Keep server display data and user draft form data separate. Bind controls to a bounded form namespace; prevent server updates from overwriting dirty fields.
- Input changes are local. An explicit submit action sends a validated subset to a registered command; dragging a Slider never writes on every movement.
- Define labels, required/min/max/options validation, keyboard support, disabled/pending/error states, dirty navigation, retry identity and account reset for all controls.
- Select options are verified application data. A model-provided project/category ID is not authority to use it.
- Acceptance examples: invalid input does not submit; unknown option is rejected server-side; failed submission retains edits; account switching clears drafts.

## Milestone 4 design direction: progressive rendering

Start with whole, validated blocks emitted before the turn finishes. Only then add incremental updates within a surface. Sending a complete final surface in several network packets is not evidence of progressive generation.

- Add versioned UI/block events to the existing SSE transport with stable IDs and monotonic sequencing; resume and snapshots reconstruct exactly the same state without duplicate blocks or actions.
- Keep a MessageProcessor alive for the life of a surface. Current `A2uiHost` rebuilds it when payload identity changes, which is unsuitable for preserving interactive state across patches.
- Validate complete framed operations and stage coherent subtrees/data before publishing. Do not render partial tool-argument JSON. Existing whole-graph validation must be supplemented with staged-update validation rather than bypassed.
- Define loading, ready, failed, cancelled and interrupted surface states. Write actions are unavailable until their bound content is validated and committed.
- Preserve dirty form fields across server patches and define conflict handling explicitly.
- Budget accumulated surface bytes, component count and event count, not only individual messages. Actual SSE payload limits must be read from `backend/repositories/chatStreamRepository.ts`; a valid 128 KiB surface cannot be assumed to fit a single SSE event.
- Acceptance examples: first UI block appears before turn completion; disconnect/replay preserves IDs; cancellation retains valid content with clear incomplete state; patches do not erase typed values.

## Sequencing and review

Execute milestone 2, then milestone 3, then milestone 4 (P-A complete blocks before P-B surface updates). Form controls can technically ship on milestone 1 alone, but this order gives progressive delivery a tested dirty-form baseline. The block-message plan creates the local deterministic provider harness; progressive delivery extends it and has no reverse dependency.

Each milestone's spec/plan defines typed contracts, legacy fallback, flags, acceptance criteria, red-first tests and real-API browser checks under [the development workflow](../../workflow.md). New milestone documents are proposals for review, not evidence that application tests have passed. No later implementation is authorized by this roadmap alone.

Use the existing pinned pnpm versions and A2UI v0.9 runtime. Package upgrades, adoption of another agent transport and dynamic catalogs are outside this roadmap.
