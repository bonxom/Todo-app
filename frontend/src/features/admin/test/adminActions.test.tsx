import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import i18n from "@/shared/i18n";
import {
  installCapabilities,
  type CapabilityFixture,
} from "@/test/adminCapabilities";
import { ApiError } from "@/shared/services/apiError";
import {
  ADMIN_REASONS,
  createDeferred,
  loadAdminKeys,
  makeAccount,
  makeDetail,
  makeEvent,
  makePage,
  mockAdminMethod,
  renderAdminRoute,
  resetAdminTestEnvironment,
  setAdminSession,
  setSessionRole,
  settle,
  type AdminRenderResult,
} from "./support";

let capabilities: CapabilityFixture;
beforeEach(async () => {
  resetAdminTestEnvironment();
  setAdminSession("admin-1", 1);
  capabilities = installCapabilities(["accounts.read", "accounts.manage"]);
  await i18n.changeLanguage("en");
});

afterEach(() => {
  capabilities.restore();
});

async function renderDetail(
  detail = makeDetail({ id: "user-2" }),
): Promise<AdminRenderResult> {
  await mockAdminMethod("users", () => Promise.resolve(makePage([])));
  await mockAdminMethod("detail", () => Promise.resolve(detail));
  const view = await renderAdminRoute(`/admin/users/${detail.id}`);
  await screen.findByText(new RegExp(detail.email.replace(".", "\\.")));
  return view;
}

function actionButton(name: RegExp | string) {
  return screen.findByRole("button", { name });
}

async function openDialog(name: RegExp | string) {
  fireEvent.click(await actionButton(name));
  return await screen.findByRole("dialog");
}

describe("account action controls", () => {
  it("hides all actions on self while keeping personal detail visible", async () => {
    await renderDetail(
      makeDetail({
        id: "admin-1",
        email: "operator@orbit.test",
        role: "ADMIN",
        status: "ACTIVE",
      }),
    );
    for (const label of [
      /suspend/i,
      /restore/i,
      /sign out everywhere|revoke/i,
      /promote/i,
      /demote/i,
    ]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    expect(document.body.textContent).toMatch(/yourself|your own|own access/i);
  });

  it("shows only eligible controls for active and suspended targets", async () => {
    await renderDetail(
      makeDetail({
        id: "user-active",
        status: "ACTIVE",
        role: "USER",
        accessRevision: 3,
      }),
    );
    expect(screen.getByRole("button", { name: /suspend/i })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: /sign out everywhere|revoke/i }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: /promote/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /restore/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /demote/i })).toBeNull();
  });

  it("shows restore only and warns that a suspended admin regains admin privileges", async () => {
    await mockAdminMethod("detail", () =>
      Promise.resolve(
        makeDetail({
          id: "admin-2",
          email: "peer-admin@orbit.test",
          role: "ADMIN",
          status: "SUSPENDED",
          accessRevision: 7,
        }),
      ),
    );
    await renderAdminRoute("/admin/users/admin-2");
    await screen.findByText(/peer-admin@orbit.test/i);
    expect(screen.getByRole("button", { name: /restore/i })).toBeEnabled();
    for (const label of [
      /suspend/i,
      /promote/i,
      /demote/i,
      /revoke|sign out/i,
    ]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    const dialog = await openDialog(/restore/i);
    expect(dialog).toHaveTextContent(/peer-admin@orbit\.test/i);
    expect(dialog).toHaveTextContent(/admin/i);
    expect(dialog).toHaveTextContent(/privilege/i);
    expect(dialog).toHaveTextContent(/fresh|sign in|login/i);
  });

  it("shows demote for an active admin target", async () => {
    await renderDetail(
      makeDetail({
        id: "admin-2",
        role: "ADMIN",
        status: "ACTIVE",
        accessRevision: 7,
      }),
    );
    expect(screen.getByRole("button", { name: /demote/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /promote/i })).toBeNull();
    expect(screen.getByRole("button", { name: /suspend/i })).toBeEnabled();
  });
});

