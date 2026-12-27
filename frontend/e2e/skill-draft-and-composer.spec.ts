import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

test("V2 Welcome centered AttachmentComposer (Option P-A) and SkillDraftCard banner (Option S-B)", async ({
  page,
}) => {
  await installV2Fixture(page, {
    preferredVersion: "v2",
    theme: "light",
    language: "en",
  });

  const convId = "d73e9e4a-8c2f-4e6b-a95c-5d90226f0111";

  await page.route("**/api/ai/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/conversations")) {
      return route.fulfill({
        json: {
          data: [
            {
              id: convId,
              title: "Daily skill draft",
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
            title: "Daily skill draft",
            mode: "auto",
            before: null,
            pending: [],
            messages: [
              {
                id: "u1",
                sender: "user",
                text: "Viết giúp phần Dashboard thống kê cho skill Daily",
                timestamp: "2026-12-27T16:07:00.000Z",
              },
              {
                id: "b1",
                sender: "bot",
                text: "Ní hảo thí chủ, tại hạ đã viết xong phần **Dashboard thống kê** trong bản nháp skill Daily (chưa lưu, thí chủ bấm lưu trong trình biên tập nhé).",
                timestamp: "2026-12-27T16:08:00.000Z",
                skillDraft: {
                  name: "Daily",
                  description:
                    "Dashboard thống kê A2UI chỉ đọc (Stat, Chart, Table) từ dữ liệu thật.",
                  instructions:
                    "## Dashboard thống kê\n- Đọc dữ liệu thật trong đúng khoảng thời gian.\n- Dựng dashboard A2UI chỉ đọc gồm Stat, Chart, Table và một câu nhận xét ngắn.",
                  expiresAt: "2027-01-19T00:00:00.000Z",
                },
              },
            ],
          },
        },
      });
    }
    return route.fulfill({ json: { data: [] } });
  });

  // 1. Welcome screen: Option P-A integrated tray inside centered composer
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/v2/agents");
  await page.waitForLoadState("networkidle");

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNgGAWjAAQAAAYAATx3R1IAAAAASUVORK5CYII=",
    "base64",
  );
  const pdf = Buffer.from("%PDF-1.4\n%Orbit test\n", "utf8");

  await page.getByLabel("Choose files").setInputFiles([
    { name: "Intent-aligned.pdf", mimeType: "application/pdf", buffer: pdf },
    { name: "image.png", mimeType: "image/png", buffer: png },
  ]);

  const composer = page.locator(".agent-workspace-composer");
  const selectedList = page.getByRole("list", { name: "Selected attachments" });
  await expect(selectedList).toBeVisible();
  await expect(page.getByText("Intent-aligned.pdf")).toBeVisible();
  await expect(page.getByText("PDF · 1 KB")).toBeVisible();
  const thumb = page.getByTestId("attachment-composer-thumb");
  await expect(thumb).toBeVisible();
  await expect(thumb).toHaveAttribute("src", /^blob:/);

  // Verify the attachment tray is aligned inside the centered composer (not hugging viewport left)
  const composerBox = await composer.boundingBox();
  const listBox = await selectedList.boundingBox();
  const hint = page.getByText(/Add a message to send\./);
  await expect(hint).toBeVisible();
  const hintBox = await hint.boundingBox();

  expect(composerBox).not.toBeNull();
  expect(listBox).not.toBeNull();
  expect(hintBox).not.toBeNull();
  expect(listBox!.x).toBeGreaterThanOrEqual(composerBox!.x);
  expect(listBox!.x + listBox!.width).toBeLessThanOrEqual(
    composerBox!.x + composerBox!.width + 2,
  );
  expect(hintBox!.x).toBeGreaterThanOrEqual(composerBox!.x);

  await page.screenshot({
    path: "/tmp/todoapp-welcome-composer-light.png",
  });

  // 2. Active conversation: Option S-B SkillDraftCard horizontal banner
  await page.goto(`/v2/agents?conversation=${convId}`);
  await page.waitForLoadState("networkidle");

  const openBtn = page.getByRole("button", { name: "Open as new skill" });
  await expect(openBtn).toBeVisible();
  await expect(openBtn).toHaveCSS("color", "rgb(255, 255, 255)");

  const previewBtn = page.getByRole("button", { name: "Preview" });
  await expect(previewBtn).toHaveAttribute("aria-expanded", "false");

  await page.screenshot({
    path: "/tmp/todoapp-skill-draft-light.png",
  });

  await previewBtn.click();
  await expect(
    page.getByRole("button", { name: "Hide", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByText(/Dựng dashboard A2UI chỉ đọc gồm Stat, Chart, Table/),
  ).toBeVisible();

  // Dark mode + Mobile 375px check with zero horizontal overflow
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await page.waitForTimeout(250);
  await page.screenshot({
    path: "/tmp/todoapp-skill-draft-dark.png",
  });

  await page.setViewportSize({ width: 375, height: 812 });
  const hasOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
  await page.screenshot({
    path: "/tmp/todoapp-skill-draft-mobile-dark.png",
  });
});
