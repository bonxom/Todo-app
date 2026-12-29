import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/shared/i18n";
import {
  installCapabilities,
  type CapabilityFixture,
} from "@/test/adminCapabilities";
import { ApiError } from "@/shared/services/apiError";
import { registrationBounds } from "../registrationBounds";
import {
  linkHrefs,
  linkParams,
  makeEvent,
  makeOverview,
  makePage,
  mockAdminMethod,
  renderAdminRoute,
  resetAdminTestEnvironment,
  setAdminSession,
  settle,
  ADMIN_ACTIONS,
} from "./support";

let capabilities: CapabilityFixture;
beforeEach(async () => {
  resetAdminTestEnvironment();
  setAdminSession();
  capabilities = installCapabilities([
    "overview.read",
    "audit.read",
    "accounts.read",
  ]);
  await i18n.changeLanguage("en");
});

afterEach(() => {
  capabilities.restore();
});

describe("overview reporting", () => {
  it("computes inclusive UTC registration bounds from the server snapshot", () => {
    expect(registrationBounds("2026-12-28T23:59:59.999Z")).toEqual({
      createdFrom: "2026-12-22T00:00:00.000Z",
      createdBefore: "2026-12-29T00:00:00.000Z",
    });
    expect(registrationBounds("2026-12-28T00:00:00.000Z")).toEqual({
      createdFrom: "2026-12-22T00:00:00.000Z",
      createdBefore: "2026-12-28T00:00:00.001Z",
    });
  });

  it("renders totals, seven UTC buckets and filtered users links", async () => {
    const overview = makeOverview({
      total: 12,
      active: 9,
      suspended: 3,
      registrations7d: 28,
      dailyRegistrations: [
        { date: "2026-12-22", count: 1 },
        { date: "2026-12-23", count: 2 },
        { date: "2026-12-24", count: 3 },
        { date: "2026-12-25", count: 4 },
        { date: "2026-12-26", count: 5 },
        { date: "2026-12-27", count: 6 },
        { date: "2026-12-28", count: 7 },
      ],
    });
    const overviewSpy = await mockAdminMethod("overview", () =>
      Promise.resolve(overview),
    );
    await renderAdminRoute("/admin");
    await waitFor(() => expect(overviewSpy).toHaveBeenCalled());
    await waitFor(() => expect(document.body.textContent).toContain("12"));
    expect(document.body.textContent).toContain("28");
    const bodyText = document.body.textContent ?? "";
    for (const day of [
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
      "2026-12-28",
    ]) {
      const dayNumber = Number(day.slice(-2));
      expect(bodyText).toMatch(
        new RegExp(`${day}|Dec ${dayNumber}|${dayNumber}/12`),
      );
    }
    expect(bodyText).toMatch(/UTC/);

    const hrefs = linkHrefs();
    const params = hrefs.map((href) => linkParams(href));
    expect(hrefs.some((href) => href === "/admin/users")).toBe(true);
    expect(
      params.some((p) => p.get("status") === "ACTIVE" && !p.has("createdFrom")),
    ).toBe(true);
    expect(
      params.some(
        (p) => p.get("status") === "SUSPENDED" && !p.has("createdFrom"),
      ),
    ).toBe(true);
    const registrationLink = params.find((p) => p.has("createdFrom"));
    expect(registrationLink?.get("createdFrom")).toBe(
      "2026-12-22T00:00:00.000Z",
    );
    expect(registrationLink?.get("createdBefore")).toBe(
      "2026-12-29T00:00:00.000Z",
    );
  });

  it("shows an overview error instead of zeros and retries independently", async () => {
    const spy = await mockAdminMethod("overview");
    spy
      .mockRejectedValueOnce(new ApiError("Totals unavailable", 500))
      .mockResolvedValueOnce(
        makeOverview({ total: 12, active: 9, suspended: 3 }),
      );

    await renderAdminRoute("/admin");
    const retry = await screen.findByRole("button", { name: /retry/i });
    expect(retry).toBeEnabled();
    expect(document.body.textContent).not.toContain("12");

    fireEvent.click(retry);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(document.body.textContent).toContain("12");
      expect(document.body.textContent).toContain("9");
      expect(document.body.textContent).toContain("3");
    });
  });

  it("keeps totals mounted and retries a null recent-events panel via audit?limit=5", async () => {
    const overviewSpy = await mockAdminMethod("overview", () =>
      Promise.resolve(makeOverview({ total: 12, recentEvents: null })),
    );
    const auditSpy = await mockAdminMethod("audit");
    const fallbackEvent = makeEvent({ id: "event-9", requestId: "REQ-2001" });
    auditSpy
      .mockRejectedValueOnce(new ApiError("Audit unavailable", 500))
      .mockResolvedValueOnce(makePage([fallbackEvent]));

    await renderAdminRoute("/admin");
    await waitFor(() =>
      expect(
        auditSpy.mock.calls.some(
          (call) => (call[0] as { limit?: number } | undefined)?.limit === 5,
        ),
      ).toBe(true),
    );
    expect(overviewSpy).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("12");

    const retryButtons = await screen.findAllByRole("button", {
      name: /retry/i,
    });
    expect(retryButtons.length).toBeGreaterThan(0);
    fireEvent.click(retryButtons[retryButtons.length - 1]);

    await screen.findByText(/REQ-2001/);
    expect(document.body.textContent).toContain("12");
    expect(overviewSpy).toHaveBeenCalledTimes(1);
    expect(auditSpy).toHaveBeenCalledTimes(2);
    expect(retryButtons[retryButtons.length - 1]).toBeEnabled();
  });

  it("treats a successful empty history as empty, not a failed panel", async () => {
    const overviewSpy = await mockAdminMethod("overview", () =>
      Promise.resolve(makeOverview({ total: 12, recentEvents: [] })),
    );
    const auditSpy = await mockAdminMethod("audit");

    await renderAdminRoute("/admin");
    await waitFor(() => expect(overviewSpy).toHaveBeenCalled());
    await waitFor(() => expect(document.body.textContent).toContain("12"));
    await settle();

    expect(
      auditSpy.mock.calls.some(
        (call) => (call[0] as { limit?: number } | undefined)?.limit === 5,
      ),
    ).toBe(false);
    expect(
      screen.queryByRole("button", { name: /retry/i }),
    ).not.toBeInTheDocument();
  });

  it("shows the five latest events read-only with full-history link", async () => {
    const events = Array.from({ length: 5 }, (_, index) =>
      makeEvent({
        id: `event-${index}`,
        requestId: `REQ-300${index}`,
        occurredAt: `2026-12-28T2${8 - index}:00:00.000Z`,
      }),
    );
    await mockAdminMethod("overview", () =>
      Promise.resolve(makeOverview({ recentEvents: events })),
    );

    await renderAdminRoute("/admin");
    for (const event of events) {
      expect(
        await screen.findByText(new RegExp(event.requestId)),
      ).toBeVisible();
    }
    const fullHistory = linkHrefs().find((href) => {
      const params = linkParams(href);
      return href.startsWith("/admin/audit") && params.get("limit") === "5";
    });
    expect(fullHistory).toBeDefined();
    expect(
      screen.queryByRole("button", { name: /edit|delete|export/i }),
    ).not.toBeInTheDocument();
  });

  it("omits placeholder telemetry", async () => {
    await mockAdminMethod("overview", () =>
      Promise.resolve(makeOverview({ registrations7d: 0 })),
    );
    await renderAdminRoute("/admin");
    await screen.findByText(/REQ-1001/);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/DAU|token cost|worker health|last activity/i);
    expect(text).toMatch(/registrations/i);
  });
});

