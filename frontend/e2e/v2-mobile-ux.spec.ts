import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";

const SHOTS_DIR = "test-results/v2-mobile-ux";

test.describe("V2 Mobile-Native Responsive UX", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`Mobile 390x844 shell, bottom nav, bottom sheet, Dashboard, Calendar 1d/3d & Statistics (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await installV2Fixture(page, {
        preferredVersion: "v2",
        theme,
        language: "vi",
      });

      await page.goto("/v2/dashboard");
      await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();

      // Single-row compact Topbar on mobile (<= 76px tall)
      const topbarBox = (await page.locator(".v2-topbar").boundingBox())!;
      expect(topbarBox.height).toBeLessThanOrEqual(76);

      // Floating Liquid Glass Bottom Navigation with 5 accessible thumb-zone links
      const bottomNav = page.getByTestId("v2-mobile-bottom-nav");
      await expect(bottomNav).toBeVisible();
      await expect(bottomNav.locator("a")).toHaveCount(5);
      await expect(bottomNav.locator('a[aria-current="page"]')).toHaveAttribute(
        "href",
        "/v2/dashboard",
      );

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/dashboard-390-${theme}.png`,
      });

      // Open TaskEditor -> docks as Bottom Sheet anchored at bottom of viewport
      await page
        .getByRole("button", { name: "Tạo công việc", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const sheetBox = (await dialog.boundingBox())!;
      expect(sheetBox.width).toBeGreaterThanOrEqual(386);
      expect(sheetBox.y + sheetBox.height).toBeGreaterThanOrEqual(840);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/bottom-sheet-390-${theme}.png`,
      });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      // Navigate via Bottom Nav -> Calendar (1-day & 3-day timeline)
      await bottomNav.getByRole("link", { name: "Lịch", exact: true }).click();
      await expect(page).toHaveURL(/\/v2\/calendar$/);
      await page.getByRole("button", { name: "Tuần", exact: true }).click();
      await expect(page.getByTestId("v2-week-mobile-day-strip")).toBeVisible();
      await expect(page.locator(".v2-timeline-day")).toHaveCount(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/calendar-1d-390-${theme}.png`,
      });

      // Switch to 3-day timeline cleanly with zero horizontal page overflow
      await page.getByRole("button", { name: "3 ngày", exact: true }).click();
      await expect(page.locator(".v2-timeline-day")).toHaveCount(3);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/calendar-3d-390-${theme}.png`,
      });

      // Navigate via Bottom Nav -> Statistics (heatmap auto-scrolled to latest month)
      await bottomNav
        .getByRole("link", { name: "Thống kê", exact: true })
        .click();
      await expect(page).toHaveURL(/\/v2\/statistics$/);
      const heatmap = page.locator(".v2-statistics-heatmap-container");
      await expect(heatmap).toBeVisible();
      await expect
        .poll(() => heatmap.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/statistics-390-${theme}.png`,
      });
    });
  }

  for (const theme of ["light", "dark"] as const) {
    test(`Mobile 390x844 Agents active chat uses full width and fills height cleanly (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await agentWorkspaceFixture(page, {
        initialMessages: [
          {
            id: "msg-user-1",
            sender: "user",
            timestamp: "2026-11-29T09:43:00Z",
            text: "Thế bây giờ tôi muốn sửa description thì sao, hiện mình muốn cập nhật lại chi tiết buổi trao đổi.",
          },
          {
            id: "msg-bot-1",
            sender: "bot",
            timestamp: "2026-11-29T09:44:00Z",
            text:
              "Muốn sửa description, đường gọn nhất là bạn gửi nội dung mới, mình ghi thẳng vào việc — không cần qua form. Description hiện tại (tối đa 1000 ký tự) đang là:\n\n" +
              '> 09:00 tại B1 704 theo thư của cô Hương: "Sáng thứ 7 này em lên trao đổi về bài toán của em". Chuẩn bị trước từ tối thứ 6: mở lại đề bài/ dữ liệu/ code hiện có, ghi 3–5 câu hỏi muốn hỏi, mang laptop đã sạc.\n\n' +
              "Bạn cho biết muốn thay bằng nội dung nào (hoặc dặn thêm dòng / bớt đoạn) thì mình sửa ngay.",
          },
        ],
      });
      await page.addInitScript((value) => {
        localStorage.setItem("orbit.language", "vi");
        localStorage.setItem("orbit-theme", value);
      }, theme);

      await page.goto("/v2/agents?conversation=conv-e2e-1");
      await expect(page.getByTestId("v2-agents-page")).toBeVisible();
      const center = page.locator(".v2-agent-center");
      const botMessage = center.locator(".chat-message--bot").first();
      const bottomNav = page.getByTestId("v2-mobile-bottom-nav");
      await expect(botMessage).toBeVisible();
      await expect(bottomNav).toBeVisible();

      const centerBox = (await center.boundingBox())!;
      const botBox = (await botMessage.boundingBox())!;
      const navBox = (await bottomNav.boundingBox())!;

      // Full-width AI reply without a wasted 44px left avatar gutter
      expect(botBox.width).toBeGreaterThanOrEqual(centerBox.width * 0.88);

      // Chat card fills cleanly down to the floating bottom nav (no large empty gap or overlap)
      const gapAboveBottomNav = navBox.y - (centerBox.y + centerBox.height);
      expect(gapAboveBottomNav).toBeGreaterThanOrEqual(2);
      expect(gapAboveBottomNav).toBeLessThanOrEqual(24);

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);

      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/agents-active-390-${theme}.png`,
      });
    });
  }

  test("Mobile 390x844 Agents history drawer shows click-outside backdrop and closes on tap", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await agentWorkspaceFixture(page);
    await page.addInitScript(() => {
      localStorage.setItem("orbit.language", "vi");
    });

    await page.goto("/v2/agents?conversation=conv-e2e-1");
    await expect(page.getByTestId("v2-agents-page")).toBeVisible();
    await expect(page.getByTestId("v2-mobile-bottom-nav")).toBeVisible();

    const historyToggle = page.locator(".v2-agents header button").first();
    await historyToggle.click();
    const backdrop = page.getByTestId("v2-agents-history-backdrop");
    await expect(backdrop).toBeVisible();
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${SHOTS_DIR}/agents-history-390-light.png`,
    });

    await backdrop.click({ position: { x: 340, y: 200 } });
    await expect(backdrop).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test("Small mobile 320px keeps single-row topbar and Settings accessible", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await installV2Fixture(page, {
      preferredVersion: "v2",
      language: "vi",
    });

    await page.goto("/v2/dashboard");
    const topbarBox = (await page.locator(".v2-topbar").boundingBox())!;
    expect(topbarBox.height).toBeLessThanOrEqual(76);

    await expect(
      page.getByRole("button", { name: "Mở danh mục điều hướng" }),
    ).toHaveCount(0);
    await expect(
      page.locator(".v2-topbar").getByTestId("v2-assistant-trigger"),
    ).toBeVisible();
    await page
      .getByTestId("v2-mobile-bottom-nav")
      .locator('a[href="/v2/settings"]')
      .click();
    await expect(page.getByTestId("v2-settings-page")).toBeVisible();
    await page.getByTestId("settings-tab-appearance").click();
    await expect(
      page.getByRole("button", { name: "English", exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: `${SHOTS_DIR}/appearance-320-light.png` });

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test("Desktop 1440px hides mobile bottom nav and keeps topbar utilities visible", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installV2Fixture(page, { preferredVersion: "v2", language: "en" });

    await page.goto("/v2/dashboard");
    await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);
    await expect(
      page.locator(".v2-topbar").getByRole("button", { name: "Back to V1" }),
    ).toBeVisible();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`Mobile keyboard-open active chat hides bottom nav, avoids double scroll, and maximizes transcript (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await agentWorkspaceFixture(page, {
        initialMessages: [
          {
            id: "msg-user-1",
            sender: "user",
            timestamp: "2026-11-30T13:55:00Z",
            text: "Kiểm tra giúp mình các việc còn lại trong tối nay nhé.",
          },
          {
            id: "msg-bot-1",
            sender: "bot",
            timestamp: "2026-11-30T14:01:00Z",
            text:
              "Còn lại trong ngày chỉ một việc ưu tiên cao: **bảng khảo sát giải pháp**, hạn 22:00 — hiện 21:01, còn non một tiếng.\n\n" +
              "Thí chủ cần tại hạ dọn sẵn khung bảng so sánh để tối nay chỉ việc điền chăng?",
          },
        ],
      });
      await page.addInitScript((value) => {
        localStorage.setItem("orbit.language", "vi");
        localStorage.setItem("orbit-theme", value);
      }, theme);

      await page.goto("/v2/agents?conversation=conv-e2e-1");
      await expect(page.getByTestId("v2-agents-page")).toBeVisible();

      // Redundant topbar assistant trigger must not be visible on /v2/agents
      await expect(page.getByTestId("v2-assistant-trigger")).toHaveCount(0);

      // Quick + new chat button should be visible on mobile active chat
      await expect(page.getByTestId("v2-agents-quick-new-chat")).toBeVisible();

      // Simulate virtual keyboard opening (Android Chrome shrinks viewport height to ~430px)
      const composerTextarea = page.locator(".v2-agent-center textarea");
      await composerTextarea.focus();
      await page.setViewportSize({ width: 390, height: 430 });

      await expect(page.getByTestId("v2-layout")).toHaveAttribute(
        "data-keyboard-open",
        "true",
      );
      await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);

      // No outer document vertical or horizontal scrolling
      const scrollMetrics = await page.evaluate(() => ({
        docScrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollMetrics.docScrollHeight).toBeLessThanOrEqual(
        scrollMetrics.innerHeight + 1,
      );
      expect(scrollMetrics.docScrollWidth).toBeLessThanOrEqual(
        scrollMetrics.innerWidth,
      );

      // Topbar stays pinned and visible, messages have generous space, composer sits cleanly above keyboard
      const topbarBox = (await page.locator(".v2-topbar").boundingBox())!;
      const messagesBox = (await page
        .locator(".v2-agent-center .chat-messages")
        .boundingBox())!;
      const composerBox = (await page
        .locator(".v2-agent-center .agent-workspace-composer")
        .boundingBox())!;

      expect(topbarBox.y).toBeGreaterThanOrEqual(0);
      expect(messagesBox.height).toBeGreaterThanOrEqual(170);
      expect(composerBox.y + composerBox.height).toBeLessThanOrEqual(428);
      const bottomGap = 430 - (composerBox.y + composerBox.height);
      expect(bottomGap).toBeGreaterThanOrEqual(2);
      expect(bottomGap).toBeLessThanOrEqual(24);

      // Latest assistant reply stays anchored in view above the composer when keyboard opens
      await expect(
        page
          .locator(".v2-agent-center .chat-messages")
          .getByText(/Thí chủ cần tại hạ dọn sẵn khung bảng so sánh/),
      ).toBeInViewport();

      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${SHOTS_DIR}/agents-active-keyboard-390-${theme}.png`,
      });

      // Blur and restore full viewport -> bottom nav returns
      await composerTextarea.blur();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId("v2-layout")).toHaveAttribute(
        "data-keyboard-open",
        "false",
      );
      await expect(page.getByTestId("v2-mobile-bottom-nav")).toBeVisible();

      // Quick + new chat button switches cleanly to New Chat
      await page.getByTestId("v2-agents-quick-new-chat").click();
      await expect(page.locator(".v2-agent-center")).toHaveAttribute(
        "data-chat-stage",
        "starter",
      );
    });
  }

  test("Mobile keyboard-open New Chat keeps compact unclipped composer and hides redundant heading", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await agentWorkspaceFixture(page, { initialMessages: [] });
    await page.addInitScript(() => {
      localStorage.setItem("orbit.language", "en");
      localStorage.setItem("orbit-theme", "light");
    });

    await page.goto("/v2/agents");
    await expect(page.getByTestId("v2-agents-page")).toBeVisible();
    await expect(page.getByTestId("v2-assistant-trigger")).toHaveCount(0);
    await expect(page.locator(".v2-agent-starters")).toBeVisible();

    // Redundant "New chat" bar inside .v2-agent-center is hidden on mobile empty state
    await expect(
      page.locator(".v2-agent-center h2", { hasText: "New chat" }),
    ).toBeHidden();

    // Simulate soft keyboard opening at 390x430
    const textarea = page.locator(".v2-agent-center textarea");
    await textarea.focus();
    await page.setViewportSize({ width: 390, height: 430 });

    await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);

    const textareaBox = (await textarea.boundingBox())!;
    const composerBox = (await page
      .locator(".v2-agent-center .agent-workspace-composer")
      .boundingBox())!;

    // Compact start textarea (not the oversized 76px desktop height) and unclipped composer bottom
    expect(textareaBox.height).toBeLessThanOrEqual(56);
    expect(composerBox.y + composerBox.height).toBeLessThanOrEqual(428);

    // No outer page scroll
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight <= window.innerHeight + 1,
      ),
    ).toBe(true);

    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${SHOTS_DIR}/agents-new-keyboard-390-light.png`,
    });

    // Closing keyboard restores starters and bottom navigation
    await textarea.blur();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("v2-mobile-bottom-nav")).toBeVisible();
    await expect(page.locator(".v2-agent-starters")).toBeVisible();
  });

  test("Narrow 360x420 Android keyboard-open active chat and 768px tablet keep clean single-row controls", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await agentWorkspaceFixture(page, {
      initialMessages: [
        {
          id: "msg-user-1",
          sender: "user",
          timestamp: "2026-11-30T13:55:00Z",
          text: "Tóm tắt giúp mình việc ưu tiên hôm nay.",
        },
        {
          id: "msg-bot-1",
          sender: "bot",
          timestamp: "2026-11-30T14:01:00Z",
          text: "Còn lại một việc ưu tiên cao: **bảng khảo sát giải pháp**, hạn 22:00. Bạn có muốn mình chuẩn bị sẵn dàn ý không?",
        },
      ],
    });
    await page.addInitScript(() => {
      localStorage.setItem("orbit.language", "vi");
      localStorage.setItem("orbit-theme", "light");
    });

    await page.goto("/v2/agents?conversation=conv-e2e-1");
    await expect(page.getByTestId("v2-agents-page")).toBeVisible();

    const textarea = page.locator(".v2-agent-center textarea");
    await textarea.focus();
    await page.setViewportSize({ width: 360, height: 420 });

    await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);
    await expect(page.getByTestId("v2-assistant-trigger")).toHaveCount(0);

    // Sub-header controls stay on one clean row without wrapping at 360px
    const subHeaderBox = (await page
      .locator(".v2-agents > header")
      .boundingBox())!;
    expect(subHeaderBox.height).toBeLessThanOrEqual(56);

    // Zero outer document scroll on 360x420
    const metrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${SHOTS_DIR}/agents-active-keyboard-360-light.png`,
    });

    // Tablet 768x1024 restores bottom nav cleanly with zero overflow
    await textarea.blur();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByTestId("v2-mobile-bottom-nav")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${SHOTS_DIR}/agents-active-768-light.png`,
    });
  });
});
