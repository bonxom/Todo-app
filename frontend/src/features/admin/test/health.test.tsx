import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthCacheBoundary } from "@/app/AuthCacheBoundary";
import i18n from "@/shared/i18n";
import { adminService } from "@/shared/services/adminService";
import { ApiError } from "@/shared/services/apiError";
import { HealthPage } from "../HealthPage";
import {
  installCapabilities,
  type CapabilityFixture,
} from "@/test/adminCapabilities";
import {
  createDeferred,
  resetAdminTestEnvironment,
  setAdminSession,
  setSessionRole,
  settle,
} from "./support";

type Status = "ok" | "degraded" | "unavailable" | "stale" | "unknown";
type Id =
  | "api"
  | "mongodb"
  | "storage"
  | "notificationWorker"
  | "push"
  | "connector:gmail"
  | "connector:outlook"
  | "connector:teams";
type Component = {
  id: Id;
  kind: "api" | "mongodb" | "storage" | "worker" | "push" | "connector";
  status: Status;
  reason: string | null;
  observedAt: string | null;
  lastSuccessAt: string | null;
  ageSeconds: number | null;
  windowSeconds: 900 | null;
  instances: { fresh: number; stale: number };
  metrics: Record<string, number | null>;
};
type Health = {
  asOf: string;
  probesEnabled: boolean;
  cadenceSeconds: 60;
  staleAfterSeconds: 180;
  retentionDays: 7;
  overall: Status;
  components: Component[];
};
type HealthService = { health(signal: AbortSignal): Promise<Health> };

const AS_OF = "2026-12-29T12:00:00.000Z";
const ago = (seconds: number) =>
  new Date(Date.parse(AS_OF) - seconds * 1000).toISOString();
const IDS: Id[] = [
  "api",
  "mongodb",
  "storage",
  "notificationWorker",
  "push",
  "connector:gmail",
  "connector:outlook",
  "connector:teams",
];
const KINDS: Record<Id, Component["kind"]> = {
  api: "api",
  mongodb: "mongodb",
  storage: "storage",
  notificationWorker: "worker",
  push: "push",
  "connector:gmail": "connector",
  "connector:outlook": "connector",
  "connector:teams": "connector",
};
const WINDOWED: Record<string, true> = {
  notificationWorker: true,
  push: true,
  "connector:gmail": true,
  "connector:outlook": true,
  "connector:teams": true,
};
const NULL_PUSH = {
  attempts: null,
  delivered: null,
  failed: null,
  gone: null,
  suppressed: null,
};

function metricsFor(id: Id): Record<string, number | null> {
  if (id === "notificationWorker") {
    return { scanned: 12, inserted: 3, samplesDropped: 0 };
  }
  if (id === "push") {
    return { attempts: 4, delivered: 4, failed: 0, gone: 0, suppressed: 0 };
  }
  if (id.startsWith("connector:")) {
    return {
      success: 9,
      reauthRequired: 0,
      timeout: 0,
      rateLimited: 0,
      unavailable: 0,
      invalidResponse: 0,
      unknown: 0,
    };
  }
  return {};
}

function makeComponent(id: Id, overrides: Partial<Component> = {}): Component {
  return {
    id,
    kind: KINDS[id],
    status: "ok",
    reason: null,
    observedAt: ago(20),
    lastSuccessAt: ago(20),
    ageSeconds: 20,
    windowSeconds: WINDOWED[id] ? 900 : null,
    instances: { fresh: 1, stale: 0 },
    metrics: metricsFor(id),
    ...overrides,
  };
}

function makeHealth(
  overrides: Partial<Record<Id, Partial<Component>>> = {},
  overall: Status = "ok",
): Health {
  return {
    asOf: AS_OF,
    probesEnabled: true,
    cadenceSeconds: 60,
    staleAfterSeconds: 180,
    retentionDays: 7,
    overall,
    components: IDS.map((id) => makeComponent(id, overrides[id])),
  };
}

const healthService = adminService as unknown as Partial<HealthService>;

function mockHealth(implementation: HealthService["health"]) {
  expect(
    typeof healthService.health,
    "adminService.health must be implemented",
  ).toBe("function");
  const spy = vi.spyOn(healthService as HealthService, "health");
  spy.mockImplementation(implementation);
  return spy;
}

function renderHealthPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/admin/health"]}>
        <AuthCacheBoundary fallback={<div>session changed</div>}>
          <Routes>
            <Route path="/admin/health" element={<HealthPage />} />
          </Routes>
        </AuthCacheBoundary>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