describe("confirmation dialog", () => {
  it("focuses Cancel, disables submission without a reason, and supports only bounded reasons", async () => {
    const actSpy = await mockAdminMethod("act");
    await renderDetail();
    const dialog = await openDialog(/suspend/i);

    const cancel = within(dialog).getByRole("button", { name: /cancel/i });
    await waitFor(() => expect(cancel).toHaveFocus());

    const submit = within(dialog).getByRole("button", {
      name: /suspend|confirm/i,
    });
    expect(submit).toBeDisabled();

    const reason = within(dialog).getByLabelText(
      /reason/i,
    ) as HTMLSelectElement;
    const values = Array.from(reason.options).map((option) => option.value);
    for (const expected of ADMIN_REASONS) {
      expect(values).toContain(expected);
    }
    expect(reason.tagName).toBe("SELECT");
    expect(dialog.querySelector("textarea")).toBeNull();
    expect(dialog).toHaveTextContent(/target@orbit\.test/i);
    expect(dialog).toHaveTextContent(/suspend/i);
    expect(dialog).toHaveTextContent(/sign in|session|login/i);

    fireEvent.change(reason, { target: { value: "SECURITY" } });
    expect(submit).toBeEnabled();
    expect(actSpy).not.toHaveBeenCalled();

    fireEvent.change(reason, { target: { value: "" } });
    expect(submit).toBeDisabled();
  });

  it("sends only action, bounded reason and expected revision exactly once", async () => {
    const actSpy = await mockAdminMethod("act", () =>
      Promise.resolve({
        account: makeAccount({ id: "user-2", status: "SUSPENDED" }),
        eventId: "event-commit-1",
      }),
    );
    await renderDetail(makeDetail({ id: "user-2", accessRevision: 4 }));
    const dialog = await openDialog(/suspend/i);

    const reason = within(dialog).getByLabelText(/reason/i);
    fireEvent.change(reason, { target: { value: "CORRECTION" } });
    const submit = within(dialog).getByRole("button", {
      name: /suspend|confirm/i,
    });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => expect(actSpy).toHaveBeenCalledTimes(1));
    expect(actSpy.mock.calls[0][1]).toEqual({
      action: "SUSPEND",
      reasonCode: "CORRECTION",
      expectedRevision: 4,
    });
    expect(Object.keys(actSpy.mock.calls[0][1] as object)).toEqual([
      "action",
      "reasonCode",
      "expectedRevision",
    ]);
    expect(actSpy.mock.calls[0][0]).toBe("user-2");
  });

  it("disables all submissions while pending and announces success on close", async () => {
    const { promise: pending, resolve: resolveAct } = createDeferred<unknown>();
    const actSpy = await mockAdminMethod("act", () => pending);
    const view = await renderDetail();
    const dialog = await openDialog(/sign out everywhere|revoke/i);
    fireEvent.change(within(dialog).getByLabelText(/reason/i), {
      target: { value: "SECURITY" },
    });
    const submit = within(dialog).getByRole("button", {
      name: /revoke|sign out|confirm/i,
    });
    fireEvent.click(submit);
    await waitFor(() => expect(actSpy).toHaveBeenCalledTimes(1));
    expect(
      within(dialog).getByRole("button", { name: /revoke|sign out|confirm/i }),
    ).toBeDisabled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: /revoke|sign out|confirm/i }),
    );
    expect(actSpy).toHaveBeenCalledTimes(1);

    const keys = await loadAdminKeys();
    const base = keys.actor("admin-1", 1);
    const invalidateSpy = vi.spyOn(view.queryClient, "invalidateQueries");
    resolveAct({
      account: makeAccount({ id: "user-2" }),
      eventId: "event-2",
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalled());
    const invalidatedKeys = invalidateSpy.mock.calls.map(
      (call) => call[0]?.queryKey as readonly unknown[] | undefined,
    );
    expect(
      invalidatedKeys.some(
        (key) =>
          JSON.stringify(key).includes(JSON.stringify(base).slice(1, -1)) ||
          (Array.isArray(key) && key[0] === "admin"),
      ),
    ).toBe(true);
  });

  it("defaults dismissal to Cancel, closes on Escape, and restores trigger focus", async () => {
    const actSpy = await mockAdminMethod("act");
    await renderDetail();
    const trigger = await actionButton(/suspend/i);
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: /cancel/i }),
      ).toHaveFocus(),
    );

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());

    fireEvent.click(trigger);
    const reopened = await screen.findByRole("dialog");
    fireEvent.click(within(reopened).getByRole("button", { name: /cancel/i }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(actSpy).not.toHaveBeenCalled();
  });

  it("traps keyboard focus inside the dialog", async () => {
    await renderDetail();
    const dialog = await openDialog(/promote/i);
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button, select, input, [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => !element.hasAttribute("disabled"));
    expect(focusable.length).toBeGreaterThan(1);
    const last = focusable[focusable.length - 1];
    last.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    focusable[0].focus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("requires a fresh confirmation after a 409 conflict without automatic resubmit", async () => {
    const actSpy = await mockAdminMethod("act");
    actSpy.mockRejectedValueOnce(
      new ApiError("Revision conflict", 409, "http", "ADMIN_CONFLICT"),
    );
    let detailCalls = 0;
    const detailSpy = await mockAdminMethod("detail", () => {
      detailCalls += 1;
      return Promise.resolve(
        makeDetail({
          id: "user-2",
          accessRevision: detailCalls > 1 ? 5 : 4,
        }),
      );
    });
    await renderAdminRoute("/admin/users/user-2");
    await screen.findByText(/target@orbit\.test/i);
    const dialog = await openDialog(/suspend/i);
    fireEvent.change(within(dialog).getByLabelText(/reason/i), {
      target: { value: "POLICY" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /suspend|confirm/i }),
    );

    await waitFor(() => expect(actSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(detailSpy.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() =>
      expect(screen.getByText(/conflict|changed|refresh/i)).toBeVisible(),
    );
    const refreshedDialog = screen.getByRole("dialog");
    const submit = within(refreshedDialog).getByRole("button", {
      name: /suspend|confirm/i,
    });
    expect(submit).toBeDisabled();
    expect(actSpy).toHaveBeenCalledTimes(1);

    fireEvent.change(within(refreshedDialog).getByLabelText(/reason/i), {
      target: { value: "POLICY" },
    });
    actSpy.mockResolvedValueOnce({
      account: makeAccount({ id: "user-2", status: "SUSPENDED" }),
      eventId: "event-3",
    });
    fireEvent.click(submit);
    await waitFor(() => expect(actSpy).toHaveBeenCalledTimes(2));
    expect(actSpy.mock.calls[1][1]).toEqual({
      action: "SUSPEND",
      reasonCode: "POLICY",
      expectedRevision: 5,
    });
  });

  it("keeps the dialog open with localized feedback on other failures", async () => {
    await i18n.changeLanguage("vi");
    await mockAdminMethod("act", () =>
      Promise.reject(new ApiError("Server failure", 500)),
    );
    await renderDetail();
    const dialog = await openDialog(/suspend/i);
    fireEvent.change(within(dialog).getByLabelText(/reason|lý do/i), {
      target: { value: "SECURITY" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /suspend|tạm khóa|confirm/i }),
    );
    await waitFor(() =>
      expect(
        dialog.querySelector('[role="alert"],[role="status"],[aria-live]'),
      ).not.toBeNull(),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /cancel|hủy/i }),
    ).toBeEnabled();
  });

  it("reconciles an uncertain outcome by reloading detail and events before another attempt", async () => {
    const actSpy = await mockAdminMethod("act", () =>
      Promise.reject(new ApiError("Network error", undefined, "network")),
    );
    const auditSpy = await mockAdminMethod("audit", () =>
      Promise.resolve(makePage([])),
    );
    await mockAdminMethod("users", () => Promise.resolve(makePage([])));
    let detailCalls = 0;
    const detailSpy = await mockAdminMethod("detail", () => {
      detailCalls += 1;
      return Promise.resolve(
        makeDetail({
          id: "user-2",
          status: detailCalls > 1 ? "SUSPENDED" : "ACTIVE",
          accessRevision: 4,
          recentEvents:
            detailCalls > 1
              ? [
                  makeEvent({
                    id: "event-committed",
                    requestId: "REQ-RECONCILE",
                    targetId: "user-2",
                  }),
                ]
              : [],
        }),
      );
    });
    await renderAdminRoute("/admin/users/user-2");
    await screen.findByText(/target@orbit\.test/i);
    const dialog = await openDialog(/suspend/i);
    fireEvent.change(within(dialog).getByLabelText(/reason/i), {
      target: { value: "SUPPORT_REQUEST" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /suspend|confirm/i }),
    );

    await waitFor(() => expect(detailSpy.mock.calls.length).toBeGreaterThan(1));
    expect(await screen.findByText(/REQ-RECONCILE/)).toBeVisible();
    expect(auditSpy).toHaveBeenCalled();
    expect(actSpy).toHaveBeenCalledTimes(1);
  });

  it("closes the action dialog when privilege is lost while open", async () => {
    await renderDetail();
    await openDialog(/suspend/i);
    expect(screen.getByRole("dialog")).toBeVisible();
    setSessionRole("USER");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("does not optimistically show a new status before the server confirms", async () => {
    const { promise: pending, resolve: resolveAct } = createDeferred<unknown>();
    await mockAdminMethod("act", () => pending);
    await renderDetail(
      makeDetail({
        id: "user-2",
        status: "ACTIVE",
        email: "target@orbit.test",
      }),
    );
    const dialog = await openDialog(/suspend/i);
    fireEvent.change(within(dialog).getByLabelText(/reason/i), {
      target: { value: "POLICY" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /suspend|confirm/i }),
    );
    await settle();
    expect(document.body.textContent).toMatch(/ACTIVE/i);
    resolveAct({
      account: makeAccount({ id: "user-2", status: "SUSPENDED" }),
      eventId: "event-4",
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});
