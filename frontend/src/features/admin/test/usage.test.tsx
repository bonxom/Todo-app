import {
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
import { QuotaDialog, UsagePage } from "../index";
import {
  STAFF_CAPABILITIES,
  mockCapabilities,
  type StaffCapability,
} from "@/test/adminCapabilities";
import {
  createDeferred,
  resetAdminTestEnvironment,
  setAdminSession,
  settle,
} from "./support";

const OWNER_A = "64b7a9f1c2d3e4f5a6b7c8d9";
const OWNER_B = "64b7a9f1c2d3e4f5a6b7c8d0";
const OWNER_QUOTA_ONLY = "64b7a9f1c2d3e4f5a6b7c8d1";
const SENTINEL = "PRIVATE_PROMPT_BODY_SENTINEL_42";
const ADMIN_CAPABILITIES = STAFF_CAPABILITIES;

type Metrics = {
  operations: number;
  attempts: number;
  outcomes: Record<string, number>;
  latency: {
    known: number;
    totalMs: number;
    averageMs: number | null;
    maxMs: number | null;
  };
  inputTokens: { known: number; unknown: number };
  outputTokens: { known: number; unknown: number };
  estimatedCost: {
    currency: "USD";
    microUsd: number | null;
    unknownAttempts: number;
  };
};

function metrics(overrides: Partial<Metrics> = {}): Metrics {
  return {
    operations: 3,
    attempts: 4,
    outcomes: { success: 2, error: 1, cancelled: 0, pending: 0, unknown: 1 },
    latency: { known: 2, totalMs: 900, averageMs: 450, maxMs: 600 },
    inputTokens: { known: 12, unknown: 1 },
    outputTokens: { known: 3, unknown: 2 },
    estimatedCost: { currency: "USD", microUsd: 12500, unknownAttempts: 1 },
    ...overrides,
  };
}

function makeReport(overrides: Record<string, unknown> = {}) {
  const totals = (overrides.totals as Metrics | undefined) ?? metrics();
  return {
    asOf: "2026-12-29T00:00:00.000Z",
    from: "2026-12-23T00:00:00.000Z",
    before: "2026-12-29T00:00:00.000Z",
    currency: "USD",
    precision: 6,
    groupBy: "owner",
    totals,
    days: [
      { date: "2026-12-23", ...metrics() },
      {
        date: "2026-12-24",
        ...metrics({
          operations: 0,
          attempts: 0,
          outcomes: {
            success: 0,
            error: 0,
            cancelled: 0,
            pending: 0,
            unknown: 0,
          },
          latency: { known: 0, totalMs: 0, averageMs: null, maxMs: null },
          inputTokens: { known: 0, unknown: 0 },
          outputTokens: { known: 0, unknown: 0 },
          estimatedCost: { currency: "USD", microUsd: 0, unknownAttempts: 0 },
        }),
      },
    ],
    rows: [
      {
        key: OWNER_A,
        ...metrics({ operations: 2, attempts: 3 }),
        prompt: SENTINEL,
      },
      {
        key: OWNER_B,
        ...metrics({ operations: 1, attempts: 1 }),
        prompt: SENTINEL,
      },
    ],
    nextCursor: null,
    ...overrides,
  };
}

function makePolicy(overrides: Record<string, unknown> = {}) {
  const policy = {
    ownerId: OWNER_A,
    plan: "FREE",
    planDefaultLimit: 50,
    overrideLimit: null,
    effectiveDailyLimit: 50,
    revision: 0,
    updatedAt: null,
    today: {
      date: "2026-12-29",
      used: 7,
      wouldDeny: 2,
      remaining: 43,
      overLimit: false,
    },
    ...overrides,
  };
  return { ...policy, prompt: SENTINEL };
}

function quotaDetail(
  meta: Record<string, unknown> = {},
  policy: Record<string, unknown> = {},
) {
  return {
    asOf: "2026-12-29T12:00:00.000Z",
    mode: "report_only",
    writesEnabled: false,
    planDefaults: { FREE: 50, PRO: 500 },
    ...meta,
    policy: makePolicy(policy),
  };
}

interface ApiState {
  mock: MockAdapter;
  report: Record<string, unknown>;
  quotaGet: (ownerId?: string) => unknown | Promise<unknown>;
  put: (
    body: Record<string, unknown>,
  ) => [number, unknown] | unknown | Promise<unknown>;
  puts: Record<string, unknown>[];
}

function createApi(
  options: {
    report?: Record<string, unknown>;
    quotaGet?: ApiState["quotaGet"];
    put?: ApiState["put"];
    capabilities?: readonly StaffCapability[];
  } = {},
): ApiState {
  const mock = new MockAdapter(axiosInstance);
  const state: ApiState = {
    mock,
    report: options.report ?? makeReport(),
    quotaGet:
      options.quotaGet ??
      (() => quotaDetail({ writesEnabled: true }, { revision: 2 })),
    put:
      options.put ??
      (() => ({ policy: makePolicy({ revision: 3 }), eventId: "evt-1" })),
    puts: [],
  };
  mockCapabilities(mock, options.capabilities ?? ADMIN_CAPABILITIES);
  mock.onGet("/api/admin/usage").reply(() => [200, state.report]);
  mock.onGet("/api/admin/quota").reply(async (config) => {
    const ownerId = (config.params as Record<string, unknown> | undefined)
      ?.ownerId;
    const result = await state.quotaGet(ownerId ? String(ownerId) : undefined);
    if (
      Array.isArray(result) &&
      result.length === 2 &&
      typeof result[0] === "number"
    ) {
      return [result[0], result[1] === undefined ? null : result[1]];
    }
    return [200, result === undefined ? null : result];
  });
  mock.onPut("/api/admin/quota").reply(async (config) => {
    const body = JSON.parse(String(config.data)) as Record<string, unknown>;
    state.puts.push(body);
    const result = await state.put(body);
    if (
      Array.isArray(result) &&
      result.length === 2 &&
      typeof result[0] === "number"
    ) {
      return [result[0], result[1] === undefined ? null : result[1]];
    }
    return [200, result === undefined ? null : result];
  });
  return state;
}

let api: ApiState | null = null;
afterEach(() => {
  api?.mock.restore();
  api = null;
  vi.restoreAllMocks();
});

beforeEach(async () => {
  resetAdminTestEnvironment();
  setAdminSession("admin-1", 1);
  await i18n.changeLanguage("en");
});

async function renderUsage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/admin/usage"]}>
        <AuthCacheBoundary>
          <Routes>
            <Route path="/admin/usage" element={<UsagePage />} />
          </Routes>
        </AuthCacheBoundary>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

function requestQuery(request: {
  url?: string;
  params?: unknown;
}): URLSearchParams {
  const query = new URLSearchParams();
  const raw = request.url ?? "";
  const index = raw.indexOf("?");
  if (index >= 0) {
    new URLSearchParams(raw.slice(index + 1)).forEach((value, key) =>
      query.append(key, value),
    );
  }
  if (request.params && typeof request.params === "object") {
    for (const [key, value] of Object.entries(
      request.params as Record<string, unknown>,
    )) {
      if (value !== undefined && value !== null && value !== "")
        query.set(key, String(value));
    }
  }
  return query;
}

function usageRequests(mock: MockAdapter, path = "/api/admin/usage") {
  return mock.history.get.filter(
    (request) => (request.url ?? "").split("?")[0] === path,
  );
}

function fieldValue(
  container: HTMLElement,
  label: RegExp,
  value: string | number,
) {
  const term = Array.from(container.querySelectorAll("dt")).find((dt) =>
    label.test(dt.textContent ?? ""),
  );
  expect(term, `missing quota field ${label}`).toBeDefined();
  const definition = term?.nextElementSibling;
  expect(definition?.tagName).toBe("DD");
  expect(definition?.textContent ?? "").toContain(String(value));
}

async function openQuota(ownerId = OWNER_A) {
  const row = await screen.findByRole("row", { name: new RegExp(ownerId) });
  fireEvent.click(
    within(row).getByRole("button", { name: /quota|daily limit|hạn mức/i }),
  );
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => {
    expect(
      within(dialog).queryByText(/Loading quota|Đang tải hạn mức/i),
    ).not.toBeInTheDocument();
    expect(
      dialog.querySelector("dl") ?? within(dialog).queryByRole("alert"),
    ).not.toBeNull();
  });
  return dialog;
}

