import { expect, test } from "@playwright/test";

test.describe("Orbit V2 Ocean Liquid Glass landing", () => {
  test("lets a visitor explore real V2 Ocean screens (including A2UI & Skills), try the interactive sandbox, and navigate to register", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Plan your day.",
    );

    // Real V2 Ocean Light screenshots load without broken images
    const heroImg = page.getByTestId("hero-stage-image");
    await expect(heroImg).toBeVisible();
    expect(
      await heroImg.evaluate(
        (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
      ),
    ).toBe(true);

    // Switch through real V2 Ocean showcase tabs (A2UI Proposals, A2UI Forms, Personal Skills, Calendar, Statistics)
    const showcaseImg = page.getByTestId("ocean-showcase-image");
    await page.getByRole("tab", { name: /A2UI Proposals/i }).click();
    await expect(showcaseImg).toHaveAttribute(
      "src",
      /a2ui-proposal-light\.webp$/,
    );

    await page.getByRole("tab", { name: /A2UI Tables & Forms/i }).click();
    await expect(showcaseImg).toHaveAttribute(
      "src",
      /a2ui-interactive-light\.webp$/,
    );

    await page.getByRole("tab", { name: /Personal Skills/i }).click();
    await expect(showcaseImg).toHaveAttribute("src", /skills-light\.webp$/);

    await page.getByRole("tab", { name: /Week Calendar/i }).click();
    await expect(showcaseImg).toHaveAttribute("src", /calendar-light\.webp$/);

    await page.getByRole("tab", { name: /365-Day Analytics/i }).click();
    await expect(showcaseImg).toHaveAttribute("src", /statistics-light\.webp$/);

    // Interactive Ocean Sandbox: complete task, add custom task, confirm A2UI proposal
    await page
      .getByRole("button", {
        name: "Complete: Review A2UI task proposal slide deck",
      })
      .click();
    await expect(page.getByTestId("sandbox-progress-value")).toHaveText("67%");

    const taskInput = page.getByRole("textbox", { name: "New sandbox task" });
    await taskInput.fill("Launch Orbit V2 Ocean Glass");
    await taskInput.press("Enter");
    await expect(page.getByText("Launch Orbit V2 Ocean Glass")).toBeVisible();

    await page.getByRole("button", { name: /Confirm & add \(2\)/i }).click();
    await expect(
      page
        .getByTestId("sandbox-task-list")
        .getByText("Publish Weekly Sprint Planner personal skill"),
    ).toBeVisible();

    // Primary CTA leads to /register
    await page.getByRole("link", { name: "Get started free" }).first().click();
    await expect(page).toHaveURL(/\/register$/);
    expect(errors).toEqual([]);
  });

  test("applies Light and Dark themes, swaps screenshots cleanly, and keeps motion dynamic by default", async ({
    page,
  }) => {
    await page.goto("/");

    const landing = page.getByTestId("landing-v2-page");
    await expect(landing).toHaveCSS("background-color", "rgb(230, 240, 248)");
    await expect(page.locator("header .orbit-mark")).toBeVisible();
    await expect(page.getByTestId("hero-stage-image")).toHaveAttribute(
      "src",
      /dashboard-light\.webp$/,
    );
    await expect(landing).not.toHaveAttribute("data-motion", "paused");
    await expect(
      page.getByRole("button", { name: "Pause animations" }),
    ).toHaveCount(0);

    // Switching to dark mode turns canvas Dark Ocean and swaps screenshots to -dark.webp
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(landing).toHaveCSS("background-color", "rgb(11, 25, 41)");
    await expect(page.getByTestId("hero-stage-image")).toHaveAttribute(
      "src",
      /dashboard-dark\.webp$/,
    );
    await expect(page.getByTestId("ocean-showcase-image")).toHaveAttribute(
      "src",
      /-dark\.webp$/,
    );
  });

  test("supports mobile navigation and Escape focus return", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const menuToggle = page.getByRole("button", { name: "Open navigation" });
    await menuToggle.click();
    await page.getByRole("link", { name: "Workspace", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(menuToggle).toBeFocused();
    await expect(menuToggle).toHaveAttribute("aria-expanded", "false");

    await menuToggle.click();
    await page.getByRole("link", { name: "A2UI & Skills" }).click();
    await expect(page).toHaveURL(/#a2ui-skills$/);
    await expect(menuToggle).toHaveAttribute("aria-expanded", "false");
  });

  test("opens sign in directly on mobile and switches account forms", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: "Try Orbit", exact: true }),
    ).toHaveAttribute("href", "#try-it");
    await page
      .locator("header")
      .getByRole("link", { name: /sign in/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator("form button[type=submit]")).toBeInViewport();
    await page.getByRole("button", { name: "Sign Up", exact: true }).click();
    await expect(page).toHaveURL(/\/register$/);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  for (const width of [320, 390, 768, 1024, 1440]) {
    test(`renders with zero horizontal overflow at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
  }

  test("keeps all sections visible with reduced motion and dark preference", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await page.goto("/");
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "dark"),
    );
    await expect(
      page.getByRole("heading", { name: /AI with real UI/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Bring your work into/i }),
    ).toBeVisible();
    await expect(page.getByTestId("landing-v2-page")).toHaveCSS(
      "background-color",
      "rgb(11, 25, 41)",
    );
  });

  test("lets visitors switch from V2 Ocean landing to classic V1 landing and return to V2", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto("/");

    await expect(page.getByTestId("landing-v2-page")).toBeVisible();
    await page.getByRole("button", { name: "Back to V1" }).first().click();

    await expect(page).toHaveURL(/\/v1$/);
    await expect(page.getByTestId("landing-v1-page")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Everything to do",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    await page.getByRole("button", { name: "Try V2" }).first().click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("landing-v2-page")).toBeVisible();
  });

  test("supports switching to V1 from mobile footer", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await page
      .locator("footer")
      .getByRole("button", { name: "Back to V1" })
      .click();

    await expect(page).toHaveURL(/\/v1$/);
    await expect(page.getByTestId("landing-v1-page")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

  test("hides the floating top bar on scroll down and reveals it when scrolling up", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    const header = page.locator("header");
    const navbar = page.locator(".landing-v2-navbar");

    await expect(header).toHaveAttribute("data-hidden", "false");
    await expect(header).toHaveAttribute("data-scrolled", "false");
    const initialBox = await navbar.boundingBox();
    expect(initialBox).not.toBeNull();

    // Scroll down -> top bar slides out cleanly
    await page.evaluate(() => window.scrollTo(0, 650));
    await expect(header).toHaveAttribute("data-hidden", "true");
    await expect(header).toHaveCSS("opacity", "0");

    // Scroll up mid-page -> top bar slides back in (compact frosted capsule)
    await page.evaluate(() => window.scrollTo(0, 420));
    await expect(header).toHaveAttribute("data-hidden", "false");
    await expect(header).toHaveAttribute("data-scrolled", "true");
    await expect(header).toHaveCSS("opacity", "1");

    const revealedBox = await navbar.boundingBox();
    expect(revealedBox).not.toBeNull();
    expect(revealedBox!.width).toBeLessThan(initialBox!.width);

    // Scroll back to top -> restores full header
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(header).toHaveAttribute("data-scrolled", "false");
  });

  test("auto-advances showcase slides and supports next/previous slide buttons", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");

    const showcaseImg = page.getByTestId("ocean-showcase-image");
    await expect(showcaseImg).toHaveAttribute("src", /dashboard-light\.webp$/);

    await page.getByRole("button", { name: "Next slide" }).click();
    await expect(showcaseImg).toHaveAttribute(
      "src",
      /a2ui-proposal-light\.webp$/,
    );

    await page.getByRole("button", { name: "Previous slide" }).click();
    await expect(showcaseImg).toHaveAttribute("src", /dashboard-light\.webp$/);

    // Ensure mouse is away from showcase hover pause and verify automatic slide transition
    await page.mouse.move(10, 10);
    await expect(showcaseImg).toHaveAttribute(
      "src",
      /a2ui-proposal-light\.webp$/,
      { timeout: 7000 },
    );
  });
});
