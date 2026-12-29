import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import {
  ADMIN_HARNESS_SERVER_URL,
  adminConsoleEnabled,
  hasAdminHarness,
  loginAdmin,
  readAdminHarness,
  requireAdminHarness,
  revokeStaffCapabilityForTest,
  STAFF_CAPABILITIES,
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const CONSOLE_ENABLED = adminConsoleEnabled();
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();
const TOKEN = "synthetic-system-skills-token";
const V1 = "1111111111111111";
const V2 = "2222222222222222";
const HTML_PAYLOAD =
  '<script data-evil="1">alert("x")</script>\n![x](https://evil.invalid/p.png)';

type Activation = "on_demand" | "always";
type SkillVersion = {
  version: string;
  publicationId: string;
  description: string;
  activation: Activation;
  sequence: number;
  createdAt: string;
  instructions: string;
};
type SkillDetail = {
  id: string;
  description: string;
  activation: Activation;
  enabled: boolean;
  archived: boolean;
  revision: number;
  hasDraft: boolean;
  publishedVersion: string | null;
  publicationId: string | null;
  updatedAt: string;
  draft: {
    description: string;
    instructions: string;
    activation: Activation;
    revision: number;
  } | null;
  published: SkillVersion | null;
};

const version = (v: Partial<SkillVersion> = {}): SkillVersion => ({
  version: V1,
  publicationId: "pub-1",
  description: "Conversation guidance",
  activation: "always",
  sequence: 1,
  createdAt: "2026-12-29T08:00:00.000Z",
  instructions: "Published conversation instructions.",
  ...v,
});
const makeDetail = (v: Partial<SkillDetail> = {}): SkillDetail => ({
  id: "conversation",
  description: "Conversation guidance",
  activation: "always",
  enabled: true,
  archived: false,
  revision: 2,
  hasDraft: true,
  publishedVersion: V1,
  publicationId: "pub-1",
  updatedAt: "2026-12-29T08:00:00.000Z",
  draft: {
    description: "Draft conversation guidance",
    instructions: "Draft conversation instructions.",
    activation: "always",
    revision: 3,
  },
  published: version(),
  ...v,
});
const summaryOf = (s: SkillDetail) => ({
  id: s.id,
  description: s.description,
  activation: s.activation,
  enabled: s.enabled,
  archived: s.archived,
  revision: s.revision,
  hasDraft: s.hasDraft,
  publishedVersion: s.publishedVersion,
  publicationId: s.publicationId,
  updatedAt: s.updatedAt,
});

const teamChecklistDetail = (v: Partial<SkillDetail> = {}): SkillDetail =>
  makeDetail({
    id: "team-checklist",
    description: "Optional checklist guidance",
    activation: "on_demand",
    draft: {
      description: "Draft checklist guidance",
      instructions: "Draft checklist instructions.",
      activation: "on_demand",
      revision: 3,
    },
    published: version({
      description: "Optional checklist guidance",
      activation: "on_demand",
      instructions: "Published checklist instructions.",
    }),
    ...v,
  });

interface Fixture {
  state: {
    role: "ADMIN" | "USER";
    revoked: boolean;
    catalogDisabled: boolean;
    writesDisabled: boolean;
    conflictNextSave: boolean;
  };
  skills: Map<string, SkillDetail>;
  saves: Array<{ id: string | null; body: Record<string, unknown> }>;
  actions: Array<{ id: string; body: Record<string, unknown> }>;
  listBodies: unknown[];
  detailRequests: string[];
  paths: string[];
  versionRequests: string[];
  versionContents: string[];
}

const respond = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
    body: JSON.stringify(body),
  });

