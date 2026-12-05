import { expect, test } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const SEED_METADATA_PATH = "/tmp/orbit_ui_action_live_seed.json";
const RESUME_HANDOFF_PATH = "/tmp/orbit_ui_resume_handoff.json";
const DEFAULT_TEST_CREDENTIAL = "Orbit-Local-Playwright-Only-Pass#2026";
const FIXTURE_BASE_URL = "http://127.0.0.1:4012";
const RESUME_MODE = process.env.ORBIT_LIVE_RESUME_MODE ?? "";

interface SeedMetadata {
  baseUrl: string;
  dbName: string;
  users: {
    primary: { id: string; email: string };
    foreign: { id: string; email: string };
  };
  tasks: Record<string, string>;
}

function loadSeed(): SeedMetadata | null {
  if (!existsSync(SEED_METADATA_PATH)) return null;
  try {
    return JSON.parse(
      readFileSync(SEED_METADATA_PATH, "utf-8"),
    ) as SeedMetadata;
  } catch {
    return null;
  }
}

const seed = loadSeed();

async function resetFixture(
  request: import("@playwright/test").APIRequestContext,
  options: {
    scenario:
      | "multi-block"
      | "large-block"
      | "large-unicode"
      | "surface-update-form"
      | "streaming-text";
    holdFinalRound?: boolean;
    holdRound?: number | null;
    taskId?: string | null;
  },
) {
  const res = await request.post(`${FIXTURE_BASE_URL}/fixtures/reset`, {
    data: options,
  });
  expect(res.ok()).toBeTruthy();
}

async function releaseFixture(
  request: import("@playwright/test").APIRequestContext,
  holdNextRound?: number,
) {
  const res = await request.post(`${FIXTURE_BASE_URL}/fixtures/release`, {
    data: holdNextRound !== undefined ? { holdNextRound } : {},
  });
  expect(res.ok()).toBeTruthy();
}

