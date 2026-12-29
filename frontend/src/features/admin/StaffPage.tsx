import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Link, useMatch } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ArrowLeft } from "lucide-react";
import { useAdminActor } from "./api/adminQueries";
import {
  STAFF_CAPABILITIES,
  useCanAdmin,
  useCapabilities,
  type StaffCapability,
} from "./api/capabilities";
import {
  isStaffSessionAbort,
  staffErrorCode,
  staffErrorStatus,
  useSetGrants,
  useStaff,
  useStaffDetail,
  useStaffEvents,
  type StaffEvent,
  type StaffEventFilters,
  type StaffGrantsInput,
  type StaffReason,
} from "./api/staff";

const REASONS: StaffReason[] = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
];

const OPERATIONS: StaffEvent["operation"][] = [
  "RECOVERY_BOOTSTRAP",
  "GRANTS_SET",
  "GRANTS_CLEARED",
];

const CAPABILITY_GROUPS: {
  key: string;
  capabilities: readonly StaffCapability[];
}[] = [
  { key: "overview", capabilities: ["overview.read"] },
  {
    key: "accounts",
    capabilities: ["accounts.read", "accounts.manage"],
  },
  { key: "audit", capabilities: ["audit.read"] },
  { key: "usage", capabilities: ["usage.read"] },
  { key: "quotas", capabilities: ["quotas.read", "quotas.manage"] },
  { key: "health", capabilities: ["health.read"] },
  {
    key: "announcements",
    capabilities: ["announcements.read", "announcements.manage"],
  },
  {
    key: "controls",
    capabilities: ["controls.read", "controls.manage"],
  },
  {
    key: "skills",
    capabilities: ["skills.read", "skills.manage"],
  },
  {
    key: "staff",
    capabilities: ["staff.read", "staff.manage"],
  },
  {
    key: "plans",
    capabilities: ["accounts.readPlans", "accounts.managePlans"],
  },
  { key: "support", capabilities: ["support.read"] },
];

const groupedCatalog = CAPABILITY_GROUPS.map((group) => ({
  ...group,
  capabilities: group.capabilities.filter((capability) =>
    (STAFF_CAPABILITIES as readonly string[]).includes(capability),
  ),
}));

const orderedCapabilities = (list: readonly StaffCapability[]) => {
  const held = new Set(list);
  return STAFF_CAPABILITIES.filter((capability) => held.has(capability));
};

type ErrorKind =
  "conflict" | "readOnly" | "forbidden" | "notFound" | "invalid" | "generic";

function errorKindFrom(error: unknown): ErrorKind {
  const status = staffErrorStatus(error);
  const code = staffErrorCode(error);
  if (status === 409) return "conflict";
  if (code === "ADMIN_WRITES_DISABLED" || status === 503) return "readOnly";
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  if (status === 400) return "invalid";
  return "generic";
}

function focusableIn(dialog: HTMLElement | null): HTMLElement[] {
  if (!dialog) return [];
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(
    (node) => node.offsetParent !== null || node === document.activeElement,
  );
}

function capabilityLabel(capability: StaffCapability, t: TFunction): string {
  return t(`staff.capabilities.${capability}`, { defaultValue: capability });
}

function formatUtc(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().replace("T", " ").replace("Z", " UTC");
}

