import { test, expect } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";

let token = process.env.ORBIT_AGENT_BROWSER_TOKEN;
let userJson = process.env.ORBIT_AGENT_BROWSER_USER;

if (!token && existsSync("/tmp/orbit_agent_browser_harness.json")) {
  try {
    const saved = JSON.parse(
      readFileSync("/tmp/orbit_agent_browser_harness.json", "utf-8"),
    );
    token = saved.token;
    userJson = JSON.stringify(saved.user);
  } catch {
    // ignore
  }
}

const serverUrl = process.env.VITE_SERVER_URL || "http://127.0.0.1:3011";
const requireHarness = process.env.ORBIT_REQUIRE_A1_HARNESS === "1";

test.describe("Live Agent Developer Skills & General Conversation (A1)", () => {
  test.skip(
    !token && !requireHarness,
    "ORBIT_AGENT_BROWSER_TOKEN not set; skipping live A1 browser test",
  );

  const user = userJson
    ? JSON.parse(userJson)
    : {
        _id: "seeded-user",
        email: "user@example.test",
        name: "Seeded User",
        role: "USER",
      };

  test.beforeEach(async ({ page }) => {
    if (!token) {
      throw new Error(
        "Missing /tmp/orbit_agent_browser_harness.json or ORBIT_AGENT_BROWSER_TOKEN while ORBIT_REQUIRE_A1_HARNESS=1",
      );
    }

    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) {
        const targetUrl = new URL(url.pathname + url.search, serverUrl);
        return route.continue({ url: targetUrl.href });
      }
      return route.continue();
    });

    await page.addInitScript(
      ({ token, user }) => {
        localStorage.clear();
        localStorage.setItem("token", token);
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("orbit-theme", "light");
        localStorage.setItem("orbit.language", "en");
        localStorage.setItem("orbit.ui-version", "v1");
      },
      { token, user },
    );
  });

  test("answers general questions and conversational plans directly on floating assistant without creating proposals or tasks", async ({
    page,
    request,
  }) => {
    const countAllTasks = async () => {
      const response = await request.get(`${serverUrl}/api/tasks?pageSize=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.ok()).toBeTruthy();
      const data = await response.json();
      return (data.tasks ?? data.data).length as number;
    };

    const initialTaskCount = await countAllTasks();

    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Open assistant" }).click();
    const chat = page.getByRole("region", { name: "Assistant chat" });
    await chat.getByRole("button", { name: "New chat", exact: true }).click();

    const mode = chat.locator("button.chat-mode-toggle");
    if (!(await mode.isVisible())) {
      await chat.getByRole("button", { name: "Expand options" }).click();
    }
    if (await chat.locator("button.chat-mode-toggle--ask").isVisible()) {
      await mode.click();
    }
    await expect(chat.locator("button.chat-mode-toggle--auto")).toBeVisible();

    const composer = chat.getByRole("textbox", { name: "Message" });
    await composer.fill("A1: Explain closures");
    await chat.getByRole("button", { name: "Send message" }).click();

    await expect(
      chat.getByText("A closure keeps access to its lexical scope.", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(chat.getByRole("radio")).toHaveCount(0);
    await expect(chat.getByRole("button", { name: /Confirm \(/ })).toHaveCount(
      0,
    );
    await expect(
      chat.getByRole("button", { name: /Apply changes/i }),
    ).toHaveCount(0);

    // Switch to Ask mode and request a conversational 4-week study plan
    const modeBtn = chat.locator("button.chat-mode-toggle");
    if (!(await modeBtn.isVisible())) {
      await chat.getByRole("button", { name: "Expand options" }).click();
    }
    await modeBtn.click();
    await expect(chat.locator("button.chat-mode-toggle--ask")).toBeVisible();

    await composer.fill("A1: Plan four weeks of React study");
    await chat.getByRole("button", { name: "Send message" }).click();

    await expect(
      chat.getByText(
        "Week 1: JSX & props. Week 2: State & effects. Week 3: Routing & data fetching. Week 4: Testing & performance.",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 15000 });
    await expect(chat.getByRole("radio")).toHaveCount(0);
    await expect(chat.getByRole("button", { name: /Confirm \(/ })).toHaveCount(
      0,
    );
    await expect(
      chat.getByRole("button", { name: /Apply changes/i }),
    ).toHaveCount(0);
    expect(await countAllTasks()).toBe(initialTaskCount);

    // Reload preserves history without showing any developer skill badge
    await page.reload();
    await page.getByRole("button", { name: "Open assistant" }).click();
    await expect(
      chat.getByText("A closure keeps access to its lexical scope.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      chat.getByText(
        "Week 1: JSX & props. Week 2: State & effects. Week 3: Routing & data fetching. Week 4: Testing & performance.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(chat.getByText(/Read: conversation/i)).toHaveCount(0);
    await expect(chat.getByText(/Read: orbit-workspace/i)).toHaveCount(0);
  });

  test("preserves Ask preview, Auto write, and personal skill badges without developer badges on /agent", async ({
    page,
    request,
  }) => {
    const createSkillRes = await request.post(`${serverUrl}/api/ai/skills`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: "Concise Notes",
        description: "Keep notes crisp and bulleted.",
        instructions: "Respond in 2 crisp bullet points.",
        enabled: true,
      },
    });
    expect(createSkillRes.ok()).toBeTruthy();

    const countByTitle = async (title: string) => {
      const response = await request.get(`${serverUrl}/api/tasks?pageSize=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.ok()).toBeTruthy();
      const data = await response.json();
      const tasks: { title: string }[] = data.tasks ?? data.data;
      return tasks.filter((t) => t.title === title).length;
    };
    const previewBefore = await countByTitle("A1 Preview Task");
    const autoBefore = await countByTitle("A1 Auto Task");

    await page.goto("/agent");
    const chat = page.getByRole("region", { name: "Agent conversation" });
    const composer = chat.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeVisible();

    // Personal skill read renders user badge, never developer badge
    await composer.fill("A1: Apply my personal note style");
    await chat.getByRole("button", { name: "Send message" }).click();
    await expect(
      chat.getByText("Applied concise note style.", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(chat.getByText("Read: Concise Notes")).toBeVisible();
    await expect(chat.getByText(/Read: conversation/i)).toHaveCount(0);

    // Ask preview waits for Apply before mutating
    const modeBtn = chat.locator("button.chat-mode-toggle");
    if (!(await modeBtn.isVisible())) {
      await chat.getByRole("button", { name: "Expand options" }).click();
    }
    if (await chat.locator("button.chat-mode-toggle--auto").isVisible()) {
      await modeBtn.click();
    }
    await expect(chat.locator("button.chat-mode-toggle--ask")).toBeVisible();

    await composer.fill("A1: Preview task creation");
    await chat.getByRole("button", { name: "Send message" }).click();
    const applyBtn = chat.getByRole("button", { name: /Apply changes/i });
    await expect(applyBtn).toBeVisible({ timeout: 15000 });
    expect(await countByTitle("A1 Preview Task")).toBe(previewBefore);

    await applyBtn.click();
    await expect
      .poll(() => countByTitle("A1 Preview Task"))
      .toBe(previewBefore + 1);

    // Switch to Auto for direct creation
    if (!(await modeBtn.isVisible())) {
      await chat.getByRole("button", { name: "Expand options" }).click();
    }
    await modeBtn.click();
    await expect(chat.locator("button.chat-mode-toggle--auto")).toBeVisible();

    await composer.fill("A1: Auto create task");
    await chat.getByRole("button", { name: "Send message" }).click();
    await expect(
      chat.getByText("Created A1 Auto Task.", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect.poll(() => countByTitle("A1 Auto Task")).toBe(autoBefore + 1);
  });

  test("works on V2 /v2/agents desktop and mobile layouts", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("orbit.ui-version", "v2");
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/v2/agents");
    const center = page.locator(".v2-agent-center");
    const composer = center.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeVisible();
    await composer.fill("A1: Explain closures");
    await center.getByRole("button", { name: "Send message" }).click();
    await expect(
      center.getByText("A closure keeps access to its lexical scope.", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(center.getByText(/Read: conversation/i)).toHaveCount(0);
    await page.screenshot({
      path: "/home/bonxom/.gemini/antigravity-cli/brain/5410fa89-5d6e-4603-a6ee-5faf1483d5fd/scratch/a1-v2-desktop-1440.png",
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await composer.fill("A1: Plan four weeks of React study");
    await center.getByRole("button", { name: "Send message" }).click();
    await expect(
      center.getByText(
        "Week 1: JSX & props. Week 2: State & effects. Week 3: Routing & data fetching. Week 4: Testing & performance.",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 15000 });
    await expect(composer).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "/home/bonxom/.gemini/antigravity-cli/brain/5410fa89-5d6e-4603-a6ee-5faf1483d5fd/scratch/a1-v2-mobile-390.png",
      fullPage: true,
    });
  });
});