function limitInput(dialog: HTMLElement) {
  return (
    within(dialog).queryByRole("spinbutton", {
      name: /daily limit|hạn mức/i,
    }) ?? within(dialog).getByRole("textbox", { name: /daily limit|hạn mức/i })
  );
}

function reasonSelect(dialog: HTMLElement) {
  return within(dialog).getByRole("combobox", { name: /reason|lý do/i });
}

async function prepareEdit(
  dialog: HTMLElement,
  limit: string,
  reason = "CORRECTION",
) {
  fireEvent.change(limitInput(dialog), { target: { value: limit } });
  fireEvent.change(reasonSelect(dialog), { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole("button", { name: /^save|lưu/i }));
  await settle();
}

async function confirmPendingChange(dialog: HTMLElement) {
  const confirm = within(dialog)
    .queryAllByRole("button")
    .find((button) =>
      /^(confirm|apply|confirm save|xác nhận)/i.test(button.textContent ?? ""),
    );
  if (confirm) {
    fireEvent.click(confirm);
  } else {
    fireEvent.click(within(dialog).getByRole("button", { name: /^save|lưu/i }));
  }
  await settle();
}

describe("admin usage exports and routing", () => {
  it("exports the usage page, quota dialog and the /admin/usage route", async () => {
    expect(typeof UsagePage).toBe("function");
    expect(typeof QuotaDialog).toBe("function");
    const { adminRoutes } = await import("../routes");
    expect(JSON.stringify(adminRoutes)).toContain('"usage"');
  });
});

describe("usage report", () => {
  it("shows known totals, explicit unknown counts, overlap note and estimated USD", async () => {
    api = createApi({ report: makeReport() });
    await renderUsage();
    await screen.findByRole("heading", { name: /usage|sử dụng ai/i });
    await screen.findByRole("row", { name: new RegExp(OWNER_A) });
    const text = document.body.textContent ?? "";
    for (const label of [
      /Logical operations/i,
      /Provider attempts/i,
      /Success/i,
      /Failed/i,
      /Cancelled/i,
      /Pending/i,
      /Unknown/i,
      /Input tokens/i,
      /Output tokens/i,
      /Latency/i,
      /Average/i,
      /Max/i,
      /Estimated cost \(USD\)/i,
      /Estimated, not billed/i,
      /overlap/i,
    ]) {
      expect(text).toMatch(label);
    }
    expect(text).toMatch(/Estimated cost \(USD\)[\s\S]{0,120}\$0\.012500/);
    expect(text).toMatch(/Input tokens[\s\S]{0,120}Unknown/i);
    expect(text).toContain("2026-12-24");
    expect(mockQuery(api, "/api/admin/usage").get("groupBy")).toBe("owner");
  });

  it("never renders unknown cost as $0.00 and keeps zero reports distinct from unknown", async () => {
    api = createApi({
      report: makeReport({
        totals: metrics({
          estimatedCost: {
            currency: "USD",
            microUsd: null,
            unknownAttempts: 4,
          },
        }),
      }),
    });
    const view = await renderUsage();
    await screen.findByRole("row", { name: new RegExp(OWNER_A) });
    expect(document.body.textContent ?? "").not.toMatch(/\$\s*0\.00\b/);
    expect(document.body.textContent ?? "").toMatch(
      /Estimated cost \(USD\)[\s\S]{0,160}(Unknown\s*\/\s*Chưa rõ|Unknown|Chưa rõ)/i,
    );
    view.unmount();
    api.mock.restore();

    const zero = metrics({
      operations: 0,
      attempts: 0,
      outcomes: { success: 0, error: 0, cancelled: 0, pending: 0, unknown: 0 },
      latency: { known: 0, totalMs: 0, averageMs: null, maxMs: null },
      inputTokens: { known: 0, unknown: 0 },
      outputTokens: { known: 0, unknown: 0 },
      estimatedCost: { currency: "USD", microUsd: 0, unknownAttempts: 0 },
    });
    api = createApi({
      report: makeReport({ totals: zero, rows: [], days: [] }),
    });
    await renderUsage();
    await screen.findByText(/No AI usage in this period/i);
    view.unmount();
    api.mock.restore();
    api = createApi({
      report: makeReport({
        totals: zero,
        rows: [],
        days: [{ date: "2026-12-23", ...zero }],
      }),
    });
    await renderUsage();
    await waitFor(() =>
      expect(document.body.textContent ?? "").toContain("2026-12-23"),
    );
    expect(document.body.textContent ?? "").toMatch(
      /Estimated cost \(USD\)[\s\S]{0,120}\$0\.000000/,
    );
  });

  it("sends strict filters, pages with cursors and preserves filters across retry", async () => {
    const state = createApi();
    api = state;
    api.mock.resetHandlers();
    mockCapabilities(state.mock, ADMIN_CAPABILITIES);
    let failures = 2;
    api.mock.onGet("/api/admin/usage").reply(() => {
      if (failures-- > 0)
        return [503, { code: "ADMIN_0005", message: "Unavailable" }];
      return [200, makeReport({ groupBy: "model", nextCursor: "cursor-2" })];
    });
    await renderUsage();
    await screen.findByRole("button", { name: /retry|thử lại/i });
    const owner = screen.getByLabelText(/owner|account id/i);
    const model = screen.getByLabelText(/^model/i);
    const feature = screen.getByLabelText(/^feature/i);
    const groupBy = screen.getByLabelText(/group by/i);
    const from = screen.getByLabelText(/^from/i);
    const before = screen.getByLabelText(/^before/i);
    const setDate = (input: HTMLElement, date: string) => {
      const element = input as HTMLInputElement;
      const value =
        element.type === "date"
          ? date.slice(0, 10)
          : element.type === "datetime-local"
            ? date.slice(0, 16)
            : date;
      fireEvent.change(element, { target: { value: value } });
    };
    fireEvent.change(owner, { target: { value: OWNER_A } });
    fireEvent.change(model, { target: { value: "gpt-4o-mini" } });
    fireEvent.change(feature, { target: { value: "chat" } });
    fireEvent.change(groupBy, { target: { value: "model" } });
    setDate(from, "2026-12-23T00:00:00.000Z");
    setDate(before, "2026-12-29T00:00:00.000Z");
    fireEvent.click(
      screen.getByRole("button", { name: /apply|filter|áp dụng|lọc/i }),
    );
    await screen.findByRole("button", { name: /retry|thử lại/i });

    const failed = usageRequests(api.mock).filter((request) => {
      const query = requestQuery(request);
      return (
        query.get("ownerId") === OWNER_A && query.get("groupBy") === "model"
      );
    });
    expect(failed.length).toBeGreaterThan(0);
    const attempted = requestQuery(failed.at(-1)!);
    expect(attempted.get("model")).toBe("gpt-4o-mini");
    expect(attempted.get("feature")).toBe("chat");
    expect(Date.parse(attempted.get("from") ?? "")).not.toBeNaN();
    expect(Date.parse(attempted.get("before") ?? "")).not.toBeNaN();

    fireEvent.click(screen.getByRole("button", { name: /retry|thử lại/i }));
    await screen.findByRole("row", { name: new RegExp(OWNER_A) });
    const retried = requestQuery(usageRequests(api.mock).at(-1)!);
    expect(retried.get("ownerId")).toBe(OWNER_A);
    expect(retried.get("groupBy")).toBe("model");
    expect(retried.get("model")).toBe("gpt-4o-mini");

    fireEvent.click(screen.getByRole("button", { name: /next|tiếp/i }));
    await waitFor(() => {
      expect(
        usageRequests(state.mock).some(
          (request) => requestQuery(request).get("cursor") === "cursor-2",
        ),
      ).toBe(true);
    });
  });
});

function mockQuery(state: ApiState, path: string) {
  const requests = usageRequests(state.mock, path);
  return requests.length
    ? requestQuery(requests.at(-1)!)
    : new URLSearchParams();
}

describe("quota dialog", () => {
  it("shows policy details read-only when writes are disabled and never sends PUT", async () => {
    api = createApi({
      quotaGet: () =>
        quotaDetail(
          { writesEnabled: false },
          {
            overrideLimit: 75,
            effectiveDailyLimit: 75,
            revision: 2,
            today: {
              date: "2026-12-29",
              used: 80,
              wouldDeny: 3,
              remaining: 0,
              overLimit: true,
            },
          },
        ),
    });
    await renderUsage();
    const dialog = await openQuota();
    const text = dialog.textContent ?? "";
    expect(text).toContain(OWNER_A);
    fieldValue(dialog, /^Plan$/i, "Free");
    fieldValue(dialog, /^Plan default$/i, 50);
    fieldValue(dialog, /^Override$/i, 75);
    fieldValue(dialog, /^Effective limit$/i, 75);
    fieldValue(dialog, /^Used today \(UTC\)$/i, 80);
    fieldValue(dialog, /^Would deny today \(UTC\)$/i, 3);
    fieldValue(dialog, /^Remaining$/i, 0);
    fieldValue(dialog, /^Mode$/i, "Report only");
    expect(text).toMatch(/Admin changes are disabled/i);
    expect(text).toMatch(/Revision/i);
    expect(text).not.toContain(SENTINEL);
    expect(
      within(dialog).getByRole("button", { name: /cancel/i }),
    ).toHaveFocus();
    expect(limitInput(dialog)).toBeDisabled();
    expect(reasonSelect(dialog)).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: /^save/i }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: /clear override/i }),
    ).toBeDisabled();
    expect(api.mock.history.put).toHaveLength(0);
    expect(
      requestQuery(
        api.mock.history.get.find((r) => r.url?.includes("/quota"))!,
      ).get("ownerId"),
    ).toBe(OWNER_A);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("does not allow a read-only quotas grant to change the policy", async () => {
    const readOnly = ADMIN_CAPABILITIES.filter(
      (capability) => capability !== "quotas.manage",
    );
    const state = createApi({
      capabilities: readOnly,
      quotaGet: () => quotaDetail({ writesEnabled: true }, { revision: 2 }),
    });
    api = state;
    await renderUsage();
    const dialog = await openQuota();
    expect(limitInput(dialog)).toBeDisabled();
    expect(reasonSelect(dialog)).toBeDisabled();
    const save = within(dialog).getByRole("button", { name: /^save/i });
    const clear = within(dialog).getByRole("button", {
      name: /clear override/i,
    });
    expect(save).toBeDisabled();
    expect(clear).toBeDisabled();
    fireEvent.click(save);
    fireEvent.click(clear);
    await settle();
    expect(
      within(dialog).queryByRole("button", { name: /^confirm/i }),
    ).toBeNull();
    expect(state.mock.history.put).toHaveLength(0);
  });

  it("requires reason and confirmation, sends one allowlisted PUT while pending, and invalidates queries", async () => {
    const pending = createDeferred<unknown>();
    let serverPolicy = makePolicy({
      overrideLimit: null,
      effectiveDailyLimit: 50,
      revision: 2,
    });
    const state = createApi({
      quotaGet: () =>
        quotaDetail(
          { writesEnabled: true },
          serverPolicy as Record<string, unknown>,
        ),
      put: (body) => {
        serverPolicy = makePolicy({
          overrideLimit: body.dailyLimit as number | null,
          effectiveDailyLimit: (body.dailyLimit as number | null) ?? 50,
          revision: 3,
        });
        return pending.promise;
      },
    });
    api = state;
    await renderUsage();
    const dialog = await openQuota();
    fireEvent.change(limitInput(dialog), { target: { value: "75" } });
    expect(
      within(dialog).getByRole("button", { name: /^save/i }),
    ).toBeDisabled();
    fireEvent.change(reasonSelect(dialog), { target: { value: "CORRECTION" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save/i }));
    await settle();
    expect(state.mock.history.put).toHaveLength(0);
    expect(
      within(dialog).getByRole("button", { name: /cancel/i }),
    ).toHaveFocus();
    await confirmPendingChange(dialog);
    await waitFor(() => expect(state.mock.history.put).toHaveLength(1));
    const body = JSON.parse(String(state.mock.history.put[0].data)) as Record<
      string,
      unknown
    >;
    expect(Object.keys(body).sort()).toEqual([
      "dailyLimit",
      "expectedRevision",
      "ownerId",
      "reasonCode",
    ]);
    expect(body).toEqual({
      ownerId: OWNER_A,
      dailyLimit: 75,
      expectedRevision: 2,
      reasonCode: "CORRECTION",
    });
    expect(
      within(dialog).getByRole("button", { name: /^save/i }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: /confirm/i }),
    ).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: /^save/i }));
    expect(state.mock.history.put).toHaveLength(1);
    expect(dialog.textContent ?? "").toMatch(/Effective limit[\s\S]{0,80}50/);
    const quotaReads = usageRequests(state.mock, "/api/admin/quota").length;
    const usageReads = usageRequests(state.mock).length;
    pending.resolve({ policy: serverPolicy, eventId: "evt-1" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => {
      expect(
        usageRequests(state.mock, "/api/admin/quota").length,
      ).toBeGreaterThan(quotaReads);
      expect(usageRequests(state.mock).length).toBeGreaterThan(usageReads);
    });
  });

  it("clears an override with a bounded reason and confirmation", async () => {
    let serverPolicy = makePolicy({
      overrideLimit: 75,
      effectiveDailyLimit: 75,
      revision: 3,
    });
    const state = createApi({
      quotaGet: () =>
        quotaDetail(
          { writesEnabled: true },
          serverPolicy as Record<string, unknown>,
        ),
      put: (body) => {
        serverPolicy = makePolicy({
          overrideLimit: body.dailyLimit as number | null,
          effectiveDailyLimit: (body.dailyLimit as number | null) ?? 50,
          revision: 4,
        });
        return { policy: serverPolicy, eventId: "evt-clear" };
      },
    });
    api = state;
    await renderUsage();
    const dialog = await openQuota();
    expect(
      within(dialog).getByRole("button", { name: /clear override/i }),
    ).toBeDisabled();
    fireEvent.change(reasonSelect(dialog), {
      target: { value: "SUPPORT_REQUEST" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /clear override/i }),
    );
    await settle();
    expect(state.mock.history.put).toHaveLength(0);
    await confirmPendingChange(dialog);
    await waitFor(() => expect(state.mock.history.put).toHaveLength(1));
    expect(JSON.parse(String(state.mock.history.put[0].data))).toEqual({
      ownerId: OWNER_A,
      dailyLimit: null,
      expectedRevision: 3,
      reasonCode: "SUPPORT_REQUEST",
    });
  });

  it("reloads policy on 409, requires renewed confirmation and resubmits with the fresh revision", async () => {
    let serverPolicy = makePolicy({
      overrideLimit: null,
      effectiveDailyLimit: 50,
      revision: 2,
    });
    let puts = 0;
    const state = createApi({
      quotaGet: () =>
        quotaDetail(
          { writesEnabled: true },
          serverPolicy as Record<string, unknown>,
        ),
      put: (body) => {
        puts += 1;
        if (puts === 1) {
          serverPolicy = makePolicy({
            overrideLimit: 60,
            effectiveDailyLimit: 60,
            revision: 3,
          });
          return [
            409,
            { code: "ADMIN_0004", message: "Account state conflict" },
          ];
        }
        return {
          policy: makePolicy({
            overrideLimit: body.dailyLimit as number | null,
            effectiveDailyLimit: (body.dailyLimit as number | null) ?? 50,
            revision: 4,
          }),
          eventId: "evt-2",
        };
      },
    });
    api = state;
    await renderUsage();
    const dialog = await openQuota();
    const before = usageRequests(state.mock, "/api/admin/quota").length;
    await prepareEdit(dialog, "75");
    await confirmPendingChange(dialog);
    await waitFor(() => expect(state.mock.history.put).toHaveLength(1));
    await waitFor(() =>
      expect(
        usageRequests(state.mock, "/api/admin/quota").length,
      ).toBeGreaterThan(before),
    );
    await waitFor(() =>
      expect(dialog.textContent ?? "").toMatch(/changed|conflict|409/i),
    );
    expect(state.mock.history.put).toHaveLength(1);
    expect(dialog.textContent ?? "").toMatch(/Effective limit[\s\S]{0,80}60/);
    expect(screen.queryByRole("button", { name: /^confirm/i })).toBeNull();
    await prepareEdit(dialog, "75");
    await confirmPendingChange(dialog);
    await waitFor(() => expect(state.mock.history.put).toHaveLength(2));
    expect(JSON.parse(String(state.mock.history.put[1].data))).toMatchObject({
      ownerId: OWNER_A,
      dailyLimit: 75,
      expectedRevision: 3,
    });
  });

  it("reconciles a lost response before enabling Retry and never reports success", async () => {
    let serverPolicy = makePolicy({
      overrideLimit: null,
      effectiveDailyLimit: 50,
      revision: 2,
    });
    let quotaGets = 0;
    const reload = createDeferred<unknown>();
    let putAttempts = 0;
    const state = createApi({
      quotaGet: () => {
        quotaGets += 1;
        if (quotaGets <= 1) {
          return quotaDetail(
            { writesEnabled: true },
            serverPolicy as Record<string, unknown>,
          );
        }
        return reload.promise;
      },
      put: (body) => {
        putAttempts += 1;
        if (putAttempts === 1) {
          serverPolicy = makePolicy({
            overrideLimit: body.dailyLimit as number | null,
            effectiveDailyLimit: (body.dailyLimit as number | null) ?? 50,
            revision: 3,
          });
          throw new Error("Network Error");
        }
        return { policy: serverPolicy, eventId: "evt-retry" };
      },
    });
    api = state;
    await renderUsage();
    const dialog = await openQuota();
    await prepareEdit(dialog, "75");
    await confirmPendingChange(dialog);
    await waitFor(() => expect(state.mock.history.put).toHaveLength(1));
    await waitFor(() => expect(quotaGets).toBeGreaterThanOrEqual(2));
    expect(dialog.textContent ?? "").not.toMatch(/saved|success/i);
    const retry = within(dialog).getByRole("button", {
      name: /retry|thử lại/i,
    });
    expect(retry).toBeDisabled();
    expect(dialog.textContent ?? "").toMatch(
      /could not be confirmed|uncertain|reload/i,
    );
    reload.resolve(
      quotaDetail(
        { writesEnabled: true },
        serverPolicy as Record<string, unknown>,
      ),
    );
    await waitFor(() => expect(retry).toBeEnabled());
    expect(dialog.textContent ?? "").toMatch(/Effective limit[\s\S]{0,80}75/);
    fireEvent.click(retry);
    await waitFor(() => expect(state.mock.history.put).toHaveLength(2));
    expect(JSON.parse(String(state.mock.history.put[1].data))).toEqual({
      ownerId: OWNER_A,
      dailyLimit: 75,
      expectedRevision: 3,
      reasonCode: "CORRECTION",
    });
  });

  it("renders unavailable quota errors with retry and no edit controls", async () => {
    let fail = true;
    const state = createApi({
      quotaGet: () =>
        fail
          ? [503, { code: "ADMIN_0005", message: "Unavailable" }]
          : quotaDetail({ writesEnabled: true }, { revision: 1 }),
    });
    api = state;
    await renderUsage();
    const dialog = await openQuota();
    await waitFor(() =>
      expect(dialog.textContent ?? "").toMatch(/unavailable|không khả dụng/i),
    );
    expect(within(dialog).queryByRole("button", { name: /^save/i })).toBeNull();
    fail = false;
    fireEvent.click(
      within(dialog).getByRole("button", { name: /retry|thử lại/i }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: /^save/i }),
      ).toBeVisible(),
    );
  });

  it("looks up a valid owner ID directly when the report has no usage rows and keeps the ID out of URLs", async () => {
    const state = createApi({
      report: makeReport({ rows: [] }),
      quotaGet: (ownerId) =>
        quotaDetail(
          { writesEnabled: true },
          {
            ownerId: ownerId ?? OWNER_QUOTA_ONLY,
            overrideLimit: 70,
            effectiveDailyLimit: 70,
            revision: 3,
          },
        ),
    });
    api = state;
    await renderUsage();
    await screen.findByRole("heading", { name: /^usage$/i });
    await waitFor(() => expect(usageRequests(state.mock)).not.toHaveLength(0));
    expect(
      screen.queryByRole("row", { name: new RegExp(OWNER_QUOTA_ONLY) }),
    ).toBeNull();

    fireEvent.change(screen.getByLabelText(/^owner$/i), {
      target: { value: OWNER_QUOTA_ONLY },
    });
    fireEvent.click(screen.getByRole("button", { name: /^view quota$/i }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(
        within(dialog).queryByText(/Loading quota|Đang tải hạn mức/i),
      ).not.toBeInTheDocument();
      expect(
        dialog.querySelector("dl") ?? within(dialog).queryByRole("alert"),
      ).not.toBeNull();
    });

    const quotaRequests = usageRequests(state.mock, "/api/admin/quota");
    expect(quotaRequests).toHaveLength(1);
    expect(requestQuery(quotaRequests[0]).get("ownerId")).toBe(
      OWNER_QUOTA_ONLY,
    );
    expect(dialog.textContent ?? "").toContain(OWNER_QUOTA_ONLY);
    fieldValue(dialog, /^Override$/i, 70);
    fieldValue(dialog, /^Effective limit$/i, 70);
    expect(window.location.href).not.toContain(OWNER_QUOTA_ONLY);
    expect(
      Array.from(document.querySelectorAll("[href]")).some((element) =>
        (element.getAttribute("href") ?? "").includes(OWNER_QUOTA_ONLY),
      ),
    ).toBe(false);
  });
});

