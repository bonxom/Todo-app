import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Link, Outlet, useMatch, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { AccountFilters, Role, Status } from "@/shared/types/admin";
import { useAccounts } from "./api/adminQueries";

const SEARCH_DEBOUNCE_MS = 300;

const DATE_PARAM_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/;

interface InitialFilters {
  role: Role | "";
  status: Status | "";
  createdFrom: string;
  createdBefore: string;
}

function readInitialFilters(params: URLSearchParams): InitialFilters {
  const roleParam = params.get("role");
  const statusParam = params.get("status");
  const createdFromParam = params.get("createdFrom")?.trim() ?? "";
  const createdBeforeParam = params.get("createdBefore")?.trim() ?? "";
  return {
    role: roleParam === "USER" || roleParam === "ADMIN" ? roleParam : "",
    status:
      statusParam === "ACTIVE" || statusParam === "SUSPENDED"
        ? statusParam
        : "",
    createdFrom: DATE_PARAM_PATTERN.test(createdFromParam)
      ? createdFromParam
      : "",
    createdBefore: DATE_PARAM_PATTERN.test(createdBeforeParam)
      ? createdBeforeParam
      : "",
  };
}

function toIsoFilter(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.includes("T") ? trimmed : `${trimmed}T00:00:00.000Z`;
}

function formatUtcDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().slice(0, 10);
}