test.describe("Live Progressive A2UI & Recovery", () => {
  test.skip(
    !seed || !seed.tasks.progressiveFormId,
    "Live progressive seed server metadata missing at /tmp/orbit_ui_action_live_seed.json",
  );

  let token = "";
  let primaryUser: Record<string, unknown> = {};
  let startedTurns: Array<{ conversationId: string; turnId: string }> = [];

  test.beforeAll(async ({ request }) => {
    if (!seed) return;
    const credential =
      process.env.ORBIT_UI_ACTION_TEST_SECRET || DEFAULT_TEST_CREDENTIAL;
    const res = await request.post(`${seed.baseUrl}/api/auth/login`, {
      data: {
        email: seed.users.primary.email,
        password: credential,
      },
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    token = body.accessToken || body.token;
    primaryUser = body.user;
    expect(token).toBeTruthy();
  });

  test.beforeEach(async ({ page }) => {
    startedTurns = [];
    page.on("response", (res) => {
      if (
        res.request().method() === "POST" &&
        /\/api\/ai\/conversations\/[^/]+\/turns$/.test(res.url()) &&
        res.status() === 202
      ) {
        void res
          .json()
          .then(
            (json: { data?: { conversationId?: string; turnId?: string } }) => {
              if (json?.data?.conversationId && json?.data?.turnId) {
                startedTurns.push({
                  conversationId: json.data.conversationId,
                  turnId: json.data.turnId,
                });
              }
            },
          )
          .catch(() => {});
      }
    });

    await page.addInitScript(
      ({ authToken, userObj }) => {
        localStorage.clear();
        localStorage.setItem("token", authToken);
        localStorage.setItem("user", JSON.stringify(userObj));
        localStorage.setItem("orbit-theme", "light");
        localStorage.setItem("orbit.language", "en");
        localStorage.setItem("orbit.ui-version", "v1");

        // Passive SSE frame observer (passes through real responses unmodified).
        const observedFrames: Array<{
          event: string;
          seq: number;
          bytes: number;
          payload: Record<string, unknown>;
          ts: number;
        }> = [];
        (
          window as unknown as {
            __orbitSseObserver?: unknown;
          }
        ).__orbitSseObserver = { observedFrames };

        const origFetch = window.fetch.bind(window);
        window.fetch = async (input, init) => {
          const url = typeof input === "string" ? input : input.url;
          const res = await origFetch(input, init);
          if (url.includes("/events") && res.body) {
            const [forCaller, forObserver] = res.body.tee();
            const reader = forObserver.getReader();
            const decoder = new TextDecoder();
            let buf = "";
            void (async () => {
              try {
                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  buf += decoder.decode(value, { stream: true });
                  const blocks = buf.split("\n\n");
                  buf = blocks.pop() ?? "";
                  for (const block of blocks) {
                    const evLine = block
                      .split("\n")
                      .find((l) => l.startsWith("event: "));
                    const dataLine = block
                      .split("\n")
                      .find((l) => l.startsWith("data: "));
                    if (!evLine || !dataLine) continue;
                    const eventName = evLine.slice(7).trim();
                    const rawJson = dataLine.slice(6);
                    const bytes = new TextEncoder().encode(rawJson).length;
                    const parsed = JSON.parse(rawJson) as {
                      seq: number;
                      payload: Record<string, unknown>;
                    };
                    observedFrames.push({
                      event: eventName,
                      seq: parsed.seq,
                      bytes,
                      payload: parsed.payload ?? {},
                      ts: Date.now(),
                    });
                  }
                }
              } catch {
                // ignore aborted stream read
              }
            })();
            return new Response(forCaller, {
              status: res.status,
              statusText: res.statusText,
              headers: res.headers,
            });
          }
          return res;
        };
      },
      { authToken: token, userObj: primaryUser },
    );
  });

  async function startPromptInFreshChat(
    page: import("@playwright/test").Page,
    promptText: string,
  ) {
    await page.goto("/agent");
    const composer = page.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeVisible();
    await composer.fill(promptText);
    await page.keyboard.press("Enter");
  }

  test("streams provider text in durable batches without duplicating the completed reply", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    await resetFixture(request, { scenario: "streaming-text" });
    const expected = Array.from(
      { length: 64 },
      (_, i) => `token${String(i).padStart(2, "0")}`,
    ).join(" ");
    const started = Date.now();
    await startPromptInFreshChat(page, "Stream the fixture tokens");
    const frames = () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __orbitSseObserver: {
                observedFrames: Array<{
                  event: string;
                  ts: number;
                  payload: { text?: string };
                }>;
              };
            }
          ).__orbitSseObserver.observedFrames,
      );
    await expect
      .poll(async () =>
        (await frames()).some((frame) => frame.event === "turn.finished"),
      )
      .toBe(true);
    await expect(page.getByText(expected, { exact: true })).toHaveCount(1);
    const received = await frames();
    const deltas = received.filter(
      (frame) => frame.event === "assistant.delta",
    );
    expect(deltas.map((frame) => frame.payload.text ?? "").join("")).toBe(
      expected,
    );
    expect(deltas.length).toBeGreaterThan(0);
    expect(deltas.length).toBeLessThan(32);
    expect(deltas[0].ts).toBeLessThan(
      received.find((frame) => frame.event === "turn.finished")!.ts,
    );
    await testInfo.attach("streaming-batches.json", {
      body: JSON.stringify({
        providerChunks: 64,
        durableTextEvents: deltas.length,
        totalMs: Date.now() - started,
        firstToLastDeltaMs: deltas.at(-1)!.ts - deltas[0].ts,
      }),
      contentType: "application/json",
    });
  });

  test("1. P1/P9: renders complete early UI block before barrier, blocks premature actions, and keeps identical IDs", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    if (!seed) return;

    await resetFixture(request, {
      scenario: "multi-block",
      holdRound: 3,
    });

    await startPromptInFreshChat(page, "Show held multi-block study plan");

    // Ready UI block MUST appear while provider is still held at round 3
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();
    const visibleTs = Date.now();

    const observerSnapshot = await page.evaluate(() => {
      const obs = (
        window as unknown as {
          __orbitSseObserver: {
            observedFrames: Array<{
              event: string;
              seq: number;
              bytes: number;
              payload: {
                blockId?: string;
                block?: {
                  id?: string;
                  surface?: { a2ui?: { surfaceId?: string } };
                };
              };
            }>;
          };
        }
      ).__orbitSseObserver;
      return obs;
    });

    await expect.poll(() => startedTurns.length).toBeGreaterThanOrEqual(1);
    const { conversationId, turnId } = startedTurns[0];
    const finishedBeforeRelease = observerSnapshot.observedFrames.some(
      (f) => f.event === "turn.finished",
    );
    expect(finishedBeforeRelease).toBe(false);

    const earlyCommit = observerSnapshot.observedFrames.find(
      (f) => f.event === "reply.block.committed" && f.payload.block?.surface,
    );
    expect(earlyCommit).toBeTruthy();
    const earlySurfaceId =
      earlyCommit!.payload.block!.surface!.a2ui!.surfaceId!;

    const midSnap = await request.get(
      `${seed.baseUrl}/api/ai/conversations/${conversationId}/turns/${turnId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect((await midSnap.json()).data.status).toBe("processing");

    // Premature action execution rejected with 409 while still processing
    const prematureAction = await request.post(
      `${seed.baseUrl}/api/ai/conversations/${conversationId}/turns/${turnId}/surfaces/${earlySurfaceId}/actions`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          requestId: "11111111-1111-4111-8111-111111111111",
          actionId: "22222222-2222-4222-8222-222222222222",
        },
      },
    );
    expect(prematureAction.status()).toBe(409);

    // Release provider barrier -> turn completes after UI became visible
    await releaseFixture(request);
    await expect(
      page.getByText("Fixture closing summary.", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /dừng|stop/i })).toHaveCount(
      0,
    );

    const finalObserver = await page.evaluate(() => {
      return (
        window as unknown as {
          __orbitSseObserver: {
            observedFrames: Array<{
              event: string;
              seq: number;
              bytes: number;
              ts: number;
            }>;
          };
        }
      ).__orbitSseObserver.observedFrames;
    });

    const finishedFrame = finalObserver.find(
      (f) => f.event === "turn.finished",
    );
    expect(finishedFrame).toBeTruthy();
    expect(finishedFrame!.ts).toBeGreaterThanOrEqual(visibleTs - 200);

    // Strictly increasing seq & bounded payload <= 16 KiB
    for (let i = 1; i < finalObserver.length; i++) {
      expect(finalObserver[i].seq).toBeGreaterThan(finalObserver[i - 1].seq);
    }
    for (const frame of finalObserver) {
      if (
        frame.event === "reply.part" ||
        frame.event === "reply.block.committed"
      ) {
        expect(frame.bytes).toBeLessThanOrEqual(16 * 1024);
      }
    }

    const doneSnap = await (
      await request.get(
        `${seed.baseUrl}/api/ai/conversations/${conversationId}/turns/${turnId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    expect(doneSnap.data.status).toBe("completed");
    const completedSurfaceBlock = doneSnap.data.result.reply.blocks.find(
      (b: { id: string }) => b.id === earlyCommit!.payload.blockId,
    );
    expect(completedSurfaceBlock).toBeTruthy();
    expect(completedSurfaceBlock.surface.a2ui.surfaceId).toBe(earlySurfaceId);
  });

  test("2. P2/P8: delivers >16 KiB Unicode block via bounded reply.part chunks and survives reload", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    if (!seed) return;

    await resetFixture(request, { scenario: "large-unicode" });
    await startPromptInFreshChat(page, "Show large Unicode table");

    await expect(
      page.getByText(/Ôn tập 📚 日本語 — Focus session #40/),
    ).toBeVisible();
    await expect(
      page.getByText("Large fixture closing summary."),
    ).toBeVisible();

    const obs = await page.evaluate(() => {
      return (
        window as unknown as {
          __orbitSseObserver: {
            observedFrames: Array<{
              event: string;
              bytes: number;
              payload: { inline?: boolean; totalParts?: number };
            }>;
          };
        }
      ).__orbitSseObserver;
    });

    const parts = obs.observedFrames.filter((f) => f.event === "reply.part");
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.bytes).toBeLessThanOrEqual(16 * 1024);
    }
    const chunkedCommit = obs.observedFrames.find(
      (f) => f.event === "reply.block.committed" && f.payload.inline === false,
    );
    expect(chunkedCommit).toBeTruthy();

    await expect.poll(() => startedTurns.length).toBeGreaterThanOrEqual(1);
    const convId = startedTurns[0].conversationId;
    await page.goto(`/agent?conversation=${convId}`);
    await expect(
      page.getByText(/Ôn tập 📚 日本語 — Focus session #40/),
    ).toBeVisible();
  });

  test("P4: reloads after receiving only part of a real chunked transfer", async ({
    page,
    request,
    context,
  }) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    await resetFixture(request, { scenario: "large-unicode" });
    await page.goto("/agent");
    const composer = page.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeVisible();
    // Simulate a proxy dropping the connection after a genuine part frame.
    // Delay only real response bytes; never create or modify any SSE payload.
    await page.evaluate(() => {
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const response = await originalFetch(input, init);
        const url = typeof input === "string" ? input : input.url;
        if (!url.includes("/events") || !response.body) return response;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffered = "";
        let held = false;
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (held) return new Promise<void>(() => {});
            const { value, done } = await reader.read();
            if (done) {
              controller.close();
              return;
            }
            buffered += decoder.decode(value, { stream: true });
            const part = buffered.indexOf("event: reply.part");
            const boundary = part < 0 ? -1 : buffered.indexOf("\n\n", part);
            if (boundary >= 0) {
              controller.enqueue(
                new TextEncoder().encode(buffered.slice(0, boundary + 2)),
              );
              held = true;
              (
                window as unknown as { __orbitHeldPartial: boolean }
              ).__orbitHeldPartial = true;
            } else if (part < 0 && buffered.endsWith("\n\n")) {
              controller.enqueue(new TextEncoder().encode(buffered));
              buffered = "";
            }
          },
          cancel: () => reader.cancel(),
        });
        return new Response(body, {
          status: response.status,
          headers: response.headers,
        });
      };
    });
    await composer.fill("Large transfer interrupted at the network");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () =>
        (window as unknown as { __orbitHeldPartial: boolean })
          .__orbitHeldPartial,
    );
    await expect(
      page.getByText(/Ôn tập 📚 日本語 — Focus session #40/),
    ).toHaveCount(0);
    await expect.poll(() => startedTurns.length).toBeGreaterThanOrEqual(1);
    await context.setOffline(true);
    await context.setOffline(false);
    await page.goto(`/agent?conversation=${startedTurns[0].conversationId}`);
    await expect(
      page.getByText(/Ôn tập 📚 日本語 — Focus session #40/),
    ).toHaveCount(1);
  });

  test("3. P4: reloads mid-stream after early block and converges cleanly without duplicate blocks", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    if (!seed) return;

    await resetFixture(request, {
      scenario: "multi-block",
      holdRound: 3,
    });
    await startPromptInFreshChat(page, "Reload mid-stream study plan");
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();

    await expect.poll(() => startedTurns.length).toBeGreaterThanOrEqual(1);
    const convId = startedTurns[0].conversationId;

    await page.goto(`/agent?conversation=${convId}`);
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();
    await expect(
      page.getByText("Fixture intro before UI.", { exact: true }),
    ).toHaveCount(1);

    await releaseFixture(request);
    await expect(
      page.getByText("Fixture closing summary.", { exact: true }),
    ).toBeVisible();
    expect(await page.getByText("Fixture Study Plan").count()).toBe(1);
  });

  test("4. P5: cancels mid-stream after early block, retains partial block, and unlocks conversation", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    if (!seed) return;

    await resetFixture(request, {
      scenario: "multi-block",
      holdRound: 3,
    });
    await startPromptInFreshChat(page, "Cancel mid-stream study plan");
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();

    const stopBtn = page.getByRole("button", { name: /dừng|stop/i });
    await expect(stopBtn).toBeVisible();
    await stopBtn.click();
    await expect(stopBtn).toHaveCount(0);
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();

    // Subsequent prompt in the same conversation succeeds (lock released)
    await resetFixture(request, { scenario: "multi-block" });
    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.fill("Follow-up after cancel");
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Fixture closing summary.", { exact: true }),
    ).toBeVisible();
  });

  test("5. P6: preserves dirty v2 form input & focus across live update_reply_surface and saves real task update", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE === "setup" || RESUME_MODE === "verify");
    if (!seed) return;

    const resetTaskRes = await request.put(
      `${seed.baseUrl}/api/tasks/${seed.tasks.progressiveFormId}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { title: "Original", priority: "Medium" },
      },
    );
    expect(resetTaskRes.ok()).toBeTruthy();

    await resetFixture(request, {
      scenario: "surface-update-form",
      taskId: seed.tasks.progressiveFormId,
      holdRound: 3,
    });
    await startPromptInFreshChat(page, "Open live updating task editor");

    await expect(page.getByText("Initial live metrics")).toBeVisible();
    const titleInput = page.getByLabel("Task title");
    await expect(titleInput).toHaveValue("Original");

    const priority = page.getByLabel("Priority", { exact: true });
    await priority.selectOption("High");
    await titleInput.click();
    await titleInput.press("End");
    await page.keyboard.type(" draft");
    await expect(titleInput).toHaveValue("Original draft");
    await expect(titleInput).toBeFocused();

    await expect(
      page.getByRole("button", { name: "Save changes" }),
    ).toBeDisabled();

    // Release Round 3 -> emit another block, then update the original surface.
    await releaseFixture(request);

    await expect(page.getByText("Updated live metrics")).toBeVisible();
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();
    await expect(priority).toHaveValue("High");
    await expect(page.getByText("Completed blocks")).toBeVisible();
    await expect(titleInput).toHaveValue("Original draft");
    await expect(titleInput).toBeFocused();

    const saveBtn = page.getByRole("button", { name: "Save changes" });
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    await expect(page.getByRole("status")).toContainText(
      /Updated "Original draft"/i,
    );
    await expect
      .poll(async () => {
        const res = await request.get(
          `${seed.baseUrl}/api/tasks/${seed.tasks.progressiveFormId}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        return (await res.json()).title;
      })
      .toBe("Original draft");
  });

  test("P9 flags-off plain SSE retains durable text streaming", async ({
    page,
    request,
  }) => {
    test.skip(process.env.ORBIT_LIVE_FLAGS_OFF !== "true");
    await resetFixture(request, { scenario: "streaming-text" });
    await startPromptInFreshChat(
      page,
      "Plain streaming with progressive flags off",
    );
    const expected = Array.from(
      { length: 64 },
      (_, i) => `token${String(i).padStart(2, "0")}`,
    ).join(" ");
    await expect(page.getByText(expected, { exact: true })).toHaveCount(1);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as {
              __orbitSseObserver: { observedFrames: Array<{ event: string }> };
            }
          ).__orbitSseObserver.observedFrames.some(
            (frame) => frame.event === "turn.finished",
          ),
        ),
      )
      .toBe(true);
    const names = await page.evaluate(() =>
      (
        window as unknown as {
          __orbitSseObserver: { observedFrames: Array<{ event: string }> };
        }
      ).__orbitSseObserver.observedFrames.map((frame) => frame.event),
    );
    expect(names).toContain("assistant.delta");
    expect(names).not.toContain("reply.part");
    expect(names).not.toContain("reply.block.committed");
    expect(names).not.toContain("surface.updated");
  });

  test("6a. P3 setup: starts held turn and saves handoff metadata for SIGKILL", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE !== "setup");
    if (!seed) return;

    await resetFixture(request, {
      scenario: "multi-block",
      holdRound: 3,
    });
    await startPromptInFreshChat(page, "Turn interrupted by SIGKILL");
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();

    await expect.poll(() => startedTurns.length).toBeGreaterThanOrEqual(1);
    const { conversationId, turnId } = startedTurns[0];
    writeFileSync(
      RESUME_HANDOFF_PATH,
      JSON.stringify({ conversationId, turnId }, null, 2),
    );
  });

  test("6b. P3 verify: renders recovered interrupted turn & partial UI after SIGKILL + resume and unlocks follow-up", async ({
    page,
    request,
  }) => {
    test.skip(RESUME_MODE !== "verify");
    if (!seed) return;

    const handoff = JSON.parse(readFileSync(RESUME_HANDOFF_PATH, "utf-8")) as {
      conversationId: string;
      turnId: string;
    };

    const snapRes = await request.get(
      `${seed.baseUrl}/api/ai/conversations/${handoff.conversationId}/turns/${handoff.turnId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(snapRes.ok()).toBeTruthy();
    const snapJson = await snapRes.json();
    expect(snapJson.data.status).toBe("interrupted");
    expect(snapJson.data.result.reply.blocks.length).toBeGreaterThanOrEqual(1);

    await page.goto(`/agent?conversation=${handoff.conversationId}`);
    await expect(page.getByText("Fixture Study Plan")).toBeVisible();

    // Release any lingering fixture waiter & verify new turn runs after recovery
    await releaseFixture(request);
    await resetFixture(request, { scenario: "multi-block" });
    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.fill("Post-resume continuation");
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Fixture closing summary.", { exact: true }),
    ).toBeVisible();
  });
});