async function installFixture(
  page: Page,
  options: {
    role?: "ADMIN" | "USER";
    conflicts?: boolean;
    skills?: SkillDetail[];
  } = {},
): Promise<Fixture> {
  const role = options.role ?? "ADMIN";
  const initialSkills = options.skills ?? [makeDetail()];
  const fixture: Fixture = {
    state: {
      role,
      revoked: false,
      catalogDisabled: false,
      writesDisabled: false,
      conflictNextSave: options.conflicts ?? false,
    },
    skills: new Map(initialSkills.map((skill) => [skill.id, skill])),
    saves: [],
    actions: [],
    listBodies: [],
    detailRequests: [],
    paths: [],
    versionRequests: [],
    versionContents: [],
  };
  const versions = new Map<string, SkillVersion[]>(
    initialSkills.map((skill) => [
      skill.id,
      skill.published ? [skill.published] : [],
    ]),
  );
  let seq = 0;
  const user = {
    _id: role === "ADMIN" ? "admin-1" : "user-1",
    id: role === "ADMIN" ? "admin-1" : "user-1",
    name: role === "ADMIN" ? "Avery Admin" : "Uma User",
    email: role === "ADMIN" ? "avery@example.test" : "uma@example.test",
    role,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    avatarUrl: "",
  };
  await page.addInitScript(
    ({ token, currentUser }) => {
      if (
        window.location.pathname === "/login" ||
        sessionStorage.getItem("__skillsE2e")
      )
        return;
      localStorage.clear();
      sessionStorage.setItem("__skillsE2e", "1");
      localStorage.setItem("token", token);
      localStorage.setItem("refreshToken", "synthetic-refresh");
      localStorage.setItem("user", JSON.stringify(currentUser));
      localStorage.setItem("orbit-theme", "light");
      localStorage.setItem("orbit.language", "en");
      localStorage.setItem("orbit.ui-version", "v2");
    },
    { token: TOKEN, currentUser: user },
  );

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const pathname =
        new URL(request.url()).pathname.replace(/\/+$/, "") || "/";
      const method = request.method();
      if (pathname === "/api/auth/me" && method === "GET") {
        if (fixture.state.revoked)
          return respond(route, 401, {
            code: "AUTH_SESSION_REVOKED",
            message: "Session invalid",
          });
        return respond(route, 200, user);
      }
      if (pathname === "/api/auth/refresh" && method === "POST")
        return respond(route, 200, {
          token: TOKEN,
          accessToken: TOKEN,
          refreshToken: "synthetic-refresh",
          user,
        });
      if (pathname === "/api/auth/logout" && method === "POST")
        return respond(route, 200, { message: "Logged out" });
      if (pathname === "/api/announcements" && method === "GET")
        return respond(route, 200, {
          items: [],
          asOf: "2026-12-29T00:00:00.000Z",
        });
      if (pathname.startsWith("/api/admin/system-skills")) {
        fixture.paths.push(`${method} ${pathname}`);
      }
      if (pathname.startsWith("/api/admin/")) {
        if (fixture.state.revoked)
          return respond(route, 401, {
            code: "AUTH_SESSION_REVOKED",
            message: "Session invalid",
          });
        if (fixture.state.role !== "ADMIN")
          return respond(route, 403, {
            code: "ADMIN_FORBIDDEN",
            message: "Forbidden",
          });
        if (pathname === "/api/admin/capabilities" && method === "GET")
          return respond(route, 200, {
            capabilities: [...STAFF_CAPABILITIES],
            recovery: false,
          });
        if (!pathname.startsWith("/api/admin/system-skills"))
          return respond(route, 404, {
            code: "COMMON_0002",
            message: "Not found",
          });
        if (fixture.state.catalogDisabled)
          return respond(route, 404, {
            code: "SYSTEM_SKILLS_DISABLED",
            message: "Not found",
          });
        if (pathname === "/api/admin/system-skills" && method === "GET") {
          const body = {
            items: [...fixture.skills.values()].map(summaryOf),
            generation: seq + 4,
            writesEnabled: !fixture.state.writesDisabled,
          };
          fixture.listBodies.push(body);
          return respond(route, 200, body);
        }
        if (method !== "GET" && fixture.state.writesDisabled)
          return respond(route, 503, {
            code: "ADMIN_WRITES_DISABLED",
            message: "Admin changes are disabled.",
          });
        if (pathname === "/api/admin/system-skills" && method === "POST") {
          const body = request.postDataJSON() as Record<string, unknown>;
          if (
            Object.keys(body).sort().join(",") !==
            "activation,description,id,instructions"
          )
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          const id = String(body.id);
          if (fixture.skills.has(id))
            return respond(route, 409, {
              code: "SYSTEM_SKILL_DUPLICATE",
              message: "Duplicate",
            });
          const created = makeDetail({
            id,
            description: String(body.description),
            activation: body.activation as Activation,
            enabled: false,
            revision: 1,
            hasDraft: true,
            publishedVersion: null,
            publicationId: null,
            draft: {
              description: String(body.description),
              instructions: String(body.instructions),
              activation: body.activation as Activation,
              revision: 1,
            },
            published: null,
          });
          fixture.saves.push({ id: null, body });
          fixture.skills.set(id, created);
          versions.set(id, []);
          return respond(route, 201, { skill: created, generation: ++seq + 4 });
        }
        const action = pathname.match(
          /^\/api\/admin\/system-skills\/([^/]+)\/actions$/,
        );
        if (action && method === "POST") {
          const id = decodeURIComponent(action[1]);
          const skill = fixture.skills.get(id);
          if (!skill)
            return respond(route, 404, {
              code: "NOT_FOUND",
              message: "Not found",
            });
          const body = request.postDataJSON() as Record<string, unknown>;
          const keys =
            body.action === "ROLLBACK"
              ? "action,expectedRevision,version"
              : "action,expectedRevision";
          if (Object.keys(body).sort().join(",") !== keys)
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          if (body.expectedRevision !== skill.revision)
            return respond(route, 409, {
              code: "SYSTEM_SKILL_CONFLICT",
              message: "Revision conflict",
            });
          fixture.actions.push({ id, body });
          const list = versions.get(id) ?? [];
          let next: SkillDetail = { ...skill, revision: skill.revision + 1 };
          if (body.action === "PUBLISH" && skill.draft) {
            const published = version({
              version: V2,
              publicationId: `pub-${++seq}`,
              sequence: list.length + 1,
              description: skill.draft.description,
              activation: skill.draft.activation,
              instructions: skill.draft.instructions,
            });
            versions.set(id, [published, ...list]);
            next = {
              ...next,
              hasDraft: false,
              draft: null,
              enabled: true,
              publishedVersion: V2,
              publicationId: published.publicationId,
              published,
            };
          } else if (body.action === "DISABLE")
            next = { ...next, enabled: false };
          else if (body.action === "ARCHIVE")
            next = { ...next, archived: true, enabled: false };
          else if (body.action === "RESTORE")
            next = { ...next, archived: false };
          else if (body.action === "DISCARD_DRAFT")
            next = { ...next, hasDraft: false, draft: null };
          else if (body.action === "ROLLBACK") {
            const target = list.find((item) => item.version === body.version);
            if (!target)
              return respond(route, 404, {
                code: "NOT_FOUND",
                message: "Version not found",
              });
            const copied = {
              ...target,
              version: V2,
              publicationId: `pub-${++seq}`,
              sequence: list.length + 1,
            };
            versions.set(id, [copied, ...list]);
            next = {
              ...next,
              publishedVersion: copied.version,
              publicationId: copied.publicationId,
              published: copied,
            };
          }
          fixture.skills.set(id, next);
          return respond(route, 200, { skill: next, generation: ++seq + 4 });
        }
        const draft = pathname.match(
          /^\/api\/admin\/system-skills\/([^/]+)\/draft$/,
        );
        if (draft && method === "PUT") {
          const id = decodeURIComponent(draft[1]);
          const skill = fixture.skills.get(id);
          if (!skill)
            return respond(route, 404, {
              code: "NOT_FOUND",
              message: "Not found",
            });
          const body = request.postDataJSON() as Record<string, unknown>;
          if (
            Object.keys(body).sort().join(",") !==
            "activation,description,expectedRevision,instructions"
          )
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          fixture.saves.push({ id, body });
          if (body.expectedRevision !== skill.revision)
            return respond(route, 409, {
              code: "SYSTEM_SKILL_CONFLICT",
              message: "Revision conflict",
            });
          if (fixture.state.conflictNextSave) {
            fixture.state.conflictNextSave = false;
            fixture.skills.set(id, { ...skill, revision: skill.revision + 1 });
            return respond(route, 409, {
              code: "SYSTEM_SKILL_CONFLICT",
              message: "Revision conflict",
            });
          }
          const next: SkillDetail = {
            ...skill,
            revision: skill.revision + 1,
            description: String(body.description),
            activation: body.activation as Activation,
            hasDraft: true,
            draft: {
              description: String(body.description),
              instructions: String(body.instructions),
              activation: body.activation as Activation,
              revision: Number(body.expectedRevision) + 1,
            },
          };
          fixture.skills.set(id, next);
          return respond(route, 200, { skill: next, generation: ++seq + 4 });
        }
        const versionsMatch = pathname.match(
          /^\/api\/admin\/system-skills\/([^/]+)\/versions(?:\/([^/]+))?$/,
        );
        if (versionsMatch && method === "GET") {
          const id = decodeURIComponent(versionsMatch[1]);
          const list = versions.get(id) ?? [];
          if (versionsMatch[2]) {
            const found = list.find(
              (item) => item.version === decodeURIComponent(versionsMatch[2]!),
            );
            if (found) {
              fixture.versionRequests.push(pathname);
              fixture.versionContents.push(found.instructions);
            }
            return found
              ? respond(route, 200, { version: found })
              : respond(route, 404, {
                  code: "NOT_FOUND",
                  message: "Not found",
                });
          }
          return respond(route, 200, {
            items: list.map(({ instructions: _i, ...meta }) => meta),
          });
        }
        const detailMatch = pathname.match(
          /^\/api\/admin\/system-skills\/([^/]+)$/,
        );
        if (detailMatch && method === "GET") {
          const id = decodeURIComponent(detailMatch[1]);
          fixture.detailRequests.push(id);
          const skill = fixture.skills.get(id);
          return skill
            ? respond(route, 200, { skill, generation: seq + 4 })
            : respond(route, 404, { code: "NOT_FOUND", message: "Not found" });
        }
        return respond(route, 404, {
          code: "COMMON_0002",
          message: "Not found",
        });
      }
      if (
        pathname === "/api/tasks" ||
        pathname === "/api/tasks/today-deadlines"
      )
        return respond(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (
        pathname.startsWith("/api/projects") ||
        pathname.startsWith("/api/categories")
      )
        return respond(route, 200, []);
      if (pathname.startsWith("/api/stats"))
        return respond(route, 200, {
          totalTasks: 0,
          completedTasks: 0,
          inProgressTasks: 0,
          pendingTasks: 0,
          givenUpTasks: 0,
          dailyStats: [],
          categoryStats: [],
        });
      if (pathname.startsWith("/api/notifications"))
        return respond(route, 200, {
          data: [],
          count: 0,
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (pathname.startsWith("/api/ai/"))
        return respond(route, 200, {
          data: [],
          suggestedReplies: false,
          suggestedRepliesMaxCount: 4,
        });
      return respond(route, 404, { code: "COMMON_0002", message: "Unhandled" });
    },
  );
  return fixture;
}

async function openSkill(page: Page, id: string): Promise<void> {
  await expect(
    page.getByRole("heading", { name: /system skills/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: new RegExp(id) }).click();
  await expect(page.getByLabel(/instructions|markdown/i)).toBeVisible();
}
async function openConversation(page: Page): Promise<void> {
  await openSkill(page, "conversation");
}
const cancel = (dialog: Locator) =>
  dialog.getByRole("button", { name: /^cancel$/i });

test.describe("system skills deterministic fixture — enabled build", () => {
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");
  test("list stays metadata-only, hides when catalog off, and preview is plain Markdown", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    await page.goto("/admin/system-skills");
    await expect(
      page.getByRole("button", { name: /conversation/i }),
    ).toBeVisible();
    expect(fixture.detailRequests).toEqual([]);
    const listBody = fixture.listBodies[0] as {
      items: Array<Record<string, unknown>>;
    };
    expect(listBody.items[0]).toMatchObject({
      id: "conversation",
      hasDraft: true,
    });
    for (const key of ["draft", "published", "instructions"])
      expect(listBody.items[0]).not.toHaveProperty(key);
    expect(JSON.stringify(listBody)).not.toMatch(/instructions/i);
    await openSkill(page, "conversation");
    expect(fixture.detailRequests).toEqual(["conversation"]);
    await expect(
      page.getByRole("button", { name: /^disable$/i }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /^archive$/i }),
    ).toBeDisabled();
    const field = page.getByLabel(/instructions|markdown/i);
    await field.fill(HTML_PAYLOAD);
    await expect(
      page.getByRole("button", { name: /^publish$/i }),
    ).toBeDisabled();
    await page.getByRole("button", { name: /^preview$/i }).click();
    await expect(
      page.getByText(HTML_PAYLOAD.split("\n")[0], { exact: true }),
    ).toBeVisible();
    expect(
      await page
        .locator('script[data-evil="1"], img[src*="evil.invalid"]')
        .count(),
    ).toBe(0);
    await page.getByRole("button", { name: /^save draft$/i }).click();
    await expect.poll(() => fixture.saves.length).toBe(1);
    expect(fixture.saves[0].body).toMatchObject({
      instructions: HTML_PAYLOAD,
      activation: "always",
    });

    fixture.state.catalogDisabled = true;
    await page.reload();
    await expect(
      page.getByText(/not available in this deployment/i),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /create skill|save draft/i }),
    ).toHaveCount(0);
    expect(fixture.detailRequests).toEqual(["conversation"]);
  });

  test("409 keeps local edits and discard requires confirmation", async ({
    page,
  }) => {
    const fixture = await installFixture(page, { conflicts: true });
    await page.goto("/admin/system-skills");
    await openConversation(page);
    const description = page.getByLabel(/^description$/i);
    await description.fill("Local unsaved description");
    await page.getByRole("button", { name: /^save draft$/i }).click();
    await expect(page.getByText(/changed|conflict/i).first()).toBeVisible();
    await expect(description).toHaveValue("Local unsaved description");
    await page.getByRole("button", { name: /discard draft/i }).click();
    let dialog = page.getByRole("dialog");
    await expect(cancel(dialog)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(description).toHaveValue("Local unsaved description");
    await page.getByRole("button", { name: /discard draft/i }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^discard/i }).click();
    await expect
      .poll(() =>
        fixture.actions.some((a) => a.body.action === "DISCARD_DRAFT"),
      )
      .toBe(true);
  });

  test("confirms publish, disable, rollback, archive and restore; writes off stays read-only", async ({
    page,
  }) => {
    const fixture = await installFixture(page, {
      skills: [teamChecklistDetail()],
    });
    await page.goto("/admin/system-skills");
    await expect(
      page.getByRole("button", { name: /team-checklist/i }),
    ).toBeVisible();
    await openSkill(page, "team-checklist");
    await page.getByLabel(/instructions|markdown/i).fill("Updated guidance.");
    await page.getByRole("button", { name: /^save draft$/i }).click();
    await expect.poll(() => fixture.saves.length).toBe(1);
    expect(fixture.saves[0]).toMatchObject({
      id: "team-checklist",
      body: { expectedRevision: 2, instructions: "Updated guidance." },
    });

    await page.getByRole("button", { name: /^publish$/i }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/all orbit accounts/i);
    await expect(dialog).toContainText(/next turn/i);
    await expect(cancel(dialog)).toBeFocused();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^publish$/i }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^(confirm )?publish$/i }).click();
    await expect
      .poll(() => fixture.actions.some((a) => a.body.action === "PUBLISH"))
      .toBe(true);

    await page.getByRole("button", { name: /^disable$/i }).click();
    dialog = page.getByRole("dialog");
    await expect(cancel(dialog)).toBeFocused();
    await dialog.getByRole("button", { name: /^(confirm )?disable$/i }).click();
    await expect
      .poll(() => fixture.actions.some((a) => a.body.action === "DISABLE"))
      .toBe(true);

    await page.getByRole("button", { name: /history|versions/i }).click();
    await page
      .getByRole("button", { name: /rollback/i })
      .first()
      .click();
    dialog = page.getByRole("dialog");
    await expect(cancel(dialog)).toBeFocused();
    await expect(dialog).toContainText(/published checklist instructions/i);
    expect(fixture.versionRequests).toContain(
      `/api/admin/system-skills/team-checklist/versions/${V1}`,
    );
    expect(fixture.versionContents).toContain(
      "Published checklist instructions.",
    );
    await dialog
      .getByRole("button", { name: /^(confirm )?rollback$/i })
      .click();
    await expect
      .poll(() =>
        fixture.actions.some(
          (a) => a.body.action === "ROLLBACK" && a.body.version === V1,
        ),
      )
      .toBe(true);

    await page.getByRole("button", { name: /archive/i }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^(confirm )?archive$/i }).click();
    await expect
      .poll(() => fixture.actions.some((a) => a.body.action === "ARCHIVE"))
      .toBe(true);
    await page.getByRole("button", { name: /restore/i }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^(confirm )?restore$/i }).click();
    await expect
      .poll(() => fixture.actions.some((a) => a.body.action === "RESTORE"))
      .toBe(true);

    expect(
      fixture.actions.map((action) => ({
        id: action.id,
        action: action.body.action,
        expectedRevision: action.body.expectedRevision,
        ...(action.body.action === "ROLLBACK"
          ? { version: action.body.version }
          : {}),
      })),
    ).toEqual([
      { id: "team-checklist", action: "PUBLISH", expectedRevision: 3 },
      { id: "team-checklist", action: "DISABLE", expectedRevision: 4 },
      {
        id: "team-checklist",
        action: "ROLLBACK",
        expectedRevision: 5,
        version: V1,
      },
      { id: "team-checklist", action: "ARCHIVE", expectedRevision: 6 },
      { id: "team-checklist", action: "RESTORE", expectedRevision: 7 },
    ]);
    expect(fixture.paths).toContain(
      "PUT /api/admin/system-skills/team-checklist/draft",
    );
    expect(fixture.paths).toContain(
      "POST /api/admin/system-skills/team-checklist/actions",
    );
    expect(fixture.paths).toContain(
      "GET /api/admin/system-skills/team-checklist/versions",
    );
    expect(fixture.paths).toContain(
      `GET /api/admin/system-skills/team-checklist/versions/${V1}`,
    );

    fixture.state.writesDisabled = true;
    await page.reload();
    await openSkill(page, "team-checklist");
    await expect(
      page.getByText(/admin changes are disabled/i).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^create skill$/i }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /^save draft$/i }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /^archive$/i }),
    ).toBeDisabled();
  });

  test("creates an optional skill; surface errors stay explicit", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    await page.goto("/admin/system-skills");
    await page.getByRole("button", { name: /create skill/i }).click();
    await page.getByLabel(/^id$/i).fill("team-checklist");
    await page.getByLabel(/^description$/i).fill("Optional checklist");
    await page
      .getByLabel(/instructions|markdown/i)
      .fill("Use concise checklists.");
    await page.getByRole("button", { name: /^save draft$/i }).click();
    await expect.poll(() => fixture.saves.length).toBe(1);
    expect(fixture.saves[0].body).toEqual({
      id: "team-checklist",
      description: "Optional checklist",
      instructions: "Use concise checklists.",
      activation: "on_demand",
    });
    expect(fixture.saves[0].id).toBeNull();
    expect(
      fixture.paths.some((entry) => entry === "POST /api/admin/system-skills"),
    ).toBe(true);
  });

  test("guest, USER and revoked ADMIN are denied; narrow layout stays bounded", async ({
    page,
  }) => {
    await page.goto("/admin/system-skills");
    await expect(page).toHaveURL(/\/login\/?$/);
    const context = page.context();
    await page.close();
    const userPage = await context.newPage();
    const userFixture = await installFixture(userPage, { role: "USER" });
    await userPage.goto("/admin/system-skills");
    await expect(
      userPage.getByText(/403|access denied|forbidden/i).first(),
    ).toBeVisible();
    expect(userFixture.detailRequests).toEqual([]);
    await userPage.close();

    const revokedPage = await context.newPage();
    const fixture = await installFixture(revokedPage);
    await revokedPage.setViewportSize({ width: 320, height: 844 });
    await revokedPage.goto("/admin/system-skills");
    await expect(
      revokedPage.getByRole("heading", { name: /system skills/i }),
    ).toBeVisible();
    await openConversation(revokedPage);
    expect(
      await revokedPage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    fixture.state.revoked = true;
    await revokedPage.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(revokedPage).toHaveURL(/\/login\/?$/);
    await expect(
      revokedPage.getByText(/published conversation instructions/i),
    ).toHaveCount(0);
  });
});

