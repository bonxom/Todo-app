import type { ComponentType } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import MockAdapter from "axios-mock-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/shared/i18n";
import axiosInstance from "@/shared/services/httpClient";
import { AuthCacheBoundary } from "@/app/AuthCacheBoundary";
import { resetAdminTestEnvironment, setAdminSession } from "./support";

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
type SkillSummary = {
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
};
type SkillDetail = SkillSummary & {
  draft: {
    description: string;
    instructions: string;
    activation: Activation;
    revision: number;
  } | null;
  published: SkillVersion | null;
};

const V1 = "1111111111111111";
const V2 = "2222222222222222";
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
const detail = (v: Partial<SkillDetail> = {}): SkillDetail => ({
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
const teamChecklistDetail = (): SkillDetail => {
  const published = version({
    description: "Optional checklist guidance",
    activation: "on_demand",
    instructions: "Published checklist instructions.",
  });
  return detail({
    id: "team-checklist",
    description: "Optional checklist guidance",
    activation: "on_demand",
    draft: {
      description: "Draft checklist guidance",
      instructions: "Draft checklist instructions.",
      activation: "on_demand",
      revision: 3,
    },
    published,
  });
};
const summaryOf = (skill: SkillDetail): SkillSummary => {
  const {
    id,
    description,
    activation,
    enabled,
    archived,
    revision,
    hasDraft,
    publishedVersion,
    publicationId,
    updatedAt,
  } = skill;
  return {
    id,
    description,
    activation,
    enabled,
    archived,
    revision,
    hasDraft,
    publishedVersion,
    publicationId,
    updatedAt,
  };
};

type State = {
  mock: MockAdapter;
  unavailable: boolean;
  detail: SkillDetail;
  versions: SkillVersion[];
  detailRequests: string[];
  saves: Array<Record<string, unknown>>;
  actions: Array<{ body: Record<string, unknown> }>;
  conflictNextSave: boolean;
};
let api: State | null = null;

function createApi(
  unavailable = false,
  initialDetail: SkillDetail = detail(),
  capabilities: readonly string[] = ["skills.read", "skills.manage"],
): State {
  const mock = new MockAdapter(axiosInstance);
  mock.onGet("/api/admin/capabilities").reply(200, {
    capabilities,
    recovery: false,
  });
  const state: State = {
    mock,
    unavailable,
    detail: initialDetail,
    versions: initialDetail.published ? [initialDetail.published] : [],
    detailRequests: [],
    saves: [],
    actions: [],
    conflictNextSave: false,
  };
  mock.onGet("/api/admin/system-skills").reply(() =>
    state.unavailable
      ? [404, { code: "SYSTEM_SKILLS_DISABLED", message: "Not found" }]
      : [
          200,
          {
            items: [summaryOf(state.detail)],
            generation: 4,
          },
        ],
  );
  mock
    .onGet(/\/api\/admin\/system-skills\/[^/]+\/versions(?:\/[^/]+)?$/)
    .reply((request) => {
      const match = (request.url ?? "").match(
        /\/system-skills\/([^/]+)\/versions(?:\/([^/?]+))?$/,
      );
      if (match?.[2]) {
        const found = state.versions.find((item) => item.version === match[2]);
        return found
          ? [200, { version: found }]
          : [404, { code: "NOT_FOUND", message: "Missing" }];
      }
      return [
        200,
        { items: state.versions.map(({ instructions: _i, ...meta }) => meta) },
      ];
    });
  mock.onGet(/\/api\/admin\/system-skills\/[^/]+$/).reply((request) => {
    const id = decodeURIComponent((request.url ?? "").split("/").pop() ?? "");
    state.detailRequests.push(id);
    return id === state.detail.id
      ? [200, { skill: state.detail, generation: 4 }]
      : [404, { code: "NOT_FOUND", message: "Missing" }];
  });
  mock.onPut(/\/api\/admin\/system-skills\/[^/]+\/draft$/).reply((request) => {
    const body = request.data ? JSON.parse(String(request.data)) : request;
    state.saves.push(body);
    if (state.conflictNextSave) {
      state.conflictNextSave = false;
      state.detail = {
        ...state.detail,
        revision: state.detail.revision + 1,
        draft: { ...state.detail.draft!, description: "Server newer guidance" },
      };
      return [
        409,
        { code: "SYSTEM_SKILL_CONFLICT", message: "Revision changed" },
      ];
    }
    state.detail = {
      ...state.detail,
      revision: state.detail.revision + 1,
      hasDraft: true,
      draft: {
        description: String(body.description),
        instructions: String(body.instructions),
        activation: body.activation as Activation,
        revision: Number(body.expectedRevision) + 1,
      },
    };
    return [200, { skill: state.detail, generation: 5 }];
  });
  mock.onPost("/api/admin/system-skills").reply((request) => {
    const body = JSON.parse(String(request.data)) as Record<string, unknown>;
    state.saves.push(body);
    state.detail = detail({
      id: String(body.id),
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
    return [201, { skill: state.detail, generation: 5 }];
  });
  mock
    .onPost(/\/api\/admin\/system-skills\/[^/]+\/actions$/)
    .reply((request) => {
      const body = JSON.parse(String(request.data)) as Record<string, unknown>;
      state.actions.push({ body });
      const revision = state.detail.revision + 1;
      if (body.action === "PUBLISH") {
        const published = version({
          version: V2,
          publicationId: "pub-2",
          sequence: 2,
          description: state.detail.draft?.description ?? "",
          activation: state.detail.draft?.activation ?? state.detail.activation,
          instructions: state.detail.draft?.instructions ?? "",
        });
        state.versions = [published, ...state.versions];
        state.detail = {
          ...state.detail,
          revision,
          hasDraft: false,
          draft: null,
          enabled: true,
          publishedVersion: V2,
          publicationId: "pub-2",
          published,
        };
      } else if (body.action === "DISABLE")
        state.detail = { ...state.detail, revision, enabled: false };
      else if (body.action === "ARCHIVE" || body.action === "RESTORE")
        state.detail = {
          ...state.detail,
          revision,
          archived: body.action === "ARCHIVE",
          enabled: body.action === "RESTORE" ? state.detail.enabled : false,
        };
      else if (body.action === "DISCARD_DRAFT")
        state.detail = {
          ...state.detail,
          revision,
          hasDraft: false,
          draft: null,
        };
      else if (body.action === "ROLLBACK") {
        const target = state.versions.find(
          (item) => item.version === body.version,
        )!;
        state.versions = [
          { ...target, version: V2, publicationId: "pub-3", sequence: 3 },
          ...state.versions,
        ];
        state.detail = {
          ...state.detail,
          revision,
          publishedVersion: target.version,
          publicationId: "pub-3",
          published: target,
        };
      }
      return [200, { skill: state.detail, generation: 6 }];
    });
  return state;
}

beforeEach(async () => {
  resetAdminTestEnvironment();
  setAdminSession("admin-1", 1);
  await i18n.changeLanguage("en");
});
afterEach(() => {
  api?.mock.restore();
  api = null;
  vi.restoreAllMocks();
});

async function renderPage(): Promise<void> {
  // Dynamic lookup reports a missing page/route as RED without a broken import.
  const module = (await import("../index")) as Record<string, unknown>;
  expect(
    module.SystemSkillsPage,
    "admin barrel exports SystemSkillsPage",
  ).toBeTypeOf("function");
  const routes = await import("../routes");
  expect(JSON.stringify(routes.adminRoutes)).toContain("system-skills");
  const Page = module.SystemSkillsPage as ComponentType;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/admin/system-skills"]}>
        <AuthCacheBoundary>
          <Routes>
            <Route path="/admin/system-skills" element={<Page />} />
          </Routes>
        </AuthCacheBoundary>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
async function openSkill(id: string): Promise<void> {
  const label = await screen.findByText(id, { exact: true });
  fireEvent.click(label.closest("button, a") ?? label);
  await screen.findByLabelText(/instructions|markdown/i);
}
async function openConversation(): Promise<void> {
  await openSkill("conversation");
}

describe("System skills admin workflow", () => {
  it("lists metadata only without fetching contents and hides editing when catalog is off", async () => {
    api = createApi();
    await renderPage();
    expect(await screen.findByText("Conversation guidance")).toBeVisible();
    expect(api.detailRequests).toEqual([]);
    expect(
      screen.queryByText("Published conversation instructions."),
    ).toBeNull();
    api.unavailable = true;
    cleanup();
    await renderPage();
    expect(
      await screen.findByText(/not available in this deployment/i),
    ).toBeVisible();
    expect(api.detailRequests).toEqual([]);
    expect(screen.queryByRole("button", { name: /create skill/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^save draft$/i })).toBeNull();
  });

  it("keeps the catalog read-only when skills.manage is absent", async () => {
    api = createApi(false, detail(), ["skills.read"]);
    await renderPage();
    expect(await screen.findByText("Conversation guidance")).toBeVisible();
    expect(screen.getByText(/read-only for system skills/i)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^create skill$/i }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /^save draft$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^archive$/i })).toBeNull();
    expect(api.detailRequests).toEqual([]);
    expect(api.saves).toHaveLength(0);
    expect(api.actions).toHaveLength(0);
  });

  it("creates an optional draft and blocks disabling the required conversation skill", async () => {
    api = createApi();
    await renderPage();
    await openConversation();
    expect(screen.getByRole("button", { name: /^disable$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^archive$/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /create skill/i }));
    fireEvent.change(screen.getByLabelText(/^id$/i), {
      target: { value: "team-checklist" },
    });
    fireEvent.change(screen.getByLabelText(/description/i), {
      target: { value: "Optional checklist" },
    });
    fireEvent.change(screen.getByLabelText(/instructions|markdown/i), {
      target: { value: "Use concise checklists." },
    });
    fireEvent.click(screen.getByRole("button", { name: /save draft/i }));
    await waitFor(() =>
      expect(api!.saves.some((b) => b.id === "team-checklist")).toBe(true),
    );
    expect(api!.saves.at(-1)).toMatchObject({
      description: "Optional checklist",
      instructions: "Use concise checklists.",
      activation: "on_demand",
    });
  });

  it("disables publish for unsaved edits and previews Markdown without raw HTML or remote media", async () => {
    api = createApi();
    await renderPage();
    await openConversation();
    const payload =
      '<script data-evil="1">alert(1)</script>\n![x](https://evil.invalid/p.png)';
    fireEvent.change(screen.getByLabelText(/instructions|markdown/i), {
      target: { value: payload },
    });
    expect(screen.getByRole("button", { name: /^publish$/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^preview$/i }));
    expect(document.querySelector("script[data-evil]")).toBeNull();
    expect(document.querySelector('img[src*="evil.invalid"]')).toBeNull();
    expect(document.body.textContent).toContain(payload.split("\n")[0]);
    fireEvent.click(screen.getByRole("button", { name: /save draft/i }));
    await waitFor(() => expect(api!.saves).toHaveLength(1));
    expect(api!.saves[0]).toMatchObject({
      expectedRevision: 2,
      instructions: payload,
    });
  });

  it("preserves local edits on 409 and confirms before discarding", async () => {
    api = createApi();
    api.conflictNextSave = true;
    await renderPage();
    await openConversation();
    const description = screen.getByLabelText(/description/i);
    fireEvent.change(description, {
      target: { value: "Local unsaved description" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save draft/i }));
    expect(await screen.findByText(/changed|conflict/i)).toBeVisible();
    expect(description).toHaveValue("Local unsaved description");
    fireEvent.click(screen.getByRole("button", { name: /discard draft/i }));
    let dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: /^cancel$/i }),
    ).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("button", { name: /^cancel$/i }));
    expect(description).toHaveValue("Local unsaved description");
    fireEvent.click(screen.getByRole("button", { name: /discard draft/i }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^discard/i }));
    await waitFor(() =>
      expect(api!.actions.some((a) => a.body.action === "DISCARD_DRAFT")).toBe(
        true,
      ),
    );
  });

  it("confirms publish, disable, rollback, archive and restore with focus and boundaries", async () => {
    api = createApi(false, teamChecklistDetail());
    await renderPage();
    await openSkill("team-checklist");
    fireEvent.change(screen.getByLabelText(/instructions|markdown/i), {
      target: { value: "Updated guidance." },
    });
    fireEvent.click(screen.getByRole("button", { name: /save draft/i }));
    await waitFor(() => expect(api!.saves).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: /^publish$/i }));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/all orbit accounts/i);
    expect(dialog).toHaveTextContent(/next turn/i);
    const cancel = within(dialog).getByRole("button", { name: /^cancel$/i });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    fireEvent.click(screen.getByRole("button", { name: /^publish$/i }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^(confirm )?publish$/i }),
    );
    await waitFor(() =>
      expect(api!.actions.some((a) => a.body.action === "PUBLISH")).toBe(true),
    );

    fireEvent.click(screen.getByRole("button", { name: /^disable$/i }));
    dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: /^cancel$/i }),
    ).toHaveFocus();
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^(confirm )?disable$/i }),
    );
    await waitFor(() =>
      expect(api!.actions.some((a) => a.body.action === "DISABLE")).toBe(true),
    );

    fireEvent.click(screen.getByRole("button", { name: /history|versions/i }));
    fireEvent.click(await screen.findByRole("button", { name: /rollback/i }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^(confirm )?rollback$/i }),
    );
    await waitFor(() =>
      expect(
        api!.actions.some(
          (a) => a.body.action === "ROLLBACK" && a.body.version === V1,
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole("button", { name: /archive/i }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^(confirm )?archive$/i }),
    );
    await waitFor(() =>
      expect(api!.actions.some((a) => a.body.action === "ARCHIVE")).toBe(true),
    );
    fireEvent.click(screen.getByRole("button", { name: /restore/i }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^(confirm )?restore$/i }),
    );
    await waitFor(() =>
      expect(api!.actions.some((a) => a.body.action === "RESTORE")).toBe(true),
    );
  });
});
