import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

test("V2 inline message edit (Option E-B): preserves attachment, dims later turns, truncates and streams replacement reply", async ({
  page,
}) => {
  await installV2Fixture(page, {
    preferredVersion: "v2",
    theme: "light",
    language: "vi",
  });

  const convId = "9f1f55d8-4a84-49cf-a69f-91f2a1019777";
  const pdfFile = {
    id: "att-pdf-edit-1",
    name: "Formal_Verification_GioiThieu.pdf",
    mimeType: "application/pdf",
    size: 369 * 1024,
  };
  const editedTurnId = "turn-1-edited";
  let edited = false;
  let editRequestBody: Record<string, unknown> | null = null;

  await page.route("**/api/ai/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();

    if (
      path.endsWith(`/conversations/${convId}/turns/turn-1/edit`) &&
      method === "POST"
    ) {
      editRequestBody = route.request().postDataJSON();
      edited = true;
      return route.fulfill({
        status: 202,
        json: {
          data: {
            turnId: editedTurnId,
            conversationId: convId,
            requestId: String(editRequestBody?.requestId ?? "req-edit"),
            status: "processing",
            partialResponse: "",
            lastEventSeq: 1,
            toolProgress: [],
            deadlineAt: new Date(Date.now() + 300_000).toISOString(),
          },
        },
      });
    }

    if (
      path.endsWith(`/conversations/${convId}/turns/${editedTurnId}/events`) &&
      method === "GET"
    ) {
      const sseBody = [
        `id: 2\nevent: assistant.delta\ndata: ${JSON.stringify({
          version: 1,
          seq: 2,
          turnId: editedTurnId,
          payload: {
            delta:
              "3 ý chính của tài liệu:\n1. Khái niệm kiểm chứng hình thức.\n2. Ứng dụng thực tế (seL4, AWS Cedar).\n3. Vai trò của Lean & AI.",
          },
        })}\n\n`,
        `id: 3\nevent: turn.finished\ndata: ${JSON.stringify({
          version: 1,
          seq: 3,
          turnId: editedTurnId,
          payload: { status: "completed" },
        })}\n\n`,
      ].join("");

      return route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store, no-transform",
        },
        body: sseBody,
      });
    }

    if (path.endsWith("/conversations") && method === "GET") {
      return route.fulfill({
        json: {
          data: [
            {
              id: convId,
              title: "Tóm tắt tài liệu",
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      });
    }

    if (path.endsWith(`/conversations/${convId}`) && method === "GET") {
      return route.fulfill({
        json: {
          data: {
            conversationId: convId,
            title: "Tóm tắt tài liệu",
            mode: "auto",
            before: null,
            pending: [],
            messages: edited
              ? [
                  {
                    id: `${editedTurnId}:user`,
                    turnId: editedTurnId,
                    sender: "user",
                    text: String(
                      editRequestBody?.userInput ??
                        "Tóm tắt thành 3 ý chính ngắn gọn",
                    ),
                    timestamp: "2026-12-28T10:05:00.000Z",
                    attachments: [pdfFile],
                  },
                  {
                    id: `${editedTurnId}:bot`,
                    turnId: editedTurnId,
                    sender: "bot",
                    text: "3 ý chính của tài liệu:\n1. Khái niệm kiểm chứng hình thức.\n2. Ứng dụng thực tế (seL4, AWS Cedar).\n3. Vai trò của Lean & AI.",
                    timestamp: "2026-12-28T10:05:04.000Z",
                  },
                ]
              : [
                  {
                    id: "turn-1:user",
                    turnId: "turn-1",
                    sender: "user",
                    text: "Tóm tắt đi",
                    timestamp: "2026-12-28T10:00:00.000Z",
                    attachments: [pdfFile],
                  },
                  {
                    id: "turn-1:bot",
                    turnId: "turn-1",
                    sender: "bot",
                    text: "Đây là bản tóm tắt đầy đủ ban đầu của tài liệu Formal Verification.",
                    timestamp: "2026-12-28T10:00:10.000Z",
                  },
                  {
                    id: "turn-2:user",
                    turnId: "turn-2",
                    sender: "user",
                    text: "Giải thích sâu hơn về Lean nhé",
                    timestamp: "2026-12-28T10:02:00.000Z",
                  },
                  {
                    id: "turn-2:bot",
                    turnId: "turn-2",
                    sender: "bot",
                    text: "Lean là ngôn ngữ chứng minh định lý dựa trên Dependent Type Theory.",
                    timestamp: "2026-12-28T10:02:08.000Z",
                  },
                ],
          },
        },
      });
    }

    return route.fulfill({ json: { data: [] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/v2/agents?conversation=${convId}`);
  await page.waitForLoadState("networkidle");

  // Hover first user row to reveal Option E-B Copy + Edit icons beneath the bubble
  const firstUserRow = page.locator(".chat-message-row--user").first();
  await firstUserRow.hover();

  const editButton = firstUserRow.getByRole("button", {
    name: "Chỉnh sửa tin nhắn",
  });
  await expect(editButton).toBeVisible();
  await editButton.click();

  // Verify Option E-B Glass Edit Card opens with preserved PDF attachment above
  const editorCard = page.getByTestId("user-message-editor");
  await expect(editorCard).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Tải xuống Formal_Verification_GioiThieu.pdf",
    }),
  ).toBeVisible();
  await expect(
    editorCard.getByText(
      "Sẽ xóa 1 lượt phía sau (công việc đã tạo vẫn giữ nguyên).",
    ),
  ).toBeVisible();

  // Verify downstream messages are dimmed
  await expect(page.locator('[data-edit-dimmed="true"]')).toHaveCount(3);

  // Edit text and verify primary Resend button contrast (white ink)
  const textarea = editorCard.getByRole("textbox", {
    name: "Chỉnh sửa tin nhắn",
  });
  await textarea.fill("Tóm tắt thành 3 ý chính ngắn gọn");

  const resendButton = editorCard.getByRole("button", { name: "Gửi lại" });
  await expect(resendButton).toBeEnabled();
  await expect(resendButton).toHaveCSS("color", "rgb(255, 255, 255)");

  // Screenshot Desktop Light (active edit card)
  await page.screenshot({
    path: "/tmp/todoapp-edit-message-desktop-light.png",
    fullPage: true,
  });

  // Screenshot Desktop Dark (active edit card)
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await page.waitForTimeout(250);
  await page.screenshot({
    path: "/tmp/todoapp-edit-message-desktop-dark.png",
    fullPage: true,
  });

  // Screenshot Mobile 375px Light + assert zero horizontal overflow
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-theme", "light");
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(250);
  const mobileOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(mobileOverflow).toBe(false);
  await page.screenshot({
    path: "/tmp/todoapp-edit-message-mobile-light.png",
    fullPage: true,
  });

  // Switch back to Desktop 1440px and submit the edit
  await page.setViewportSize({ width: 1440, height: 900 });
  await resendButton.click();

  // Assert editor closes, POST /edit fired with expected payload, later turn removed, and replacement reply rendered
  await expect(editorCard).toHaveCount(0);
  await expect(
    page.getByText("3 ý chính của tài liệu:", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("Giải thích sâu hơn về Lean nhé")).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Tải xuống Formal_Verification_GioiThieu.pdf",
    }),
  ).toBeVisible();

  expect(editRequestBody).toMatchObject({
    userInput: "Tóm tắt thành 3 ý chính ngắn gọn",
    mode: "auto",
  });

  await page.screenshot({
    path: "/tmp/todoapp-edit-message-after-resend.png",
    fullPage: true,
  });
});
