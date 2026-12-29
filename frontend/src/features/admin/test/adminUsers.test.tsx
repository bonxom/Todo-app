import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/shared/i18n";
import {
  installCapabilities,
  type CapabilityFixture,
} from "@/test/adminCapabilities";
import { ApiError } from "@/shared/services/apiError";
import { adminKeys } from "../api/adminKeys";
import { safePersonalPath } from "../returnPath";
import {
  makeAccount,
  makeDetail,
  makeEvent,
  makePage,
  mockAdminMethod,
  renderAdminRoute,
  resetAdminTestEnvironment,
  setAdminSession,
  settle,
} from "./support";

let capabilities: CapabilityFixture;
beforeEach(async () => {
  resetAdminTestEnvironment();
  setAdminSession();
  capabilities = installCapabilities(["accounts.read"]);
  await i18n.changeLanguage("en");
});

afterEach(() => {
  capabilities.restore();
});

describe("user search", () => {
  it("debounces prefix search in memory, cancels stale searches, and resets to the first page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const usersSpy = await mockAdminMethod("users");
      const first = makeAccount({ id: "user-1", name: "Alice Nguyen" });
      usersSpy
        .mockResolvedValueOnce(makePage([first], "cursor-2"))
        .mockResolvedValueOnce(makePage([first], "cursor-3"))
        .mockResolvedValueOnce(
          makePage([makeAccount({ id: "user-2", name: "Alice Tran" })]),
        )
        .mockResolvedValue(
          makePage([makeAccount({ id: "user-2", name: "Alice Tran" })]),
        );

      await renderAdminRoute("/admin/users");
      await screen.findByText(/Alice Nguyen/i);

      const next = screen.getByRole("button", { name: /next|older/i });
      fireEvent.click(next);
      await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(2));
      expect(usersSpy.mock.calls[1][0]).toEqual(
        expect.objectContaining({ cursor: "cursor-2" }),
      );

      const search = screen.getByLabelText(/search/i);
      fireEvent.change(search, { target: { value: "private-search" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(usersSpy).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(3));
      const filters = usersSpy.mock.calls[2][0] as Record<string, unknown>;
      expect(filters.q).toBe("private-search");
      expect(filters.cursor).toBeUndefined();
      expect(window.location.href).not.toContain("private-search");
      expect(document.body.textContent).not.toContain("private-search");
      expect(screen.getByText(/Alice Tran/i)).toBeVisible();

      // Rapid typing cancels the earlier pending search and only submits the latest.
      fireEvent.change(search, { target: { value: "priv" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      fireEvent.change(search, {
        target: { value: "private-search-final" },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(4));
      const searchedCalls = usersSpy.mock.calls
        .slice(2)
        .map((call) => call[0] as Record<string, unknown>);
      expect(searchedCalls.map((filters) => filters.q)).toEqual([
        "private-search",
        "private-search-final",
      ]);
      expect(searchedCalls.every((filters) => filters.q !== "priv")).toBe(true);
      expect(searchedCalls.at(-1)?.q).toBe("private-search-final");
      expect(window.location.href).not.toContain("private-search");
      expect(document.body.textContent).not.toContain("private-search");
      const signals = usersSpy.mock.calls.map((call) => call[1]);
      expect(signals.some((value) => value instanceof AbortSignal)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports exact ID, combined filters and UTC creation windows", async () => {
    const usersSpy = await mockAdminMethod("users", () =>
      Promise.resolve(makePage([makeAccount()])),
    );
    await renderAdminRoute("/admin/users");
    await screen.findByText(/Alice|target@orbit.test/i);

    fireEvent.change(screen.getByLabelText(/search/i), {
      target: { value: "000000000000000000000001" },
    });
    fireEvent.change(screen.getByLabelText(/role/i), {
      target: { value: "ADMIN" },
    });
    fireEvent.change(screen.getByLabelText(/status/i), {
      target: { value: "SUSPENDED" },
    });
    fireEvent.change(screen.getByLabelText(/created from|from/i), {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(screen.getByLabelText(/created before|before|until/i), {
      target: { value: "2026-12-29" },
    });
    const applies = screen.queryAllByRole("button", {
      name: /apply|filter/i,
    });
    if (applies.length) fireEvent.click(applies[0]);

    await waitFor(() => {
      const call = usersSpy.mock.calls.find(
        (args) =>
          (args[0] as { q?: string } | undefined)?.q ===
          "000000000000000000000001",
      );
      expect(call).toBeDefined();
    });
    const filters = usersSpy.mock.calls.find(
      (args) =>
        (args[0] as { q?: string } | undefined)?.q ===
        "000000000000000000000001",
    )?.[0] as Record<string, string>;

    expect(filters.q).toBe("000000000000000000000001");
    expect(filters.role).toBe("ADMIN");
    expect(filters.status).toBe("SUSPENDED");
    expect(filters.createdFrom).toMatch(/^2026-12-01/);
    expect(filters.createdBefore).toMatch(/^2026-12-29/);
    expect(filters.cursor).toBeUndefined();
  });

  it("distinguishes an empty system from a filtered empty result", async () => {
    const usersSpy = await mockAdminMethod("users");
    usersSpy.mockResolvedValueOnce(makePage([]));
    await renderAdminRoute("/admin/users");
    await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(document.body.textContent).toMatch(/no accounts|empty|0 account/i);
    });
    const initialEmptyText = document.body.textContent ?? "";
    expect(
      screen.queryByRole("button", { name: /clear|reset/i }),
    ).not.toBeInTheDocument();

    usersSpy.mockResolvedValueOnce(makePage([]));
    fireEvent.change(screen.getByLabelText(/search/i), {
      target: { value: "no-such-user" },
    });
    await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(document.body.textContent).not.toBe(initialEmptyText);
      expect(document.body.textContent).toMatch(/no |not found/i);
    });
    const reset = screen.getByRole("button", { name: /clear|reset/i });
    expect(reset).toBeEnabled();

    usersSpy.mockResolvedValueOnce(makePage([makeAccount()]));
    fireEvent.click(reset);
    await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(3));
    expect((screen.getByLabelText(/search/i) as HTMLInputElement).value).toBe(
      "",
    );
    expect(await screen.findByText(/target@orbit.test/i)).toBeVisible();
  });

  it("renders only safe account list fields", async () => {
    await mockAdminMethod("users", () =>
      Promise.resolve(
        makePage([
          makeAccount({
            id: "user-list",
            name: "List Target",
            email: "list@orbit.test",
            role: "ADMIN",
            status: "SUSPENDED",
            createdAt: "2026-12-03T00:00:00.000Z",
          }),
        ]),
      ),
    );
    await renderAdminRoute("/admin/users");
    await screen.findByText(/List Target/);
    const text = document.body.textContent ?? "";
    expect(text).toContain("list@orbit.test");
    expect(text).toMatch(/admin/i);
    expect(text).toMatch(/suspended/i);
    expect(text).toMatch(/2026|Dec 3|03\/12/);
    expect(
      screen.queryByRole("button", { name: /edit|delete/i }),
    ).not.toBeInTheDocument();
  });

  it("shows a retryable list error", async () => {
    const usersSpy = await mockAdminMethod("users");
    usersSpy
      .mockRejectedValueOnce(new ApiError("Users unavailable", 500))
      .mockResolvedValueOnce(makePage([makeAccount()]));
    await renderAdminRoute("/admin/users");
    const retry = await screen.findByRole("button", { name: /retry/i });
    fireEvent.click(retry);
    expect(await screen.findByText(/target@orbit.test/i)).toBeVisible();
    expect(usersSpy).toHaveBeenCalledTimes(2);
  });
});

describe("account detail", () => {
  it("opens a detail route, loads counts and returns to the preserved list state", async () => {
    const usersSpy = await mockAdminMethod("users", () =>
      Promise.resolve(
        makePage([makeAccount({ id: "user-7", name: "Detail Target" })]),
      ),
    );
    const detailSpy = await mockAdminMethod("detail", () =>
      Promise.resolve(
        makeDetail({
          id: "user-7",
          name: "Detail Target",
          counts: { tasks: 5, projects: 2, categories: null },
          recentEvents: [
            makeEvent({ targetId: "user-7", requestId: "REQ-8001" }),
          ],
        }),
      ),
    );

    const view = await renderAdminRoute("/admin/users");
    await screen.findByText(/Detail Target/i);
    fireEvent.change(screen.getByLabelText(/search/i), {
      target: { value: "user-7" },
    });
    await waitFor(() => expect(usersSpy).toHaveBeenCalledTimes(2));

    const row = screen.getByText(/Detail Target/i).closest("a,button");
    expect(row).not.toBeNull();
    fireEvent.click(row as HTMLElement);

    await waitFor(() =>
      expect(detailSpy).toHaveBeenCalledWith("user-7", expect.anything()),
    );
    expect(view.getLocation()?.pathname).toBe("/admin/users/user-7");
    expect(await screen.findByText(/REQ-8001/)).toBeVisible();
    expect(document.body.textContent).toMatch(/Unavailable/i);
    expect(document.body.textContent).toContain("5");

    const backToList =
      screen.queryByRole("link", { name: /back|return|list/i }) ??
      screen.getByRole("button", { name: /back|return|list|close/i });
    fireEvent.click(backToList);
    await waitFor(() =>
      expect(view.getLocation()?.pathname).toBe("/admin/users"),
    );
    expect((screen.getByLabelText(/search/i) as HTMLInputElement).value).toBe(
      "user-7",
    );
  });

  it("renders null counts as unavailable with an enabled retry", async () => {
    const detailSpy = await mockAdminMethod("detail", () =>
      Promise.resolve(
        makeDetail({
          id: "user-7",
          counts: { tasks: 5, projects: null, categories: 2 },
        }),
      ),
    );
    await renderAdminRoute("/admin/users/user-7");
    await screen.findByText(/unavailable/i);

    expect(detailSpy).toHaveBeenCalled();
    const retry = screen.getByRole("button", { name: /retry/i });
    expect(retry).toBeEnabled();
    expect(document.body.textContent).toContain("5");
    expect(document.body.textContent).toContain("2");
    expect(document.body.textContent).not.toContain("null");
  });

  it("shows a return-to-list state for a missing direct account", async () => {
    await mockAdminMethod("users", () => Promise.resolve(makePage([])));
    await mockAdminMethod("detail", () =>
      Promise.reject(new ApiError("Account not found", 404)),
    );
    await renderAdminRoute("/admin/users/missing-id");
    expect(await screen.findByText(/not found|missing/i)).toBeVisible();
    const back = screen.queryByRole("link", { name: /back|return|list/i });
    if (back) {
      expect(back).toHaveAttribute("href", "/admin/users");
    } else {
      const button = screen.getByRole("button", {
        name: /back|return|list/i,
      });
      fireEvent.click(button);
      await waitFor(() =>
        expect(screen.queryByText(/not found|missing/i)).toBeNull(),
      );
    }
  });

  it("uses the direct route as a return fallback without history state", async () => {
    await mockAdminMethod("users", () => Promise.resolve(makePage([])));
    await mockAdminMethod("detail", () =>
      Promise.resolve(makeDetail({ id: "user-direct" })),
    );
    const view = await renderAdminRoute("/admin/users/user-direct");
    expect(await screen.findByText(/user-direct/)).toBeVisible();
    const backLink = screen.queryByRole("link", {
      name: /back|return|list/i,
    });
    if (backLink) {
      expect(backLink.getAttribute("href")).toBe("/admin/users");
    } else {
      const backButton = screen.getByRole("button", {
        name: /back|return|list/i,
      });
      expect(backButton).toBeEnabled();
    }
    expect(view.getLocation()?.pathname).toBe("/admin/users/user-direct");
  });

  it("keys detail and list data by actor id and session revision", () => {
    expect(adminKeys.actor("a", 1)).not.toEqual(adminKeys.actor("a", 2));
    expect(adminKeys.actor("a", 1)).not.toEqual(adminKeys.actor("b", 1));
    expect(adminKeys.actor("a", 1)[0]).toBe("admin");
  });

  it("removes old actor query data on an actor change", async () => {
    await mockAdminMethod("users", () => Promise.resolve(makePage([])));
    await mockAdminMethod("detail", () =>
      Promise.resolve(makeDetail({ id: "user-7" })),
    );
    const view = await renderAdminRoute("/admin/users/user-7");
    await screen.findByText(/user-7/);
    await act(async () => {
      setAdminSession("admin-2", 3);
    });
    await settle();
    await waitFor(() => {
      expect(
        view.queryClient.getQueriesData({
          queryKey: adminKeys.actor("admin-1", 1),
        }),
      ).toHaveLength(0);
    });
  });
});

describe("safe personal return path", () => {
  it("accepts only recognized internal personal routes", () => {
    for (const path of [
      "//example.test",
      "https://example.test",
      "/admin/users",
      "/login",
      "/\\evil",
      "javascript:alert(1)",
    ]) {
      expect(safePersonalPath(path)).toBe("/v2/dashboard");
    }
    expect(safePersonalPath("/v2/calendar")).toBe("/v2/calendar");
    expect(safePersonalPath("/v2/dashboard")).toBe("/v2/dashboard");
  });
});
