import { test, expect, type Page } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

async function referencesFixture(
  page: Page,
  language: "en" | "vi" = "en",
  theme: "light" | "dark" = "light",
) {
  await installV2Fixture(page, { preferredVersion: "v2", language, theme });
  const originalProject = {
    _id: "507f1f77bcf86cd799439090",
    name: "Orbit V2 Core",
    description: "",
    color: "#126b78",
    status: "active",
    summary: { totalTasks: 0, completedTasks: 0, completionRate: 0 },
  };
  const projects = [originalProject];
  const categories = [
    { _id: "507f1f77bcf86cd799439091", name: "Engineering", description: "" },
  ];
  const taskBodies: Record<string, unknown>[] = [];
  let failCategory = false;
  let holdProject = false;
  let releaseProject: (() => void) | undefined;
  await page.route("**/api/projects", async (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: projects });
    if (holdProject)
      await new Promise<void>((resolve) => {
        releaseProject = resolve;
      });
    const created = {
      ...originalProject,
      _id: "507f1f77bcf86cd799439092",
      ...route.request().postDataJSON(),
    };
    projects.push(created);
    return route.fulfill({ status: 201, json: created });
  });
  await page.route("**/api/categories", async (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: categories });
    if (failCategory) {
      failCategory = false;
      return route.fulfill({
        status: 503,
        json: { message: "Temporary category error" },
      });
    }
    const created = {
      _id: "507f1f77bcf86cd799439093",
      ...route.request().postDataJSON(),
    };
    categories.push(created);
    return route.fulfill({ status: 201, json: created });
  });
  await page.route(/\/api\/tasks(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      taskBodies.push(body);
      return route.fulfill({
        status: 201,
        json: {
          _id: "507f1f77bcf86cd799439094",
          status: "in-progress",
          ...body,
        },
      });
    }
    return route.fulfill({
      json: {
        data: [],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
      },
    });
  });
  return {
    taskBodies,
    originalProject,
    failNextCategory: () => {
      failCategory = true;
    },
    holdProject: () => {
      holdProject = true;
    },
    releaseProject: () => releaseProject?.(),
    isProjectWaiting: () => Boolean(releaseProject),
  };
}

async function addMore(page: Page, field: string) {
  await page
    .getByRole("combobox", { name: field, exact: true })
    .locator("..")
    .getByTestId("custom-select-trigger")
    .click();
  const options = page.getByRole("listbox").getByRole("option");
  await expect(options.last()).toHaveText(/Add more|Thêm mới/);
  await options.last().click();
}

for (const { width, language, theme } of [
  { width: 1440, language: "en", theme: "light" },
  { width: 768, language: "en", theme: "dark" },
  { width: 390, language: "vi", theme: "dark" },
] as const) {
  test(`inline category/project keep the task draft at ${width}px (${language}, ${theme})`, async ({
    page,
  }) => {
    const fixture = await referencesFixture(page, language, theme);
    await page.setViewportSize({ width, height: 1000 });
    const vi = language === "vi";
    const copy = {
      newTask: vi ? "Tạo công việc" : "New task",
      createTask: vi ? "Tạo công việc" : "Create task",
      title: vi ? "Tiêu đề" : "Title",
      start: vi ? "Ngày bắt đầu" : "Start date",
      createCategory: vi ? "Tạo danh mục" : "Create category",
      createProject: vi ? "Tạo dự án" : "Create project",
      name: vi ? "Tên" : "Name",
      category: vi ? "Danh mục" : "Category",
      project: vi ? "Dự án" : "Project",
    };
    await page.goto("/v2/dashboard");
    await page
      .getByRole("button", { name: copy.newTask, exact: true })
      .first()
      .click();
    await page.getByLabel(copy.title, { exact: true }).fill("Preserved task");
    await page.getByLabel(copy.start, { exact: true }).fill("07/11/2026 09:30");
    for (const kind of ["category", "project"] as const) {
      const action =
        kind === "category" ? copy.createCategory : copy.createProject;
      await addMore(page, kind === "category" ? copy.category : copy.project);
      const child = page.getByRole("dialog", { name: action, exact: true });
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await expect(page.locator(".v2-dialog-panel")).toHaveCount(2);
      await child
        .locator(`input[name="${kind}_name"]`)
        .fill(kind === "category" ? "Focus" : "Launch");
      await child.locator("button[type=submit]").click();
      await expect(
        page.getByRole("combobox", {
          name: kind === "category" ? copy.category : copy.project,
          exact: true,
        }),
      ).toHaveValue(
        kind === "category"
          ? "507f1f77bcf86cd799439093"
          : "507f1f77bcf86cd799439092",
      );
      await expect(
        page.getByRole("combobox", {
          name: kind === "category" ? copy.category : copy.project,
          exact: true,
        }),
      ).toBeFocused();
      expect(fixture.taskBodies).toHaveLength(0);
    }
    await expect(page.getByLabel(copy.title, { exact: true })).toHaveValue(
      "Preserved task",
    );
    await expect(page.getByLabel(copy.start, { exact: true })).toHaveValue(
      "07/11/2026 09:30",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: copy.createTask, exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: copy.createTask, exact: true }),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `/tmp/orbit-inline-task-${width}-${language}.png`,
    });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: copy.createTask, exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(fixture.taskBodies).toEqual([
      expect.objectContaining({
        title: "Preserved task",
        categoryId: "507f1f77bcf86cd799439093",
        projectId: "507f1f77bcf86cd799439092",
        startDate: expect.stringMatching(/^2026-11-07T09:30:00/),
      }),
    ]);
  });
}