describe("audit history", () => {
  it("renders newest-first rows with both IDs, fields, target link and no row lookups", async () => {
    const newer = makeEvent({
      id: "event-new",
      occurredAt: "2026-12-28T23:00:00.000Z",
      actorId: "admin-9",
      targetId: "user-7",
      requestId: "REQ-4001",
      action: "SUSPEND",
      reasonCode: "SECURITY",
    });
    const older = makeEvent({
      id: "event-old",
      occurredAt: "2026-12-27T10:00:00.000Z",
      actorId: "admin-8",
      targetId: "deleted-user",
      requestId: "REQ-4002",
      action: "DEMOTE",
      reasonCode: "STAFF_CHANGE",
    });
    await mockAdminMethod("audit", () =>
      Promise.resolve(makePage([newer, older], "cursor-2")),
    );
    const detailSpy = await mockAdminMethod("detail");

    await renderAdminRoute("/admin/audit");
    expect(await screen.findByText(/REQ-4001/)).toBeVisible();
    expect(screen.getByText(/REQ-4002/)).toBeVisible();
    const text = document.body.textContent ?? "";
    expect(text.indexOf("REQ-4001")).toBeLessThan(text.indexOf("REQ-4002"));
    expect(text).toContain("admin-9");
    expect(text).toContain("user-7");
    expect(text).toContain("admin-8");
    expect(text).toContain("deleted-user");
    expect(text).toMatch(/SECURITY|Security/i);
    expect(text).toMatch(/STAFF_CHANGE|Staff change/i);
    expect(text).toMatch(/UTC/);
    expect(text).toMatch(/active/i);
    expect(text).toMatch(/suspended/i);
    expect(
      linkHrefs().some((href) => href.endsWith("/admin/users/user-7")),
    ).toBe(true);
    expect(
      linkHrefs().some((href) => href.endsWith("/admin/users/deleted-user")),
    ).toBe(true);
    expect(detailSpy).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /edit|delete|export/i }),
    ).not.toBeInTheDocument();
  });

  it("applies actor, target, action and UTC interval filters and resets cursor", async () => {
    const auditSpy = await mockAdminMethod("audit", () =>
      Promise.resolve(
        makePage([makeEvent({ requestId: "REQ-5000" })], "cursor-1"),
      ),
    );
    await renderAdminRoute("/admin/audit");
    await screen.findByText(/REQ-5000/);

    const actorInput = screen.getByLabelText(/actor/i);
    const targetInput = screen.getByLabelText(/target/i);
    const actionSelect = screen.getByLabelText(/action/i);
    const fromInput = screen.getByLabelText(/from|start/i);
    const beforeInput = screen.getByLabelText(/before|end|until/i);
    fireEvent.change(actorInput, { target: { value: "admin-9" } });
    fireEvent.change(targetInput, { target: { value: "user-7" } });
    fireEvent.change(actionSelect, { target: { value: "SUSPEND" } });
    fireEvent.change(fromInput, { target: { value: "2026-12-01" } });
    fireEvent.change(beforeInput, { target: { value: "2026-12-29" } });

    const applies = screen.queryAllByRole("button", {
      name: /apply|filter/i,
    });
    if (applies.length) fireEvent.click(applies[0]);

    await waitFor(() => {
      const filteredCall = auditSpy.mock.calls.find((call) => {
        const filters = call[0] as Record<string, string> | undefined;
        return filters?.actorId === "admin-9";
      });
      expect(filteredCall).toBeDefined();
    });
    const filtered = auditSpy.mock.calls.find(
      (call) =>
        (call[0] as { actorId?: string } | undefined)?.actorId === "admin-9",
    )?.[0] as Record<string, string>;
    expect(filtered.targetId).toBe("user-7");
    expect(filtered.action).toBe("SUSPEND");
    expect(filtered.from).toMatch(/^2026-12-01/);
    expect(filtered.before).toMatch(/^2026-12-29/);
    expect(filtered.cursor).toBeUndefined();

    const reset = screen.getByRole("button", { name: /reset|clear/i });
    fireEvent.click(reset);
    await waitFor(() => {
      expect((actorInput as HTMLInputElement).value).toBe("");
      expect((targetInput as HTMLInputElement).value).toBe("");
      expect((fromInput as HTMLInputElement).value).toBe("");
      expect((beforeInput as HTMLInputElement).value).toBe("");
    });
    await waitFor(() => {
      const last = auditSpy.mock.calls.at(-1)?.[0] as
        Record<string, string> | undefined;
      expect(last?.actorId).toBeUndefined();
      expect(last?.targetId).toBeUndefined();
      expect(last?.action).toBeUndefined();
      expect(last?.from).toBeUndefined();
      expect(last?.before).toBeUndefined();
      expect(last?.cursor).toBeUndefined();
    });
  });

  it("navigates forward and backward with opaque cursors", async () => {
    const auditSpy = await mockAdminMethod("audit");
    const first = makeEvent({ id: "event-a", requestId: "REQ-6001" });
    const second = makeEvent({ id: "event-b", requestId: "REQ-6002" });
    auditSpy
      .mockResolvedValueOnce(makePage([first], "cursor-2"))
      .mockResolvedValueOnce(makePage([second], null))
      .mockResolvedValueOnce(makePage([first], "cursor-2"));

    await renderAdminRoute("/admin/audit");
    await screen.findByText(/REQ-6001/);

    const next = screen.getByRole("button", { name: /next|older/i });
    expect(next).toBeEnabled();
    fireEvent.click(next);
    await screen.findByText(/REQ-6002/);
    expect(
      (auditSpy.mock.calls.at(-1)?.[0] as { cursor?: string } | undefined)
        ?.cursor,
    ).toBe("cursor-2");
    expect(screen.getByRole("button", { name: /next|older/i })).toBeDisabled();

    const previous = screen.getByRole("button", { name: /prev|newer/i });
    fireEvent.click(previous);
    await screen.findByText(/REQ-6001/);
    expect(
      (auditSpy.mock.calls.at(-1)?.[0] as { cursor?: string } | undefined)
        ?.cursor,
    ).toBeUndefined();
  });

  it("shows a retryable audit error without losing the page", async () => {
    const spy = await mockAdminMethod("audit");
    spy
      .mockRejectedValueOnce(new ApiError("Audit unavailable", 500))
      .mockResolvedValueOnce(makePage([makeEvent({ requestId: "REQ-7001" })]));
    await renderAdminRoute("/admin/audit");
    const retry = await screen.findByRole("button", { name: /retry/i });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    expect(await screen.findByText(/REQ-7001/)).toBeVisible();
  });

  it("supports every action in the audit filter", async () => {
    const auditSpy = await mockAdminMethod("audit", () =>
      Promise.resolve(makePage([])),
    );
    await renderAdminRoute("/admin/audit");
    const actionSelect = screen.getByLabelText(/action/i) as HTMLSelectElement;
    const values = Array.from(actionSelect.options).map(
      (option) => option.value,
    );
    for (const action of ADMIN_ACTIONS) {
      expect(values).toContain(action);
    }
    fireEvent.change(actionSelect, { target: { value: "PROMOTE" } });
    const applies = screen.queryAllByRole("button", {
      name: /apply|filter/i,
    });
    if (applies.length) fireEvent.click(applies[0]);
    await waitFor(() =>
      expect(
        auditSpy.mock.calls.some(
          (call) =>
            (call[0] as { action?: string } | undefined)?.action === "PROMOTE",
        ),
      ).toBe(true),
    );
  });

  it("preserves deleted identifiers while a successful filter returns no rows", async () => {
    await mockAdminMethod("audit", () =>
      Promise.resolve(
        makePage([
          makeEvent({ targetId: "deleted-user", requestId: "REQ-9001" }),
        ]),
      ),
    );
    await renderAdminRoute("/admin/audit");
    await screen.findByText(/REQ-9001/);
    expect(document.body.textContent).toContain("deleted-user");
    expect(
      linkHrefs().some((href) => href.endsWith("/admin/users/deleted-user")),
    ).toBe(true);
  });
});
