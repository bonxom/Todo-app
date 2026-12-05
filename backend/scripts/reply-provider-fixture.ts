import http from "node:http";

const PORT = 4012;
const HOST = "127.0.0.1";

type ScenarioName =
  | "multi-block"
  | "large-block"
  | "large-unicode"
  | "surface-update-form"
  | "streaming-text";

interface FixtureState {
  scenario: ScenarioName;
  round: number;
  holdFinalRound: boolean;
  holdRound: number | null;
  released: boolean;
  taskId: string | null;
  waiters: Array<() => void>;
}

const state: FixtureState = {
  scenario: "multi-block",
  round: 0,
  holdFinalRound: false,
  holdRound: null,
  released: false,
  taskId: null,
  waiters: [],
};

const readonlySpec = {
  fallbackText:
    "Weekly Study Plan\nMonday: Reading (2h)\nWednesday: Listening (1.5h)",
  components: [
    {
      id: "root",
      component: "Column",
      children: ["headingText", "scheduleTable"],
      gap: "md",
    },
    {
      id: "headingText",
      component: "Text",
      value: { literal: "Fixture Study Plan" },
      emphasis: "heading",
    },
    {
      id: "scheduleTable",
      component: "Table",
      columns: [
        { key: "day", label: "Day" },
        { key: "focus", label: "Focus" },
        { key: "hours", label: "Hours" },
      ],
      rowsPath: "/display/schedule",
    },
  ],
  displayData: {
    schedule: [
      { day: "Monday", focus: "Reading", hours: 2 },
      { day: "Wednesday", focus: "Listening", hours: 1.5 },
    ],
  },
};

function buildLargeReadonlySpec() {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    day: `Day ${i + 1}`,
    focus: `Deep work study session #${i + 1}: ` + "A".repeat(450),
    hours: 2,
  }));
  return {
    fallbackText: "Large Fixture Study Plan (40 sessions)",
    components: readonlySpec.components,
    displayData: {
      schedule: rows,
    },
  };
}

function buildLargeUnicodeSpec() {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    day: `Ngày ${i + 1}`,
    focus: `Ôn tập 📚 日本語 — Focus session #${i + 1}: ` + "あ".repeat(160),
    hours: 2,
  }));
  return {
    fallbackText: "Large Unicode Fixture Study Plan (40 sessions)",
    components: readonlySpec.components,
    displayData: {
      schedule: rows,
    },
  };
}

function buildFormUpdateSpec(taskId: string) {
  return {
    fallbackText: "Edit task details",
    components: [
      {
        id: "root",
        component: "Column",
        children: ["statsBanner", "titleInput", "prioritySelect", "saveBtn"],
        gap: "md",
      },
      {
        id: "statsBanner",
        component: "Text",
        value: { path: "/display/banner" },
        emphasis: "heading",
      },
      {
        id: "titleInput",
        component: "Input",
        label: "Task title",
        formKey: "edit",
        fieldKey: "taskTitle",
      },
      {
        id: "prioritySelect",
        component: "Select",
        label: "Priority",
        formKey: "edit",
        fieldKey: "priority",
      },
      {
        id: "saveBtn",
        component: "Button",
        label: "Save changes",
        actionKey: "saveEdit",
      },
    ],
    displayData: {
      banner: "Initial live metrics",
    },
    forms: {
      edit: {
        purpose: "task.edit",
        fields: {
          title: "taskTitle",
          priority: "priority",
        },
      },
    },
    actions: {
      saveEdit: {
        name: "task.update",
        formKey: "edit",
        taskId,
      },
    },
  };
}

function readJsonBody(
  req: http.IncomingMessage,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function releaseWaiters() {
  state.released = true;
  const waiters = state.waiters.splice(0, state.waiters.length);
  for (const resolve of waiters) resolve();
}

function waitForRelease(signal: AbortSignal): Promise<void> {
  const shouldHold =
    !state.released &&
    (state.holdRound === state.round ||
      (state.holdFinalRound && state.holdRound === null));
  if (!shouldHold) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => resolve();
    state.waiters.push(done);
    signal.addEventListener("abort", done, { once: true });
  });
}