describe("usage privacy and locale", () => {
  it("keeps private fields, filters and owner IDs out of DOM URLs and storage", async () => {
    api = createApi({
      quotaGet: () => quotaDetail({ writesEnabled: true }, { revision: 2 }),
    });
    const view = await renderUsage();
    const dialog = await openQuota();
    await prepareEdit(dialog, "75");
    await confirmPendingChange(dialog);
    await waitFor(() => expect(api!.mock.history.put).toHaveLength(1));
    const body = JSON.parse(String(api!.mock.history.put[0].data)) as Record<
      string,
      unknown
    >;
    expect(Object.values(body)).not.toContain(SENTINEL);
    const allText = document.body.textContent ?? "";
    const stored = [
      ...Object.entries({ ...localStorage }),
      ...Object.entries({ ...sessionStorage }),
    ].flatMap(([key, value]) => [key, String(value)]);
    expect(allText).not.toContain(SENTINEL);
    expect(window.location.href).not.toContain(SENTINEL);
    expect(window.location.href).not.toContain(OWNER_A);
    expect(stored.join("\n")).not.toContain(SENTINEL);
    expect(stored.join("\n")).not.toContain(OWNER_A);
    expect(view.getByRole("heading", { name: /^usage$/i })).toBeVisible();
  });

  it("uses Vietnamese labels and shows Vietnamese unknown and read-only states", async () => {
    await i18n.changeLanguage("vi");
    api = createApi({
      report: makeReport({
        totals: metrics({
          estimatedCost: {
            currency: "USD",
            microUsd: null,
            unknownAttempts: 2,
          },
        }),
      }),
      quotaGet: () => quotaDetail({ writesEnabled: false }, { revision: 1 }),
    });
    await renderUsage();
    await screen.findByRole("heading", { name: /sử dụng ai/i });
    await screen.findByRole("row", { name: new RegExp(OWNER_A) });
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/Lượt thao tác/i);
    expect(text).toMatch(/Lượt gọi nhà cung cấp/i);
    expect(text).toMatch(/Chi phí ước tính \(USD\)/i);
    expect(text).toMatch(/Ước tính, không phải hóa đơn/i);
    expect(text).toMatch(/Chưa rõ/);
    const dialog = await openQuota();
    expect(dialog.textContent ?? "").toMatch(/Hạn mức mỗi ngày/i);
    expect(dialog.textContent ?? "").toMatch(/Mặc định của gói/i);
    expect(dialog.textContent ?? "").toMatch(/Không ghi đè/i);
    expect(dialog.textContent ?? "").toMatch(/Chỉ báo cáo/i);
    expect(dialog.textContent ?? "").toMatch(/Thay đổi quản trị đang tắt/i);
  });
});
