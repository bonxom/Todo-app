import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

test("Mermaid mindmap single header, floating zoom pill, SVG download and Markdown bare URL autolink", async ({
  page,
}) => {
  await installV2Fixture(page, {
    preferredVersion: "v2",
    theme: "light",
    language: "vi",
  });

  const convId = "c82b0c8e-9214-4d04-a81c-83b0f561c001";
  const mindmapReply = [
    "Dưới đây là sơ đồ tư duy Formal Verification:",
    "",
    "```mermaid",
    "mindmap",
    "  root((Formal Verification))",
    "    Khái niệm",
    "      Logic & toán học",
    "      Verification",
    "      Validation",
    "    Lean",
    "      Theorem -> Proof -> Kernel",
    "      Dependent Type Theory",
    "    Hạn chế",
    "      Specification",
    "      Proof",
    "    AI/LLM hỗ trợ",
    "      Sinh Theorem & Proof",
    "      Kernel phán quyết",
    "```",
  ].join("\n");

  const linksReply = [
    "Đây là link lời mời cộng tác GitHub từ @TuLa-1031:",
    "",
    "**Link chấp nhận/từ chối lời mời:**",
    "https://github.com/TuLa-1031/alones-harness/invitations",
    "",
    "**Trang repo:**",
    "https://github.com/TuLa-1031/alones-harness",
    "",
    "Vài điều đáng lưu ý:",
    "- Lời mời sẽ **hết hạn sau 7 ngày**.",
    "- Kiểm tra đúng tài khoản GitHub **bonxom** nếu thấy lỗi 404.",
  ].join("\n");

  await page.route("**/api/ai/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/conversations")) {
      return route.fulfill({
        json: {
          data: [
            {
              id: convId,
              title: "Mindmap & GitHub links",
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      });
    }
    if (path.endsWith(`/conversations/${convId}`)) {
      return route.fulfill({
        json: {
          data: {
            conversationId: convId,
            title: "Mindmap & GitHub links",
            mode: "auto",
            before: null,
            pending: [],
            messages: [
              {
                id: "u1",
                sender: "user",
                text: "Tóm tắt thành mindmap và gửi link https://github.com/TuLa-1031/alones-harness",
                timestamp: "2026-12-27T12:40:00.000Z",
              },
              {
                id: "b1",
                sender: "bot",
                text: mindmapReply,
                timestamp: "2026-12-27T12:40:10.000Z",
              },
              {
                id: "b2",
                sender: "bot",
                text: linksReply,
                timestamp: "2026-12-27T12:41:00.000Z",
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

  // 1. Bare URLs in bot reply become clickable links with Orbit accent ink and copy buttons
  const inviteLink = page.getByRole("link", {
    name: "https://github.com/TuLa-1031/alones-harness/invitations",
  });
  await expect(inviteLink).toBeVisible();
  await expect(inviteLink).toHaveAttribute(
    "href",
    "https://github.com/TuLa-1031/alones-harness/invitations",
  );
  await expect(inviteLink).toHaveAttribute("target", "_blank");

  const accent = await page.locator(".v2-agents").evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--v2-accent)";
    el.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(inviteLink).toHaveCSS("color", accent);

  // Bare URL inside user bubble preserves white user ink (not accent-on-accent)
  const userLink = page
    .locator(".chat-message--user")
    .getByRole("link", { name: "https://github.com/TuLa-1031/alones-harness" });
  await expect(userLink).toBeVisible();
  await expect(userLink).toHaveCSS("color", "rgb(255, 255, 255)");

  // Quick-copy buttons exist for bare URLs
  await expect(
    page.getByRole("button", { name: "Sao chép liên kết" }).first(),
  ).toBeVisible();

  // 2. Mermaid Mindmap renders with single header, floating zoom pill, and SVG download
  const canvas = page.getByTestId("mermaid-diagram-canvas");
  await expect(canvas.locator("svg")).toBeVisible();
  await expect(page.getByText("Phóng to để xem rõ hơn")).toHaveCount(0);

  const zoomOutBtn = page.getByRole("button", { name: "Thu nhỏ sơ đồ" });
  await expect(zoomOutBtn).toBeEnabled();
  await zoomOutBtn.click();
  await expect(
    page.getByRole("button", { name: "Đặt lại độ phóng đại sơ đồ" }),
  ).toHaveText("75%");
  await page
    .getByRole("button", { name: "Đặt lại độ phóng đại sơ đồ" })
    .click();
  await expect(
    page.getByRole("button", { name: "Đặt lại độ phóng đại sơ đồ" }),
  ).toHaveText("100%");

  const svgDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tải xuống SVG" }).click();
  expect((await svgDownloadPromise).suggestedFilename()).toBe(
    "orbit-diagram.svg",
  );

  // Scroll mindmap into view and capture Light screenshot
  await canvas.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/tmp/todoapp-chat-rich-ui-mindmap-light.png",
  });

  // Scroll links reply into view and capture Light screenshot
  await inviteLink.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/tmp/todoapp-chat-rich-ui-links-light.png",
  });

  // Switch to Dark mode and verify mindmap + links screenshots
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await page.waitForTimeout(300);
  await canvas.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/tmp/todoapp-chat-rich-ui-mindmap-dark.png",
  });

  // Check Mobile 375px viewport with zero horizontal overflow
  await page.setViewportSize({ width: 375, height: 812 });
  await inviteLink.scrollIntoViewIfNeeded();
  const hasOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
  await page.screenshot({
    path: "/tmp/todoapp-chat-rich-ui-mobile-dark.png",
  });
});