test.describe("system skills default-off build", () => {
  test.skip(CONSOLE_ENABLED, "Run without VITE_ADMIN_CONSOLE_ENABLED=true");
  test("hides route, entry and queries", async ({ page }) => {
    const fixture = await installFixture(page);
    await page.goto("/v2/dashboard");
    await expect(
      page.getByRole("link", { name: /system skills/i }),
    ).toHaveCount(0);
    await page.goto("/admin/system-skills");
    await expect(
      page.getByRole("heading", { name: /system skills/i }),
    ).toHaveCount(0);
    expect(fixture.listBodies).toEqual([]);
    expect(fixture.detailRequests).toEqual([]);
  });
});

test.describe("system skills live harness", () => {
  test.beforeAll(() => {
    if (!HARNESS_AVAILABLE && HARNESS_REQUIRED)
      throw new Error(
        "ORBIT_REQUIRE_ADMIN_HARNESS=1 but no admin harness state exists. Start backend/test/helpers/adminBrowserHarness.ts first.",
      );
  });
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");
  test.skip(
    !HARNESS_AVAILABLE && !HARNESS_REQUIRED,
    "Admin browser harness not running",
  );

  test("creates, saves, publishes and rolls back a real optional skill", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    const headers = { Authorization: `Bearer ${harness.admin.token}` };
    const id = `live-skill-${Date.now()}`;
    const created = await request.post(`${API_BASE}/api/admin/system-skills`, {
      headers,
      data: {
        id,
        description: "Live optional guidance",
        instructions: "First live instructions.",
        activation: "on_demand",
      },
    });
    expect(created.status()).toBe(201);
    const createdBody = (await created.json()) as { skill: SkillDetail };
    expect(createdBody.skill.published).toBeNull();

    const listed = await request.get(`${API_BASE}/api/admin/system-skills`, {
      headers,
    });
    expect(listed.status()).toBe(200);
    const metadata = (
      (await listed.json()) as { items: Array<Record<string, unknown>> }
    ).items.find((item) => item.id === id);
    expect(metadata).toBeDefined();
    expect(metadata).not.toHaveProperty("draft");
    expect(metadata).not.toHaveProperty("published");
    expect(metadata).not.toHaveProperty("instructions");

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/system-skills");
    await page.getByRole("button", { name: new RegExp(id) }).click();
    await expect(page.getByLabel(/instructions|markdown/i)).toHaveValue(
      "First live instructions.",
    );
    await page
      .getByLabel(/instructions|markdown/i)
      .fill("Published live instructions.");
    await page.getByRole("button", { name: /^save draft$/i }).click();
    await page.getByRole("button", { name: /^publish$/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/all orbit accounts/i);
    await dialog.getByRole("button", { name: /^(confirm )?publish$/i }).click();
    await expect(
      page.getByRole("button", { name: /^disable$/i }),
    ).toBeVisible();

    const detail = await request.get(
      `${API_BASE}/api/admin/system-skills/${encodeURIComponent(id)}`,
      { headers },
    );
    expect(detail.status()).toBe(200);
    const detailBody = (await detail.json()) as { skill: SkillDetail };
    expect(detailBody.skill.enabled).toBe(true);
    expect(detailBody.skill.hasDraft).toBe(false);
    expect(detailBody.skill.draft).toBeNull();
    expect(detailBody.skill.published?.instructions).toBe(
      "Published live instructions.",
    );

    const versions = await request.get(
      `${API_BASE}/api/admin/system-skills/${encodeURIComponent(id)}/versions`,
      { headers },
    );
    expect(versions.status()).toBe(200);
    const versionsBody = (await versions.json()) as {
      items: Array<Record<string, unknown>>;
    };
    expect(versionsBody.items.length).toBeGreaterThan(0);
    expect(versionsBody.items[0]).not.toHaveProperty("instructions");

    await page.getByRole("button", { name: /history|versions/i }).click();
    await page
      .getByRole("button", { name: /rollback/i })
      .first()
      .click();
    const rollbackDialog = page.getByRole("dialog");
    await expect(cancel(rollbackDialog)).toBeFocused();
    await rollbackDialog
      .getByRole("button", { name: /^(confirm )?rollback$/i })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();

    const userDenied = await request.get(
      `${API_BASE}/api/admin/system-skills`,
      {
        headers: { Authorization: `Bearer ${harness.user.token}` },
      },
    );
    expect(userDenied.status()).toBe(403);
  });

  test("live skills capability revocation denies reads and mutations until restored", async ({
    request,
  }) => {
    const harness = readAdminHarness();
    test.skip(
      harness.writesEnabled === false,
      "Run against a writes-enabled harness",
    );
    const peerHeaders = { Authorization: `Bearer ${harness.peer.token}` };
    const restore = await revokeStaffCapabilityForTest(
      request,
      API_BASE,
      harness.admin.token,
      harness.peer.id,
      "skills.read",
    );
    try {
      const deniedRead = await request.get(
        `${API_BASE}/api/admin/system-skills`,
        { headers: peerHeaders },
      );
      expect(deniedRead.status()).toBe(403);
    } finally {
      await restore();
    }
    const restoreManage = await revokeStaffCapabilityForTest(
      request,
      API_BASE,
      harness.admin.token,
      harness.peer.id,
      "skills.manage",
    );
    try {
      const deniedWrite = await request.post(
        `${API_BASE}/api/admin/system-skills`,
        {
          headers: peerHeaders,
          data: {
            id: `denied-skill-${Date.now()}`,
            description: "Denied",
            instructions: "Denied.",
            activation: "on_demand",
          },
        },
      );
      expect(deniedWrite.status()).toBe(403);
    } finally {
      await restoreManage();
    }
  });
});