function writeSseChunk(
  res: http.ServerResponse,
  delta: Record<string, unknown>,
  finishReason: string | null,
) {
  const payload = {
    id: "chatcmpl-orbit-fixture",
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: "orbit-local-fixture",
    choices: [
      {
        index: 0,
        delta,
        finish_reason: finishReason,
        logprobs: null,
      },
    ],
  };
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function buildRoundOutcome(
  messages: Array<{ role?: string; tool_call_id?: string; content?: string }>,
) {
  if (state.scenario === "streaming-text") {
    state.round = 1;
    return {
      round: 1,
      content: Array.from(
        { length: 64 },
        (_, i) => `token${String(i).padStart(2, "0")}`,
      ).join(" "),
    };
  }
  const hasSkillResult = messages.some(
    (m) => m.role === "tool" && m.tool_call_id === "call_fixture_skill_1",
  );
  const emitToolMessage = messages.find(
    (m) => m.role === "tool" && m.tool_call_id === "call_fixture_emit_1",
  );
  const hasUpdateResult = messages.some(
    (m) => m.role === "tool" && m.tool_call_id === "call_fixture_update_1",
  );

  if (!hasSkillResult) {
    state.round = 1;
    return {
      round: 1,
      toolCall: {
        id: "call_fixture_skill_1",
        type: "function" as const,
        function: {
          name: "load_skill",
          arguments: JSON.stringify({ skillId: "ui-composition" }),
        },
      },
      content: null as string | null,
    };
  }

  if (!emitToolMessage) {
    state.round = 2;
    if (state.scenario === "surface-update-form") {
      const targetTaskId = state.taskId ?? "000000000000000000000000";
      return {
        round: 2,
        toolCall: {
          id: "call_fixture_emit_1",
          type: "function" as const,
          function: {
            name: "emit_reply_block",
            arguments: JSON.stringify({
              kind: "interactive",
              spec: buildFormUpdateSpec(targetTaskId),
            }),
          },
        },
        content: "Editable task surface ready.",
      };
    }

    const spec =
      state.scenario === "large-unicode"
        ? buildLargeUnicodeSpec()
        : state.scenario === "large-block"
          ? buildLargeReadonlySpec()
          : readonlySpec;
    return {
      round: 2,
      toolCall: {
        id: "call_fixture_emit_1",
        type: "function" as const,
        function: {
          name: "emit_reply_block",
          arguments: JSON.stringify({
            kind: "readonly",
            spec,
          }),
        },
      },
      content: "Fixture intro before UI.",
    };
  }

  if (
    state.scenario === "surface-update-form" &&
    !messages.some(
      (m) => m.role === "tool" && m.tool_call_id === "call_fixture_emit_2",
    )
  ) {
    state.round = 3;
    return {
      round: 3,
      content: null as string | null,
      toolCall: {
        id: "call_fixture_emit_2",
        type: "function" as const,
        function: {
          name: "emit_reply_block",
          arguments: JSON.stringify({ kind: "readonly", spec: readonlySpec }),
        },
      },
    };
  }
  if (state.scenario === "surface-update-form" && !hasUpdateResult) {
    state.round = 4;
    let surfaceId: string;
    let baseRevision = 1;
    try {
      const parsed = JSON.parse(emitToolMessage.content || "{}") as {
        surfaceId?: string;
        revision?: number;
      };
      surfaceId = parsed.surfaceId ?? "";
      if (typeof parsed.revision === "number") {
        baseRevision = parsed.revision;
      }
    } catch {
      surfaceId = "";
    }
    return {
      round: 4,
      toolCall: {
        id: "call_fixture_update_1",
        type: "function" as const,
        function: {
          name: "update_reply_surface",
          arguments: JSON.stringify({
            surfaceId,
            baseRevision,
            components: [
              {
                id: "root",
                component: "Column",
                children: [
                  "statsBanner",
                  "statsMetric",
                  "titleInput",
                  "prioritySelect",
                  "saveBtn",
                ],
                gap: "md",
              },
              {
                id: "statsMetric",
                component: "Stat",
                label: "Completed blocks",
                value: { literal: 3 },
              },
            ],
            displayData: {
              banner: "Updated live metrics",
            },
          }),
        },
      },
      content: null as string | null,
    };
  }

  state.round = state.scenario === "surface-update-form" ? 5 : 3;
  return {
    round: state.round,
    toolCall: null,
    content:
      state.scenario === "surface-update-form"
        ? "Form surface updated cleanly."
        : state.scenario === "large-block" || state.scenario === "large-unicode"
          ? "Large fixture closing summary."
          : "Fixture closing summary.",
  };
}

async function handleChatCompletions(
  req: http.IncomingMessage,
  res: http.ServerResponse,
) {
  const body = await readJsonBody(req);
  const messages = Array.isArray(body.messages)
    ? (body.messages as Array<{
        role?: string;
        tool_call_id?: string;
        content?: string;
      }>)
    : [];
  const stream = body.stream === true;
  const outcome = buildRoundOutcome(messages);

  const abortController = new AbortController();
  req.on("close", () => abortController.abort());

  if (
    ((state.holdRound !== null && outcome.round === state.holdRound) ||
      (state.holdRound === null &&
        outcome.round === 3 &&
        state.holdFinalRound)) &&
    !state.released
  ) {
    await waitForRelease(abortController.signal);
    if (abortController.signal.aborted) return;
  }

  if (stream) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    if (outcome.content) {
      if (state.scenario === "streaming-text") {
        for (const content of outcome.content.match(/\S+\s*/g) ?? []) {
          if (res.destroyed) break;
          writeSseChunk(res, { role: "assistant", content }, null);
          await new Promise((resolve) => setTimeout(resolve, 2));
        }
      } else {
        writeSseChunk(
          res,
          { role: "assistant", content: outcome.content },
          null,
        );
      }
    }

    if (outcome.toolCall) {
      writeSseChunk(
        res,
        {
          tool_calls: [
            {
              index: 0,
              id: outcome.toolCall.id,
              type: "function",
              function: outcome.toolCall.function,
            },
          ],
        },
        "tool_calls",
      );
    } else {
      writeSseChunk(res, {}, "stop");
    }

    res.end("data: [DONE]\n\n");
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      id: "chatcmpl-orbit-fixture",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: "orbit-local-fixture",
      choices: [
        {
          index: 0,
          finish_reason: outcome.toolCall ? "tool_calls" : "stop",
          message: outcome.toolCall
            ? {
                role: "assistant",
                content: outcome.content,
                tool_calls: [outcome.toolCall],
              }
            : {
                role: "assistant",
                content: outcome.content,
              },
        },
      ],
    }),
  );
}