function cardFor(label: RegExp): HTMLElement {
  const card = screen
    .getAllByText(label)
    .map((node) => node.closest("article, section"))
    .find((candidate): candidate is HTMLElement => Boolean(candidate));
  if (!card) throw new Error(`No health card found for ${label}`);
  return card;
}

function statusLabel(card: HTMLElement, status: Status): HTMLElement {
  const badge = card.querySelector<HTMLElement>(
    `[data-status-label="${status}"]`,
  );
  if (!badge) throw new Error(`No ${status} status label found`);
  return badge;
}

function panelWithRetry(label: RegExp): HTMLElement {
  let node: HTMLElement | null = screen.getByText(label).parentElement;
  while (node && node !== document.body) {
    if (within(node).queryByRole("button", { name: /retry/i })) return node;
    node = node.parentElement;
  }
  throw new Error(`No panel with retry found for ${label}`);
}

const visibilityDescriptor = Object.getOwnPropertyDescriptor(
  document,
  "visibilityState",
);
let visibility: DocumentVisibilityState = "visible";

function setVisibility(next: "visible" | "hidden") {
  visibility = next;
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

let capabilities: CapabilityFixture;
beforeEach(async () => {
  resetAdminTestEnvironment();
  setAdminSession();
  capabilities = installCapabilities(["health.read"]);
  await i18n.changeLanguage("en");
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
});

afterEach(() => {
  capabilities.restore();
  vi.useRealTimers();
  if (visibilityDescriptor) {
    Object.defineProperty(document, "visibilityState", visibilityDescriptor);
  } else {
    delete (document as unknown as Record<string, unknown>).visibilityState;
  }
});

describe("admin health page", () => {
  it("shows fresh, stale, unavailable, degraded and unknown sources with last successful scan", async () => {
    const health = makeHealth(
      {
        storage: {
          status: "unavailable",
          reason: "UNAVAILABLE",
          lastSuccessAt: ago(3600),
        },
        notificationWorker: {
          status: "stale",
          observedAt: ago(300),
          lastSuccessAt: ago(7200),
          ageSeconds: 300,
        },
        push: {
          status: "unknown",
          reason: "NO_RECENT_TRAFFIC",
          metrics: NULL_PUSH,
        },
        "connector:gmail": {
          status: "degraded",
          reason: "RATE_LIMITED",
          metrics: {
            ...metricsFor("connector:gmail"),
            rateLimited: 4,
            reauthRequired: 17,
          },
        },
        "connector:outlook": {
          status: "unknown",
          reason: "AUTH_ONLY",
          metrics: {
            ...metricsFor("connector:outlook"),
            reauthRequired: 23,
            success: null,
          },
        },
        "connector:teams": {
          status: "unknown",
          reason: "NOT_CONFIGURED",
          observedAt: null,
          lastSuccessAt: null,
          ageSeconds: null,
          windowSeconds: null,
          instances: { fresh: 0, stale: 0 },
        },
      },
      "unavailable",
    );
    mockHealth(() => Promise.resolve(health));
    await renderHealthPage();

    expect(
      await screen.findByRole("heading", { name: /health/i }),
    ).toBeVisible();
    expect(await screen.findByText("Last successful scan")).toBeVisible();
    expect(screen.getAllByText(/last sample/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/sample window/i).length).toBeGreaterThan(0);
    expect(document.body.textContent).toMatch(/60\s*(s|sec|seconds)/i);

    expect(statusLabel(cardFor(/^api$/i), "ok")).toBeVisible();
    const worker = cardFor(/notification worker/i);
    expect(statusLabel(worker, "stale")).toBeVisible();
    expect(within(worker).queryByText(/^OK$/)).toBeNull();
    expect(within(worker).getByText("Last successful scan")).toBeVisible();
    expect(statusLabel(cardFor(/^storage$/i), "unavailable")).toBeVisible();
    expect(statusLabel(cardFor(/push/i), "unknown")).toBeVisible();
    const gmail = cardFor(/gmail/i);
    expect(statusLabel(gmail, "degraded")).toBeVisible();
    expect(gmail.textContent).toContain("17");
    expect(gmail.textContent).toMatch(/900|15\s*min/i);
    const outlook = cardFor(/outlook/i);
    expect(statusLabel(outlook, "unknown")).toBeVisible();
    expect(outlook.textContent).toContain("23");
    const teams = cardFor(/teams/i);
    expect(statusLabel(teams, "unknown")).toBeVisible();
    expect(teams.textContent).toMatch(/not[_ ]configured/i);
  });

  it("shows a complete API unavailable state on outage and recovers on retry", async () => {
    const spy = mockHealth(() => Promise.resolve(makeHealth()));
    spy.mockRejectedValueOnce(new ApiError("Service unavailable", 503));
    await renderHealthPage();

    expect(await screen.findByText(/API unavailable/i)).toBeVisible();
    expect(screen.getByRole("button", { name: /retry/i })).toBeEnabled();
    expect(screen.queryByText("Last successful scan")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Last successful scan")).toBeVisible();
    expect(screen.queryByText(/API unavailable/i)).toBeNull();
  });

  it("retains the last successful snapshot labelled during a later poll outage", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const spy = mockHealth(() => Promise.resolve(makeHealth()));
    spy
      .mockResolvedValueOnce(
        makeHealth(
          { storage: { status: "unavailable", reason: "UNAVAILABLE" } },
          "unavailable",
        ),
      )
      .mockRejectedValueOnce(new ApiError("Service unavailable", 503))
      .mockResolvedValueOnce(makeHealth());

    await renderHealthPage();
    const storage = await screen.findByRole("article", {
      name: /^storage$/i,
    });
    expect(statusLabel(storage, "unavailable")).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(await screen.findByText(/API unavailable/i)).toBeVisible();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/last known/i);
    expect(within(alert).getByText(AS_OF)).toBeVisible();
    expect(screen.queryByText("Unavailable")).toBeNull();

    fireEvent.click(
      within(panelWithRetry(/API unavailable/i)).getByRole("button", {
        name: /retry/i,
      }),
    );
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(screen.queryByText(/API unavailable/i)).toBeNull(),
    );
    expect(within(cardFor(/^storage$/i)).getByText(/^OK$/)).toBeVisible();
  });

  it("keeps values while a per-card retry is pending and updates only that card", async () => {
    const retryResult = createDeferred<Health>();
    const spy = mockHealth(() => Promise.resolve(makeHealth()));
    spy
      .mockResolvedValueOnce(
        makeHealth(
          { storage: { status: "unavailable", reason: "UNAVAILABLE" } },
          "unavailable",
        ),
      )
      .mockReturnValueOnce(retryResult.promise);

    await renderHealthPage();
    const storageCard = await screen.findByRole("article", {
      name: /^storage$/i,
    });
    expect(statusLabel(storageCard, "unavailable")).toBeVisible();
    fireEvent.click(
      within(storageCard).getByRole("button", { name: /retry/i }),
    );
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(statusLabel(storageCard, "unavailable")).toBeVisible();
    expect(within(storageCard).queryByText(/^OK$/)).toBeNull();

    await act(async () => {
      retryResult.resolve(
        makeHealth(
          {
            storage: { status: "ok", observedAt: ago(5), ageSeconds: 5 },
            mongodb: {
              status: "degraded",
              reason: "TIMEOUT",
              observedAt: ago(5),
              ageSeconds: 5,
            },
          },
          "degraded",
        ),
      );
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(statusLabel(cardFor(/^storage$/i), "ok")).toBeVisible(),
    );
    expect(statusLabel(cardFor(/^mongodb$/i), "ok")).toBeVisible();
    expect(screen.queryByText("Degraded")).toBeNull();
  });

  it("polls every 60s only while visible and stops when hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const spy = mockHealth(() => Promise.resolve(makeHealth()));
    await renderHealthPage();
    expect(await screen.findByText("Last successful scan")).toBeVisible();
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));

    act(() => setVisibility("hidden"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000);
    });
    expect(spy).toHaveBeenCalledTimes(2);

    act(() => setVisibility("visible"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("aborts in-flight health requests on privilege loss and unmount", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const first = createDeferred<Health>();
    const second = createDeferred<Health>();
    const spy = mockHealth(() => first.promise);
    const rendered = renderHealthPage();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const firstSignal = spy.mock.calls[0][0] as AbortSignal;

    await act(async () => {
      setSessionRole("USER");
    });
    await settle();
    expect(firstSignal.aborted).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    rendered.unmount();

    resetAdminTestEnvironment();
    setAdminSession();
    spy.mockImplementation(() => second.promise);
    const secondRender = renderHealthPage();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    const secondSignal = spy.mock.calls[1][0] as AbortSignal;
    secondRender.unmount();
    expect(secondSignal.aborted).toBe(true);
  });
});