test("child failure/retry, pending lock, Escape and discard preserve the parent task", async ({
  page,
}) => {
  const fixture = await referencesFixture(page);
  await page.goto("/v2/dashboard");
  await page
    .getByRole("button", { name: "New task", exact: true })
    .first()
    .click();
  await page.getByLabel("Title", { exact: true }).fill("Parent draft");
  await addMore(page, "Category");
  const category = page.getByRole("dialog", {
    name: "Create category",
    exact: true,
  });
  await category.locator('input[name="category_name"]').fill("Discard child");
  await page.keyboard.press("Escape");
  await category
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "Parent draft",
  );
  await expect(page.getByLabel("Category", { exact: true })).toBeFocused();
  fixture.failNextCategory();
  await addMore(page, "Category");
  await category.locator('input[name="category_name"]').fill("Focus");
  await category.locator("button[type=submit]").click();
  await expect(category.getByRole("alert")).toHaveText(
    "Temporary category error",
  );
  await expect(category.locator('input[name="category_name"]')).toHaveValue(
    "Focus",
  );
  await category.locator("button[type=submit]").click();
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
    "507f1f77bcf86cd799439093",
  );
  fixture.holdProject();
  await addMore(page, "Project");
  const project = page.getByRole("dialog", {
    name: "Create project",
    exact: true,
  });
  await project.locator('input[name="project_name"]').fill("Launch");
  await project.locator("button[type=submit]").click();
  await expect.poll(fixture.isProjectWaiting).toBe(true);
  await page.keyboard.press("Escape");
  await project.getByRole("button", { name: "Close", exact: true }).click();
  await expect(project).toBeVisible();
  await expect(
    project.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeDisabled();
  await expect(project.locator('input[name="project_name"]')).toBeDisabled();
  fixture.releaseProject();
  await expect(page.getByLabel("Project", { exact: true })).toHaveValue(
    "507f1f77bcf86cd799439092",
  );
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "Parent draft",
  );
  expect(fixture.taskBodies).toHaveLength(0);
});

test("new tasks inherit the active Dashboard project and Calendar also exposes inline creation", async ({
  page,
}) => {
  const fixture = await referencesFixture(page);
  await page.goto("/v2/dashboard");
  await page.getByRole("button", { name: /Orbit V2 Core.*0\/0/ }).click();
  await page
    .getByRole("button", { name: "New task", exact: true })
    .first()
    .click();
  await expect(page.getByLabel("Project", { exact: true })).toHaveValue(
    fixture.originalProject._id,
  );
  await page.getByLabel("Title", { exact: true }).fill("In active project");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(fixture.taskBodies[0].projectId).toBe(fixture.originalProject._id);
  await page.goto("/v2/calendar");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await addMore(page, "Category");
  const child = page.getByRole("dialog", {
    name: "Create category",
    exact: true,
  });
  await child.locator('input[name="category_name"]').fill("Calendar category");
  await child.locator("button[type=submit]").click();
  await expect(page.getByLabel("Category", { exact: true })).toHaveValue(
    "507f1f77bcf86cd799439093",
  );
});

for (const kind of ["category", "project"] as const) {
  for (const { width, theme } of [
    { width: 1440, theme: "light" },
    { width: 390, theme: "dark" },
  ] as const) {
    test(`${kind} form footer aligns with V2 fields at ${width}px (${theme})`, async ({
      page,
    }) => {
      await referencesFixture(page, "en", theme);
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/v2/dashboard");
      await page
        .getByRole("button", { name: "New task", exact: true })
        .first()
        .click();
      await addMore(page, kind === "category" ? "Category" : "Project");
      const dialog = page.getByRole("dialog", {
        name: kind === "category" ? "Create category" : "Create project",
        exact: true,
      });
      const submit = dialog.locator('button[type="submit"]');
      await submit.scrollIntoViewIfNeeded();
      const footer = submit.locator("..");
      const field = await dialog
        .locator(`input[name="${kind}_name"]`)
        .boundingBox();
      const actions = await footer.boundingBox();
      expect(field).not.toBeNull();
      expect(actions).not.toBeNull();
      expect(Math.abs(actions!.x - field!.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(actions!.width - field!.width)).toBeLessThanOrEqual(2);
      await expect(footer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(submit).toBeInViewport();
      await page.screenshot({
        path: `/tmp/orbit-v2-${kind}-${width}-footer.png`,
        animations: "disabled",
      });
    });
  }
}