export function UsersPage() {
  const { t } = useTranslation("admin");
  const [searchParams] = useSearchParams();
  const [initial] = useState(() => readInitialFilters(searchParams));

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [role, setRole] = useState<Role | "">(initial.role);
  const [status, setStatus] = useState<Status | "">(initial.status);
  const [createdFrom, setCreatedFrom] = useState(initial.createdFrom);
  const [createdBefore, setCreatedBefore] = useState(initial.createdBefore);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    null,
  );

  const detailMatch = useMatch("/admin/users/:id");
  const detailId = detailMatch?.params.id ?? null;

  const rowRefs = useRef(new Map<string, HTMLAnchorElement>());
  const savedScroll = useRef(0);
  const wasDetailOpen = useRef(false);
  const appliedSearchRef = useRef("");
  const skipInitialSearchEffect = useRef(true);

  useEffect(() => {
    if (detailId) {
      wasDetailOpen.current = true;
      return;
    }
    if (!wasDetailOpen.current) return;
    wasDetailOpen.current = false;
    if (savedScroll.current > 0) {
      try {
        window.scrollTo(0, savedScroll.current);
      } catch {
        // Scrolling is best effort in non-browser environments.
      }
    }
    if (selectedAccountId) {
      rowRefs.current.get(selectedAccountId)?.focus();
    }
  }, [detailId, selectedAccountId]);

  const filters = useMemo<AccountFilters>(() => {
    const next: AccountFilters = {};
    const q = appliedSearch.trim();
    if (q) next.q = q;
    if (role) next.role = role;
    if (status) next.status = status;
    const from = toIsoFilter(createdFrom);
    if (from) next.createdFrom = from;
    const before = toIsoFilter(createdBefore);
    if (before) next.createdBefore = before;
    const cursor = cursorStack[cursorStack.length - 1];
    if (cursor) next.cursor = cursor;
    return next;
  }, [appliedSearch, role, status, createdFrom, createdBefore, cursorStack]);

  const list = useAccounts(filters);

  useEffect(() => {
    if (skipInitialSearchEffect.current) {
      skipInitialSearchEffect.current = false;
      return undefined;
    }
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      if (next === appliedSearchRef.current) return;
      appliedSearchRef.current = next;
      setAppliedSearch(next);
      setCursorStack([]);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const accounts = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const hasActiveFilters = Boolean(
    filters.q ||
    filters.role ||
    filters.status ||
    filters.createdFrom ||
    filters.createdBefore,
  );

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const next = searchInput.trim();
    appliedSearchRef.current = next;
    setAppliedSearch(next);
    setCursorStack([]);
  };

  const clearFilters = () => {
    appliedSearchRef.current = "";
    setSearchInput("");
    setAppliedSearch("");
    setRole("");
    setStatus("");
    setCreatedFrom("");
    setCreatedBefore("");
    setCursorStack([]);
  };

  const handleOpenRow = (accountId: string) => {
    setSelectedAccountId(accountId);
    savedScroll.current =
      typeof window !== "undefined" ? window.scrollY || 0 : 0;
  };

  const handlePrevious = () => {
    setCursorStack((previous) => previous.slice(0, -1));
  };

  const handleNext = () => {
    if (!nextCursor) return;
    setCursorStack((previous) => [...previous, nextCursor]);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold text-[var(--v2-ink)]">
          {t("users.title")}
        </h1>
        <p className="text-sm text-[var(--v2-muted)]">{t("users.subtitle")}</p>
      </header>

      <section
        aria-label={t("users.filtersTitle")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex min-w-0 flex-col gap-1 sm:col-span-2 lg:col-span-1">
            <label
              htmlFor="admin-users-search"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("users.search")}
            </label>
            <input
              id="admin-users-search"
              type="search"
              autoComplete="off"
              className="v2-input ui-focus-ring min-w-0"
              placeholder={t("users.searchPlaceholder")}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="admin-users-role"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("users.role")}
            </label>
            <select
              id="admin-users-role"
              className="v2-input ui-focus-ring min-w-0"
              value={role}
              onChange={(event) => {
                setRole(event.target.value as Role | "");
                setCursorStack([]);
              }}
            >
              <option value="">{t("users.allRoles")}</option>
              <option value="USER">{t("users.roles.USER")}</option>
              <option value="ADMIN">{t("users.roles.ADMIN")}</option>
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="admin-users-status"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("users.status")}
            </label>
            <select
              id="admin-users-status"
              className="v2-input ui-focus-ring min-w-0"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as Status | "");
                setCursorStack([]);
              }}
            >
              <option value="">{t("users.allStatuses")}</option>
              <option value="ACTIVE">{t("users.statuses.ACTIVE")}</option>
              <option value="SUSPENDED">{t("users.statuses.SUSPENDED")}</option>
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="admin-users-created-from"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("users.createdFrom")}
            </label>
            <input
              id="admin-users-created-from"
              type="date"
              className="v2-input ui-focus-ring min-w-0"
              value={createdFrom ? createdFrom.slice(0, 10) : ""}
              onChange={(event) => {
                setCreatedFrom(event.target.value);
                setCursorStack([]);
              }}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="admin-users-created-before"
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("users.createdBefore")}
            </label>
            <input
              id="admin-users-created-before"
              type="date"
              className="v2-input ui-focus-ring min-w-0"
              value={createdBefore ? createdBefore.slice(0, 10) : ""}
              onChange={(event) => {
                setCreatedBefore(event.target.value);
                setCursorStack([]);
              }}
            />
          </div>
        </div>
      </section>

      <section
        aria-label={t("users.listTitle")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        {list.isError ? (
          detailId ? null : (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
            >
              <span className="text-sm text-[var(--v2-ink)]">
                {t("users.errorList")}
              </span>
              <button
                type="button"
                className="v2-btn ui-focus-ring"
                onClick={() => {
                  void list.refetch();
                }}
              >
                {t("users.retry")}
              </button>
            </div>
          )
        ) : list.isPending ? (
          <p className="text-sm text-[var(--v2-muted)]">{t("users.loading")}</p>
        ) : accounts.length === 0 ? (
          <div className="flex flex-col items-start gap-3 p-2">
            <p className="text-sm text-[var(--v2-ink)]">
              {hasActiveFilters
                ? t("users.emptyFiltered")
                : t("users.emptySystem")}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="v2-btn ui-focus-ring"
                onClick={clearFilters}
              >
                {t("users.clearFilters")}
              </button>
            )}
          </div>
        ) : (
          <ul className="flex min-w-0 flex-col">
            {accounts.map((account) => (
              <li
                key={account.id}
                className="min-w-0 border-b border-[var(--v2-border)] last:border-b-0"
              >
                <Link
                  to={`/admin/users/${encodeURIComponent(account.id)}`}
                  ref={(node) => {
                    if (node) rowRefs.current.set(account.id, node);
                    else rowRefs.current.delete(account.id);
                  }}
                  onClick={() => handleOpenRow(account.id)}
                  className="ui-focus-ring grid min-h-[44px] min-w-0 grid-cols-1 items-center gap-2 rounded-[var(--v2-radius-control)] px-2 py-3 no-underline hover:bg-[var(--v2-shell-fill)] sm:grid-cols-[minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1.5fr)_auto_auto_auto]"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-semibold text-[var(--v2-ink)]">
                      {account.name}
                    </span>
                    <span className="truncate text-xs text-[var(--v2-muted)]">
                      {account.email}
                    </span>
                  </span>
                  <span className="w-fit rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-ink)]">
                    {t(`users.roles.${account.role}`)}
                  </span>
                  <span
                    className={`w-fit rounded-full border px-2 py-0.5 text-xs font-semibold ${
                      account.status === "ACTIVE"
                        ? "border-[var(--v2-border)] bg-[var(--v2-input-fill)] text-[var(--v2-success)]"
                        : "border-[var(--v2-border)] bg-[var(--v2-input-fill)] text-[var(--v2-warning)]"
                    }`}
                  >
                    {t(`users.statuses.${account.status}`)}
                  </span>
                  <span className="text-xs text-[var(--v2-muted)]">
                    {formatUtcDate(account.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            disabled={cursorStack.length === 0}
            onClick={handlePrevious}
          >
            {t("users.previous")}
          </button>
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            disabled={!nextCursor}
            onClick={handleNext}
          >
            {t("users.next")}
          </button>
        </div>
      </section>

      <Outlet />
    </div>
  );
}

export default UsersPage;
