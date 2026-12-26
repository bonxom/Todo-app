import { expect, test } from "@playwright/test";

test.describe("Public legal pages (/privacy and /terms)", () => {
  test("links from landing footer to Privacy Policy and Terms of Service and renders both publicly", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto("/");
    const footer = page.getByRole("contentinfo");

    const privacyFooterLink = footer.getByRole("link", {
      name: /privacy policy/i,
    });
    const termsFooterLink = footer.getByRole("link", {
      name: /terms of service/i,
    });
    await expect(privacyFooterLink).toHaveAttribute("href", "/privacy");
    await expect(termsFooterLink).toHaveAttribute("href", "/terms");

    await privacyFooterLink.click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByTestId("legal-privacy-page")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /privacy policy/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/Google API Services User Data Policy/i).first(),
    ).toBeVisible();

    // Navigate directly to Terms of Service from the header nav
    await page
      .getByRole("navigation", { name: /orbit legal/i })
      .getByRole("link", { name: /terms of service/i })
      .click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByTestId("legal-terms-page")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /terms of service/i }),
    ).toBeVisible();

    // Switch language to Vietnamese and confirm heading updates
    await page.getByRole("combobox", { name: /language/i }).selectOption("vi");
    await expect(
      page.getByRole("heading", { level: 1, name: /điều khoản dịch vụ/i }),
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("stays accessible at /privacy and /terms without redirecting authenticated users", async ({
    page,
  }) => {
    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          _id: "user-legal-1",
          name: "Orbit Tester",
          email: "tester@orbit-todo.click",
          role: "USER",
        }),
      });
    });

    await page.addInitScript(() => {
      localStorage.setItem("token", "test-access-token");
      localStorage.setItem(
        "user",
        JSON.stringify({
          _id: "user-legal-1",
          name: "Orbit Tester",
          email: "tester@orbit-todo.click",
          role: "USER",
        }),
      );
    });

    await page.goto("/privacy");
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByTestId("legal-privacy-page")).toBeVisible();

    await page.goto("/terms");
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByTestId("legal-terms-page")).toBeVisible();
  });
});