async function runServe() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      try {
        await handleChatCompletions(req, res);
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(400, { "Content-Type": "application/json" });
        }
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Invalid request",
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/fixtures/reset") {
      const body = await readJsonBody(req);
      const scenario: ScenarioName =
        body.scenario === "streaming-text"
          ? "streaming-text"
          : body.scenario === "large-unicode"
            ? "large-unicode"
            : body.scenario === "surface-update-form"
              ? "surface-update-form"
              : body.scenario === "large-block"
                ? "large-block"
                : "multi-block";
      releaseWaiters();
      state.scenario = scenario;
      state.round = 0;
      state.holdFinalRound = body.holdFinalRound === true;
      state.holdRound =
        typeof body.holdRound === "number"
          ? body.holdRound
          : state.holdFinalRound
            ? 3
            : null;
      state.released = state.holdRound === null && !state.holdFinalRound;
      state.taskId = typeof body.taskId === "string" ? body.taskId : null;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          scenario: state.scenario,
          round: state.round,
          holdFinalRound: state.holdFinalRound,
          holdRound: state.holdRound,
        }),
      );
      return;
    }

    if (req.method === "GET" && url.pathname === "/fixtures/status") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          scenario: state.scenario,
          round: state.round,
          holdFinalRound: state.holdFinalRound,
          holdRound: state.holdRound,
          released: state.released,
        }),
      );
      return;
    }

    if (req.method === "POST" && url.pathname === "/fixtures/release") {
      const body = await readJsonBody(req);
      releaseWaiters();
      if (typeof body.holdNextRound === "number") {
        state.holdRound = body.holdNextRound;
        state.released = false;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ released: true, round: state.round }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  await new Promise<void>((resolve) => {
    server.listen(PORT, HOST, () => resolve());
  });
  console.log(
    JSON.stringify({
      status: "listening",
      baseUrl: `http://${HOST}:${PORT}/v1`,
    }),
  );

  const shutdown = () => {
    releaseWaiters();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[2] !== "serve") {
  console.error("Usage: pnpm exec tsx scripts/reply-provider-fixture.ts serve");
  process.exit(1);
}

runServe().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
