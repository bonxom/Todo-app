import { test, expect } from "@playwright/test";
import { dashboardFixture } from "./dashboard.fixture";
import { installV2Fixture } from "./frontend-v2.fixture";

test("private attachment upload, image preview, history reload and download", async ({
  page,
}) => {
  await dashboardFixture(page);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  const id = "74d41021-c164-4250-b262-3d93dba7ebcf";
  const file = {
    id: "ef868a22-751b-47ee-9179-2f725b3c1588",
    name: "photo.png",
    mimeType: "image/png",
    size: png.length,
  };
  let sent = false;
  let uploadCount = 0;
  let downloadCount = 0;
  await page.route("**/api/ai/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    expect(route.request().headers().authorization).toBe(
      "Bearer dashboard-test-token",
    );
    if (path.endsWith(`/attachments/${file.id}`)) {
      downloadCount++;
      return route.fulfill({
        contentType: "image/png",
        body: png,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (path.endsWith("/attachments") && method === "POST") {
      uploadCount++;
      expect(route.request().headers()["content-type"]).toContain(
        "multipart/form-data; boundary=",
      );
      return route.fulfill({ status: 201, json: { data: file } });
    }
    if (path.endsWith("/chat-mcp")) {
      expect(route.request().postDataJSON().attachmentIds).toEqual([file.id]);
      sent = true;
      return route.fulfill({
        json: {
          success: true,
          data: "Saved.",
          status: "completed",
          conversationId: id,
        },
      });
    }
    if (path.endsWith("/conversations") && method === "POST")
      return route.fulfill({ status: 201, json: { conversationId: id } });
    if (path.endsWith("/conversations"))
      return route.fulfill({
        json: {
          data: sent
            ? [
                {
                  id,
                  title: "Keep this photo",
                  updatedAt: new Date().toISOString(),
                },
              ]
            : [],
        },
      });
    return route.fulfill({
      json: {
        data: sent
          ? {
              conversationId: id,
              title: "Keep this photo",
              mode: "auto",
              before: null,
              pending: [],
              messages: [
                {
                  id: "m1",
                  sender: "user",
                  text: "Keep this photo",
                  timestamp: new Date().toISOString(),
                  attachments: [file],
                },
                {
                  id: "m2",
                  sender: "bot",
                  text: "Saved.",
                  timestamp: new Date().toISOString(),
                },
              ],
            }
          : null,
      },
    });
  });
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Open assistant" }).click();
  await page
    .getByLabel("Choose images")
    .setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png });
  await expect(
    page.getByText(
      "Add a message to send. The assistant can analyze images and read or search TXT, Markdown, CSV and PDFs with text.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeDisabled();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Keep this photo");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("img", { name: "photo.png" })).toBeVisible();
  await expect(page.getByRole("img", { name: "photo.png" })).toHaveJSProperty(
    "naturalWidth",
    1,
  );
  expect(uploadCount).toBe(1);
  await page.reload();
  await page.getByRole("button", { name: "Open assistant" }).click();
  await expect(page.getByRole("img", { name: "photo.png" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download photo.png" }).click();
  expect((await download).suggestedFilename()).toBe("photo.png");
  expect(downloadCount).toBeGreaterThanOrEqual(2);
  await page.screenshot({
    path: "/tmp/todoapp-chat-attachments.png",
    fullPage: true,
  });
});

test("V2 detached PDF card, multi-image gallery, lightbox preview and responsive themes", async ({
  page,
}) => {
  await installV2Fixture(page, {
    preferredVersion: "v2",
    theme: "light",
    language: "vi",
  });

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNgGAWjAAQAAAYAATx3R1IAAAAASUVORK5CYII=",
    "base64",
  );
  const pdf = Buffer.from("%PDF-1.4\n%Orbit test\n", "utf8");
  const convId = "9f1f55d8-4a84-49cf-a69f-91f2a1019111";
  const pdfFile = {
    id: "att-pdf-1",
    name: "Formal_Verification_GioiThieu.pdf",
    mimeType: "application/pdf",
    size: 369 * 1024,
  };
  const imgOne = {
    id: "att-img-1",
    name: "architecture_diagram_v3.png",
    mimeType: "image/png",
    size: 512 * 1024,
  };
  const imgTwo = {
    id: "att-img-2",
    name: "analytics_error_spike.png",
    mimeType: "image/png",
    size: 310 * 1024,
  };

  await page.route("**/api/ai/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith(`/attachments/${pdfFile.id}`)) {
      return route.fulfill({
        contentType: "application/pdf",
        body: pdf,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (
      path.endsWith(`/attachments/${imgOne.id}`) ||
      path.endsWith(`/attachments/${imgTwo.id}`)
    ) {
      return route.fulfill({
        contentType: "image/png",
        body: png,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (path.endsWith("/conversations")) {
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
    if (path.endsWith(`/conversations/${convId}`)) {
      return route.fulfill({
        json: {
          data: {
            conversationId: convId,
            title: "Tóm tắt tài liệu",
            mode: "auto",
            before: null,
            pending: [],
            messages: [
              {
                id: "u1",
                sender: "user",
                text: "Tóm tắt đi",
                timestamp: "2026-12-27T12:05:00.000Z",
                attachments: [pdfFile],
              },
              {
                id: "b1",
                sender: "bot",
                text: "Dưới đây là bản tóm tắt ngắn gọn của tài liệu.",
                timestamp: "2026-12-27T12:05:10.000Z",
              },
              {
                id: "u2",
                sender: "user",
                text: "Đối chiếu 2 sơ đồ này với phần 3 trong PDF",
                timestamp: "2026-12-27T12:08:00.000Z",
                attachments: [imgOne, imgTwo, pdfFile],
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

  // 1. Detached PDF card sits above the compact "Tóm tắt đi" user bubble
  const firstPdfBtn = page
    .getByRole("button", {
      name: "Tải xuống Formal_Verification_GioiThieu.pdf",
    })
    .first();
  await expect(firstPdfBtn).toBeVisible();
  await expect(firstPdfBtn).toContainText("PDF · 369 KB");

  const firstUserBubble = page
    .locator(".chat-message--user", { hasText: "Tóm tắt đi" })
    .first();
  await expect(firstUserBubble).toBeVisible();

  const pdfBox = await firstPdfBtn.boundingBox();
  const bubbleBox = await firstUserBubble.boundingBox();
  expect(pdfBox).not.toBeNull();
  expect(bubbleBox).not.toBeNull();
  // Touch target >= 44px and card sits vertically above the text bubble
  expect(pdfBox!.height).toBeGreaterThanOrEqual(44);
  expect(pdfBox!.y + pdfBox!.height).toBeLessThanOrEqual(bubbleBox!.y + 2);
  // Short prompt bubble stays narrower than the detached PDF card
  expect(bubbleBox!.width).toBeLessThan(pdfBox!.width);

  // 2. Multi-image gallery + Lightbox preview & Escape close
  await expect(
    page.getByRole("img", { name: "architecture_diagram_v3.png" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "analytics_error_spike.png" }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Xem lớn architecture_diagram_v3.png" })
    .click();
  const lightbox = page.getByRole("dialog", { name: "Xem trước hình ảnh" });
  await expect(lightbox).toBeVisible();
  await expect(lightbox).toContainText("architecture_diagram_v3.png");
  await expect(lightbox).toContainText("PNG · 512 KB");
  // Verify primary Download button inside lightbox uses bright accent ink (not inherited dark ink)
  await expect(lightbox.getByRole("button", { name: "Tải xuống" })).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );
  await page.screenshot({
    path: "/tmp/todoapp-chat-attachments-lightbox-light.png",
  });

  await page.keyboard.press("Escape");
  await expect(lightbox).toHaveCount(0);

  // Verify overlay Download button on image tile uses white icon ink on dark pill
  await expect(
    page.getByRole("button", { name: "Tải xuống architecture_diagram_v3.png" }),
  ).toHaveCSS("color", "rgb(255, 255, 255)");

  // Download PDF triggers real file download
  const downloadPromise = page.waitForEvent("download");
  await firstPdfBtn.click();
  expect((await downloadPromise).suggestedFilename()).toBe(
    "Formal_Verification_GioiThieu.pdf",
  );

  // Capture desktop Light screenshot
  await page.screenshot({
    path: "/tmp/todoapp-chat-attachments-v2-desktop-light.png",
    fullPage: true,
  });

  // Check Dark mode + no horizontal overflow (wait for CSS color transition to settle)
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await page.waitForTimeout(250);
  await page.screenshot({
    path: "/tmp/todoapp-chat-attachments-v2-desktop-dark.png",
    fullPage: true,
  });

  // Check Mobile 375px viewport with zero horizontal overflow
  await page.setViewportSize({ width: 375, height: 812 });
  const hasOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
  await page.screenshot({
    path: "/tmp/todoapp-chat-attachments-v2-mobile-dark.png",
    fullPage: true,
  });
});