function toIsoBoundary(value: string, end: boolean): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes("T")) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return end ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00.000Z`;
  }
  return undefined;
}

export function StaffPage() {
  const { t } = useTranslation("admin");
  const hasRead = useCanAdmin("staff.read");
  const capabilitiesQuery = useCapabilities();
  const detailMatch = useMatch("/admin/staff/:id");

  if (capabilitiesQuery.isPending) {
    return (
      <div className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
        <p
          role="status"
          aria-live="polite"
          className="m-0 text-sm text-[var(--v2-muted)]"
        >
          {t("staff.loading")}
        </p>
      </div>
    );
  }

  if (!hasRead) {
    return (
      <div className="mx-auto flex w-full max-w-[720px] min-w-0 flex-col gap-3 p-4">
        <section
          role="alert"
          className="v2-glass-panel flex min-w-0 flex-col gap-3 p-5"
        >
          <h1 className="m-0 text-lg font-semibold text-[var(--v2-ink)]">
            {t("staff.noAccess")}
          </h1>
          <Link
            to="/v2/dashboard"
            className="v2-btn ui-focus-ring inline-flex min-h-11 w-fit items-center gap-1.5 [text-decoration:none]"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t("backToOrbit")}</span>
          </Link>
        </section>
      </div>
    );
  }

  const detailId = detailMatch?.params.id ?? null;
  return detailId ? <StaffDetail id={detailId} /> : <StaffList />;
}

function StaffList() {
  const { t } = useTranslation("admin");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [status, setStatus] = useState<"" | "ACTIVE" | "SUSPENDED">("");
  const [cursorStack, setCursorStack] = useState<string[]>([]);

  const filters = useMemo(() => {
    const next: {
      q?: string;
      status?: "ACTIVE" | "SUSPENDED";
      cursor?: string;
      limit?: number;
    } = { limit: 25 };
    const q = appliedSearch.trim();
    if (q) next.q = q;
    if (status) next.status = status;
    const cursor = cursorStack[cursorStack.length - 1];
    if (cursor) next.cursor = cursor;
    return next;
  }, [appliedSearch, status, cursorStack]);

  const listQuery = useStaff(filters);
  const items = listQuery.data?.items ?? [];
  const nextCursor = listQuery.data?.nextCursor ?? null;
  const canManage = useCanAdmin("staff.manage");
  const actor = useAdminActor();
  const writesEnabled = listQuery.data?.writesEnabled === true;
  const readOnly = !writesEnabled || !canManage;
  const statusError = staffErrorStatus(listQuery.error);
  const forbidden = statusError === 403;

  const applySearch = () => {
    setAppliedSearch(searchInput.trim());
    setCursorStack([]);
  };

  const clearFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setStatus("");
    setCursorStack([]);
  };

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold text-[var(--v2-ink)]">
          {t("staff.title")}
        </h1>
        <p className="m-0 text-sm text-[var(--v2-muted)]">
          {t("staff.subtitle")}
        </p>
      </header>

      {!forbidden && readOnly && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--v2-ink)]"
        >
          {t("staff.readOnly")}
        </p>
      )}

      <section
        aria-label={t("staff.filtersTitle")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="admin-staff-search"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("staff.search")}
            </label>
            <input
              id="admin-staff-search"
              type="search"
              className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
              placeholder={t("staff.searchPlaceholder")}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applySearch();
                }
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="admin-staff-status"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("staff.status")}
            </label>
            <select
              id="admin-staff-status"
              className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
              value={status}
              onChange={(event) => {
                const value = event.target.value;
                setStatus(
                  value === "ACTIVE" || value === "SUSPENDED" ? value : "",
                );
                setCursorStack([]);
              }}
            >
              <option value="">{t("staff.allStatuses")}</option>
              <option value="ACTIVE">{t("staff.statuses.ACTIVE")}</option>
              <option value="SUSPENDED">{t("staff.statuses.SUSPENDED")}</option>
            </select>
          </div>
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <button
              type="button"
              className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
              onClick={applySearch}
            >
              {t("staff.searchAction")}
            </button>
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-11"
              onClick={clearFilters}
            >
              {t("staff.clearFilters")}
            </button>
          </div>
        </div>
      </section>

      <section
        aria-label={t("staff.listTitle")}
        className="flex min-w-0 flex-col gap-2"
      >
        {listQuery.isError ? (
          forbidden ? (
            <div
              role="alert"
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
            >
              <span className="min-w-0 text-sm text-[var(--v2-ink)]">
                {t("staff.noAccess")}
              </span>
              <Link
                to="/v2/dashboard"
                className="v2-btn ui-focus-ring inline-flex min-h-11 items-center gap-1.5 [text-decoration:none]"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{t("backToOrbit")}</span>
              </Link>
            </div>
          ) : (
            <div
              role="alert"
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
            >
              <span className="min-w-0 text-sm text-[var(--v2-ink)]">
                {t("staff.error")}
              </span>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                onClick={() => {
                  void listQuery.refetch();
                }}
              >
                {t("staff.retry")}
              </button>
            </div>
          )
        ) : listQuery.isPending ? (
          <p
            role="status"
            aria-live="polite"
            className="m-0 text-sm text-[var(--v2-muted)]"
          >
            {t("staff.loading")}
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 text-sm text-[var(--v2-muted)]">
            {t("staff.empty")}
          </p>
        ) : (
          <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
            {items.map((staff) => (
              <li key={staff.id} className="min-w-0">
                <div className="v2-glass-panel flex min-w-0 flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                  <Link
                    to={`/admin/staff/${encodeURIComponent(staff.id)}`}
                    className="flex min-w-0 flex-1 flex-col gap-2 [text-decoration:none] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="break-words text-sm font-semibold text-[var(--v2-ink)] [overflow-wrap:anywhere]">
                        {staff.name}
                      </span>
                      <span className="break-all text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                        {staff.email}
                      </span>
                      <span className="break-all font-mono text-[11px] text-[var(--v2-muted)]">
                        {staff.id}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="inline-flex rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-ink)]">
                        {t("staff.roleAdmin")}
                      </span>
                      <span
                        className={`inline-flex rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold ${
                          staff.status === "ACTIVE"
                            ? "text-[var(--v2-success)]"
                            : "text-[var(--v2-warning)]"
                        }`}
                      >
                        {t(`staff.statuses.${staff.status}`)}
                      </span>
                      {staff.recovery && (
                        <span className="inline-flex rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-accent)]">
                          {t("staff.recoveryBadge")}
                        </span>
                      )}
                      {staff.id === actor.id && (
                        <span className="inline-flex rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-muted)]">
                          {t("staff.selfBadge")}
                        </span>
                      )}
                      <span className="text-xs text-[var(--v2-muted)]">
                        {t("staff.capabilityCount", {
                          count: staff.capabilities.length,
                        })}
                      </span>
                      <span className="text-xs text-[var(--v2-muted)]">
                        {t("staff.revision", { revision: staff.revision })}
                      </span>
                    </div>
                  </Link>
                  {writesEnabled &&
                    canManage &&
                    staff.id !== actor.id &&
                    !staff.recovery && (
                      <Link
                        to={`/admin/staff/${encodeURIComponent(staff.id)}`}
                        className="v2-btn v2-btn-primary ui-focus-ring inline-flex min-h-11 shrink-0 items-center justify-center [text-decoration:none]"
                      >
                        {t("staff.editButton")}
                      </Link>
                    )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {(cursorStack.length > 0 || nextCursor) && !listQuery.isError && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-11"
              disabled={cursorStack.length === 0}
              onClick={() =>
                setCursorStack((previous) => previous.slice(0, -1))
              }
            >
              {t("staff.previous")}
            </button>
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-11"
              disabled={!nextCursor}
              onClick={() => {
                if (!nextCursor) return;
                setCursorStack((previous) => [...previous, nextCursor]);
              }}
            >
              {t("staff.next")}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}

function StaffDetail({ id }: { id: string }) {
  const { t } = useTranslation("admin");
  const actor = useAdminActor();
  const detailQuery = useStaffDetail(id);
  // The list endpoint is the only response that carries the write-gate header.
  const gateQuery = useStaff({ limit: 1 });
  const canManage = useCanAdmin("staff.manage");
  const capabilitiesQuery = useCapabilities();
  const writeMutation = useSetGrants();

  const [writeBlocked, setWriteBlocked] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selected, setSelected] = useState<Set<StaffCapability>>(new Set());
  const [reason, setReason] = useState<"" | StaffReason>("");
  const [pending, setPending] = useState(false);
  const [dialogError, setDialogError] = useState<ErrorKind | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [draftBaseRevision, setDraftBaseRevision] = useState<number | null>(
    null,
  );
  const [eventCursorStack, setEventCursorStack] = useState<string[]>([]);
  const [eventActor, setEventActor] = useState("");
  const [eventOperation, setEventOperation] = useState<
    "" | StaffEvent["operation"]
  >("");
  const [eventFrom, setEventFrom] = useState("");
  const [eventBefore, setEventBefore] = useState("");

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const editButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const eventFilters = useMemo<StaffEventFilters>(() => {
    const next: StaffEventFilters = { limit: 25 };
    const trimmedActor = eventActor.trim();
    if (trimmedActor) next.actorId = trimmedActor;
    if (eventOperation) next.operation = eventOperation;
    const from = toIsoBoundary(eventFrom, false);
    if (from) next.from = from;
    const before = toIsoBoundary(eventBefore, true);
    if (before) next.before = before;
    const cursor = eventCursorStack[eventCursorStack.length - 1];
    if (cursor) next.cursor = cursor;
    return next;
  }, [eventActor, eventOperation, eventFrom, eventBefore, eventCursorStack]);

  const eventsQuery = useStaffEvents(id, eventFilters);

  const staff = detailQuery.data?.staff ?? null;
  const actorAccess = capabilitiesQuery.data ?? {
    capabilities: [] as StaffCapability[],
    recovery: false,
  };
  const gateLoaded = gateQuery.isSuccess;
  const writesEnabled = gateLoaded && gateQuery.data?.writesEnabled === true;
  const readOnlyReason = writeBlocked
    ? "staff.readOnly"
    : gateLoaded
      ? !writesEnabled
        ? "staff.readOnly"
        : !canManage
          ? "staff.noManage"
          : null
      : gateQuery.isError
        ? "staff.readOnly"
        : null;
  const errorStatus = staffErrorStatus(detailQuery.error);
  const forbidden = errorStatus === 403;
  const notFound = errorStatus === 404;
  const isSelf = staff !== null && staff.id === actor.id;
  const targetProtected = staff !== null && staff.recovery;
  const canEditTarget =
    staff !== null &&
    gateLoaded &&
    readOnlyReason === null &&
    canManage &&
    !isSelf &&
    !targetProtected;

  useEffect(() => {
    if (dialogOpen) {
      cancelRef.current?.focus();
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      if (editButtonRef.current?.isConnected) {
        editButtonRef.current.focus();
      }
    }
  }, [dialogOpen]);

  const closeDialog = useCallback((restoreFocus: boolean) => {
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    setPending(false);
    setDialogError(null);
    setDialogOpen(false);
    setReason("");
    restoreFocusRef.current = restoreFocus;
  }, []);

  const openDialog = () => {
    if (!staff || !canEditTarget) return;
    setWriteBlocked(false);
    setFeedback(null);
    setDialogError(null);
    setSelected(new Set(orderedCapabilities(staff.capabilities)));
    setDraftBaseRevision(staff.revision);
    setReason("");
    setDialogOpen(true);
  };

  const toggleCapability = (capability: StaffCapability) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(capability)) next.delete(capability);
      else next.add(capability);
      return next;
    });
    setDialogError(null);
  };

  const proposed = orderedCapabilities([...selected]);
  const current = staff ? orderedCapabilities(staff.capabilities) : [];
  const added = proposed.filter((capability) => !current.includes(capability));
  const removed = current.filter(
    (capability) => !proposed.includes(capability),
  );
  const changesPending = added.length > 0 || removed.length > 0;

  const canToggleCapability = (capability: StaffCapability): boolean => {
    if (actorAccess.recovery) return true;
    if (!actorAccess.capabilities.includes(capability)) return false;
    // Only recovery admins may grant or revoke staff.manage.
    if (capability === "staff.manage") return false;
    if (staff?.capabilities.includes("staff.manage")) return false;
    return true;
  };

  const submitGrants = async () => {
    if (!staff || pendingRef.current || !reason || !changesPending) return;
    pendingRef.current = true;
    setPending(true);
    setDialogError(null);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const input: StaffGrantsInput = {
      capabilities: proposed,
      expectedRevision: draftBaseRevision ?? staff.revision,
      reasonCode: reason,
    };
    try {
      await writeMutation.mutateAsync({
        id: staff.id,
        input,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      pendingRef.current = false;
      setPending(false);
      setWriteBlocked(false);
      setFeedback(t("staff.saved"));
      closeDialog(true);
    } catch (error) {
      if (!mountedRef.current || isStaffSessionAbort(error)) return;
      pendingRef.current = false;
      setPending(false);
      const kind = errorKindFrom(error);
      if (kind === "conflict") {
        restoreFocusRef.current = false;
        setDialogError("conflict");
        setFeedback(null);
        await Promise.allSettled([
          detailQuery.refetch(),
          eventsQuery.refetch(),
        ]);
        return;
      }
      if (kind === "readOnly") {
        setWriteBlocked(true);
        closeDialog(false);
        setFeedback(t("staff.readOnly"));
        return;
      }
      if (kind === "forbidden") {
        closeDialog(false);
        setFeedback(t("staff.forbidden"));
        await Promise.allSettled([
          capabilitiesQuery.refetch(),
          detailQuery.refetch(),
        ]);
        return;
      }
      if (kind === "notFound") {
        closeDialog(false);
        setFeedback(t("staff.notFoundError"));
        await detailQuery.refetch().catch(() => undefined);
        return;
      }
      setDialogError(kind);
      setFeedback(
        kind === "invalid" ? t("staff.invalid") : t("staff.genericError"),
      );
    }
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      if (pendingRef.current) return;
      closeDialog(true);
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusableIn(dialogRef.current);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !items.includes(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !items.includes(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const events = eventsQuery.data?.items ?? [];
  const nextEventCursor = eventsQuery.data?.nextCursor ?? null;

  if (detailQuery.isPending && !staff) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
        <p
          role="status"
          aria-live="polite"
          className="m-0 text-sm text-[var(--v2-muted)]"
        >
          {t("staff.detailLoading")}
        </p>
      </main>
    );
  }

  if (forbidden) {
    return (
      <main className="mx-auto flex w-full max-w-[720px] min-w-0 flex-col gap-3 p-4">
        <section
          role="alert"
          className="v2-glass-panel flex min-w-0 flex-col gap-3 p-5"
        >
          <p className="m-0 text-sm text-[var(--v2-ink)]">
            {t("staff.noAccess")}
          </p>
          <Link
            to="/v2/dashboard"
            className="v2-btn ui-focus-ring inline-flex min-h-11 w-fit items-center gap-1.5 [text-decoration:none]"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t("backToOrbit")}</span>
          </Link>
        </section>
      </main>
    );
  }

  if (notFound || (!detailQuery.isPending && !staff)) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
        <Link
          to="/admin/staff"
          className="v2-btn ui-focus-ring inline-flex min-h-11 w-fit items-center gap-1.5 [text-decoration:none]"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>{t("staff.backToList")}</span>
        </Link>
        <p
          role="alert"
          className="m-0 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 text-sm text-[var(--v2-ink)]"
        >
          {t("staff.notFound")}
        </p>
      </main>
    );
  }

  if (detailQuery.isError && !staff) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
        <Link
          to="/admin/staff"
          className="v2-btn ui-focus-ring inline-flex min-h-11 w-fit items-center gap-1.5 [text-decoration:none]"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>{t("staff.backToList")}</span>
        </Link>
        <div
          role="alert"
          className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
        >
          <span className="text-sm text-[var(--v2-ink)]">
            {t("staff.detailError")}
          </span>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11"
            onClick={() => {
              void detailQuery.refetch();
            }}
          >
            {t("staff.retry")}
          </button>
        </div>
      </main>
    );
  }

  if (!staff) return null;

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Link
          to="/admin/staff"
          className="v2-btn ui-focus-ring inline-flex min-h-11 items-center gap-1.5 [text-decoration:none]"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>{t("staff.backToList")}</span>
        </Link>
      </div>

      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 break-words text-xl font-semibold text-[var(--v2-ink)]">
          {t("staff.title")}
        </h1>
        <p className="m-0 break-words text-sm text-[var(--v2-muted)]">
          {t("staff.detailSubtitle")}
        </p>
      </header>

      {readOnlyReason && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--v2-ink)]"
        >
          {t(readOnlyReason)}
        </p>
      )}

      {feedback && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--v2-ink)]"
        >
          {feedback}
        </p>
      )}

      <section className="v2-glass-panel flex min-w-0 flex-col gap-3 p-4">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="m-0 break-words text-lg font-semibold text-[var(--v2-ink)]">
              {staff.name}
            </h2>
            <p className="m-0 break-all text-sm text-[var(--v2-muted)] [overflow-wrap:anywhere]">
              {staff.email}
            </p>
            <p className="m-0 break-all font-mono text-xs text-[var(--v2-muted)]">
              {staff.id}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-ink)]">
              {t("staff.roleAdmin")}
            </span>
            <span
              className={`inline-flex rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold ${
                staff.status === "ACTIVE"
                  ? "text-[var(--v2-success)]"
                  : "text-[var(--v2-warning)]"
              }`}
            >
              {t(`staff.statuses.${staff.status}`)}
            </span>
            {staff.recovery && (
              <span className="inline-flex rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-accent)]">
                {t("staff.recoveryBadge")}
              </span>
            )}
            {isSelf && (
              <span className="inline-flex rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-muted)]">
                {t("staff.selfBadge")}
              </span>
            )}
          </div>
        </div>

        <dl className="m-0 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs font-semibold text-[var(--v2-muted)]">
              {t("staff.revisionLabel")}
            </dt>
            <dd className="m-0 text-sm text-[var(--v2-ink)]">
              {t("staff.revision", { revision: staff.revision })}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs font-semibold text-[var(--v2-muted)]">
              {t("staff.capabilityCountLabel")}
            </dt>
            <dd className="m-0 text-sm text-[var(--v2-ink)]">
              {t("staff.capabilityCount", {
                count: staff.capabilities.length,
              })}
            </dd>
          </div>
        </dl>

        {isSelf && (
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("staff.selfNotice")}
          </p>
        )}
        {targetProtected && (
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("staff.recoveryNotice")}
          </p>
        )}
        {staff.status === "SUSPENDED" && (
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("staff.suspendedNotice")}
          </p>
        )}

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {canEditTarget && (
            <button
              type="button"
              ref={editButtonRef}
              className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
              onClick={openDialog}
            >
              {t("staff.editButton")}
            </button>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold text-[var(--v2-ink)]">
            {t("staff.grantedTitle")}
          </h3>
          {staff.recovery ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("staff.recoveryAll")}
            </p>
          ) : staff.capabilities.length === 0 ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("staff.noCapabilities")}
            </p>
          ) : (
            <ul className="m-0 flex min-w-0 list-none flex-wrap gap-2 p-0">
              {orderedCapabilities(staff.capabilities).map((capability) => (
                <li key={capability} className="min-w-0">
                  <span className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2.5 py-1 text-xs text-[var(--v2-ink)]">
                    <span className="break-all font-mono">{capability}</span>
                    <span className="break-words text-[var(--v2-muted)]">
                      {capabilityLabel(capability, t)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4">
        <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
          {t("staff.historyTitle")}
        </h2>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="staff-event-actor"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("staff.history.actorId")}
            </label>
            <input
              id="staff-event-actor"
              className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
              value={eventActor}
              onChange={(event) => {
                setEventActor(event.target.value);
                setEventCursorStack([]);
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="staff-event-operation"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("staff.history.operationLabel")}
            </label>
            <select
              id="staff-event-operation"
              className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
              value={eventOperation}
              onChange={(event) => {
                const value = event.target.value;
                setEventOperation(
                  OPERATIONS.includes(value as StaffEvent["operation"])
                    ? (value as StaffEvent["operation"])
                    : "",
                );
                setEventCursorStack([]);
              }}
            >
              <option value="">{t("staff.history.allOperations")}</option>
              {OPERATIONS.map((operation) => (
                <option key={operation} value={operation}>
                  {t(`staff.operations.${operation}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="staff-event-from"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("staff.history.from")}
            </label>
            <input
              id="staff-event-from"
              className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
              placeholder="2026-01-01"
              value={eventFrom}
              onChange={(event) => {
                setEventFrom(event.target.value);
                setEventCursorStack([]);
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="staff-event-before"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("staff.history.before")}
            </label>
            <input
              id="staff-event-before"
              className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
              placeholder="2026-12-31"
              value={eventBefore}
              onChange={(event) => {
                setEventBefore(event.target.value);
                setEventCursorStack([]);
              }}
            />
          </div>
        </div>

        {eventsQuery.isError ? (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <span role="alert" className="text-sm text-[var(--v2-ink)]">
              {t("staff.historyError")}
            </span>
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-11"
              onClick={() => {
                void eventsQuery.refetch();
              }}
            >
              {t("staff.retry")}
            </button>
          </div>
        ) : eventsQuery.isPending ? (
          <p
            role="status"
            aria-live="polite"
            className="m-0 text-sm text-[var(--v2-muted)]"
          >
            {t("staff.historyLoading")}
          </p>
        ) : events.length === 0 ? (
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("staff.historyEmpty")}
          </p>
        ) : (
          <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
            {events.map((event) => (
              <li
                key={event.id}
                className="flex min-w-0 flex-col gap-1.5 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--v2-ink)]">
                    {t(`staff.operations.${event.operation}`)}
                  </span>
                  {event.reasonCode && (
                    <span className="inline-flex rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-xs text-[var(--v2-muted)]">
                      {t(`staff.reasons.${event.reasonCode}`)}
                    </span>
                  )}
                  <time
                    dateTime={event.occurredAt}
                    className="text-xs text-[var(--v2-muted)]"
                  >
                    {formatUtc(event.occurredAt)}
                  </time>
                </div>
                <dl className="m-0 grid min-w-0 grid-cols-1 gap-1 text-xs sm:grid-cols-2">
                  <div className="flex min-w-0 flex-wrap gap-1">
                    <dt className="font-semibold text-[var(--v2-muted)]">
                      {t("staff.history.actorId")}:
                    </dt>
                    <dd className="m-0 break-all font-mono text-[var(--v2-ink)]">
                      {event.actorId}
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-1">
                    <dt className="font-semibold text-[var(--v2-muted)]">
                      {t("staff.history.targetId")}:
                    </dt>
                    <dd className="m-0 break-all font-mono text-[var(--v2-ink)]">
                      {event.targetId}
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-1 sm:col-span-2">
                    <dt className="font-semibold text-[var(--v2-muted)]">
                      {t("staff.history.requestId")}:
                    </dt>
                    <dd className="m-0 break-all font-mono text-[var(--v2-ink)]">
                      {event.requestId}
                    </dd>
                  </div>
                </dl>
                <EventCapabilityDiff event={event} />
                <p className="m-0 text-xs text-[var(--v2-muted)]">
                  {t("staff.history.revisionShift", {
                    before: event.beforeRevision,
                    after: event.afterRevision,
                  })}
                </p>
              </li>
            ))}
          </ul>
        )}

        {(eventCursorStack.length > 0 || nextEventCursor) &&
          !eventsQuery.isError && (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                disabled={eventCursorStack.length === 0}
                onClick={() =>
                  setEventCursorStack((previous) => previous.slice(0, -1))
                }
              >
                {t("staff.previous")}
              </button>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                disabled={!nextEventCursor}
                onClick={() => {
                  if (!nextEventCursor) return;
                  setEventCursorStack((previous) => [
                    ...previous,
                    nextEventCursor,
                  ]);
                }}
              >
                {t("staff.next")}
              </button>
            </div>
          )}
      </section>

      {dialogOpen && (
        <div
          className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
          onClick={(event) => {
            if (event.target === event.currentTarget && !pendingRef.current) {
              closeDialog(true);
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-edit-title"
            onKeyDown={handleDialogKeyDown}
            className="max-h-[min(92dvh,760px)] w-full max-w-[640px] min-w-0 overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none sm:p-5"
          >
            <h2
              id="staff-edit-title"
              className="m-0 mb-2 break-words text-lg font-semibold tracking-tight"
            >
              {t("staff.dialog.title")}
            </h2>
            <p className="m-0 mb-3 break-words text-sm text-[var(--v2-muted)]">
              {t("staff.dialog.target", {
                email: staff.email,
                id: staff.id,
              })}
            </p>
            <p className="m-0 mb-3 break-words text-sm text-[var(--v2-ink)]">
              {t("staff.dialog.consequence")}
            </p>
            <p className="m-0 mb-3 break-words text-xs text-[var(--v2-muted)]">
              {t("staff.dialog.revisionNote", {
                revision: draftBaseRevision ?? staff.revision,
              })}
            </p>

            <div className="mb-3 flex min-w-0 flex-col gap-1">
              <label
                htmlFor="staff-reason"
                className="text-xs font-semibold text-[var(--v2-muted)]"
              >
                {t("staff.reasonLabel")}
              </label>
              <select
                id="staff-reason"
                className="v2-input ui-focus-ring min-h-11 w-full min-w-0"
                value={reason}
                disabled={pending}
                onChange={(event) => {
                  const value = event.target.value;
                  setReason(
                    REASONS.includes(value as StaffReason)
                      ? (value as StaffReason)
                      : "",
                  );
                }}
              >
                <option value="">{t("staff.reasonPlaceholder")}</option>
                {REASONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`staff.reasons.${value}`)}
                  </option>
                ))}
              </select>
            </div>

            <fieldset className="m-0 mb-3 flex min-w-0 flex-col gap-3 border-0 p-0">
              <legend className="mb-1 p-0 text-sm font-semibold text-[var(--v2-ink)]">
                {t("staff.dialog.capabilitiesTitle")}
              </legend>
              {groupedCatalog.map((group) => (
                <div
                  key={group.key}
                  className="flex min-w-0 flex-col gap-1 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2.5"
                >
                  <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--v2-muted)]">
                    {t(`staff.groups.${group.key}`)}
                  </p>
                  {group.capabilities.map((capability) => {
                    const checked = selected.has(capability);
                    const allowed = canToggleCapability(capability);
                    const willAdd =
                      checked && !staff.capabilities.includes(capability);
                    const willRemove =
                      !checked && staff.capabilities.includes(capability);
                    return (
                      <label
                        key={capability}
                        className={`flex min-h-11 min-w-0 items-center gap-2 rounded-[var(--v2-radius-control)] px-1 text-sm ${
                          allowed
                            ? "cursor-pointer text-[var(--v2-ink)]"
                            : "cursor-not-allowed text-[var(--v2-muted)] opacity-70"
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="h-5 w-5 shrink-0"
                          checked={checked}
                          disabled={pending || !allowed}
                          onChange={() => toggleCapability(capability)}
                        />
                        <span className="min-w-0 flex-1 break-all font-mono text-xs">
                          {capability}
                        </span>
                        <span className="min-w-0 break-words text-sm">
                          {capabilityLabel(capability, t)}
                        </span>
                        {willAdd && (
                          <span className="shrink-0 rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--v2-success)]">
                            {t("staff.dialog.added")}
                          </span>
                        )}
                        {willRemove && (
                          <span className="shrink-0 rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--v2-warning)]">
                            {t("staff.dialog.removed")}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              ))}
            </fieldset>

            <section
              aria-label={t("staff.dialog.diffTitle")}
              className="mb-3 flex min-w-0 flex-col gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
            >
              <h3 className="m-0 text-sm font-semibold text-[var(--v2-ink)]">
                {t("staff.dialog.diffTitle")}
              </h3>
              {!changesPending ? (
                <p className="m-0 text-sm text-[var(--v2-muted)]">
                  {t("staff.dialog.noChanges")}
                </p>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
                      {t("staff.dialog.added")}
                    </p>
                    {added.length === 0 ? (
                      <p className="m-0 text-sm text-[var(--v2-muted)]">
                        {t("staff.dialog.none")}
                      </p>
                    ) : (
                      <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
                        {added.map((capability) => (
                          <li
                            key={capability}
                            className="break-all rounded-full border border-[var(--v2-border)] px-2 py-0.5 font-mono text-xs text-[var(--v2-success)]"
                          >
                            + {capability}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
                      {t("staff.dialog.removed")}
                    </p>
                    {removed.length === 0 ? (
                      <p className="m-0 text-sm text-[var(--v2-muted)]">
                        {t("staff.dialog.none")}
                      </p>
                    ) : (
                      <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
                        {removed.map((capability) => (
                          <li
                            key={capability}
                            className="break-all rounded-full border border-[var(--v2-border)] px-2 py-0.5 font-mono text-xs text-[var(--v2-warning)]"
                          >
                            − {capability}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
                      {t("staff.dialog.postState", {
                        count: proposed.length,
                      })}
                    </p>
                    {proposed.length === 0 ? (
                      <p className="m-0 text-sm text-[var(--v2-muted)]">
                        {t("staff.dialog.none")}
                      </p>
                    ) : (
                      <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
                        {proposed.map((capability) => (
                          <li
                            key={capability}
                            className="break-all rounded-full border border-[var(--v2-border)] px-2 py-0.5 font-mono text-xs text-[var(--v2-ink)]"
                          >
                            {capability}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </section>

            {dialogError && (
              <div
                role="alert"
                className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
              >
                <p className="m-0 min-w-0 text-sm text-[var(--color-danger)]">
                  {t(
                    dialogError === "conflict"
                      ? "staff.conflict"
                      : dialogError === "invalid"
                        ? "staff.invalid"
                        : dialogError === "forbidden"
                          ? "staff.forbidden"
                          : dialogError === "notFound"
                            ? "staff.notFoundError"
                            : "staff.genericError",
                  )}
                </p>
                {dialogError === "conflict" && (
                  <button
                    type="button"
                    className="v2-btn ui-focus-ring min-h-11"
                    disabled={pending}
                    onClick={() => {
                      closeDialog(true);
                    }}
                  >
                    {t("staff.reloadReview")}
                  </button>
                )}
              </div>
            )}

            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                ref={cancelRef}
                className="v2-btn ui-focus-ring min-h-11"
                disabled={pending}
                onClick={() => closeDialog(true)}
              >
                {t("staff.cancel")}
              </button>
              <button
                type="button"
                className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
                disabled={
                  pending ||
                  !reason ||
                  !changesPending ||
                  dialogError === "conflict"
                }
                onClick={() => {
                  void submitGrants();
                }}
              >
                {pending ? t("staff.saving") : t("staff.save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function EventCapabilityDiff({ event }: { event: StaffEvent }) {
  const { t } = useTranslation("admin");
  const before = orderedCapabilities(event.beforeCapabilities);
  const after = orderedCapabilities(event.afterCapabilities);
  const added = after.filter((capability) => !before.includes(capability));
  const removed = before.filter((capability) => !after.includes(capability));
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs text-[var(--v2-ink)]">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span className="font-semibold text-[var(--v2-muted)]">
          {t("staff.history.beforeCapabilities")}:
        </span>
        {before.length === 0 ? (
          <span className="text-[var(--v2-muted)]">
            {t("staff.dialog.none")}
          </span>
        ) : (
          before.map((capability) => (
            <span
              key={`before-${capability}`}
              className={`break-all rounded-full border border-[var(--v2-border)] px-2 py-0.5 font-mono ${
                removed.includes(capability)
                  ? "text-[var(--v2-warning)]"
                  : "text-[var(--v2-ink)]"
              }`}
            >
              {capability}
            </span>
          ))
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span className="font-semibold text-[var(--v2-muted)]">
          {t("staff.history.afterCapabilities")}:
        </span>
        {after.length === 0 ? (
          <span className="text-[var(--v2-muted)]">
            {t("staff.dialog.none")}
          </span>
        ) : (
          after.map((capability) => (
            <span
              key={`after-${capability}`}
              className={`break-all rounded-full border border-[var(--v2-border)] px-2 py-0.5 font-mono ${
                added.includes(capability)
                  ? "text-[var(--v2-success)]"
                  : "text-[var(--v2-ink)]"
              }`}
            >
              {capability}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
