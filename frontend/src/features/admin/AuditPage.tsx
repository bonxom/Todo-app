import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Action, AuditFilters } from "@/shared/types/admin";
import { useAudit } from "./api/adminQueries";
import { AuditRows } from "./components/AuditRows";

const ACTIONS: Action[] = [
  "SUSPEND",
  "RESTORE",
  "REVOKE_SESSIONS",
  "PROMOTE",
  "DEMOTE",
];

type FilterDraft = {
  actorId: string;
  targetId: string;
  action: Action | "";
  from: string;
  before: string;
};

const EMPTY_FILTERS: FilterDraft = {
  actorId: "",
  targetId: "",
  action: "",
  from: "",
  before: "",
};

function toUtcInstant(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.includes("T") ? trimmed : `${trimmed}T00:00:00.000Z`;
}

export function AuditPage() {
  const { t } = useTranslation("admin");
  const [draft, setDraft] = useState<FilterDraft>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterDraft>(EMPTY_FILTERS);
  const [cursorStack, setCursorStack] = useState<string[]>([]);

  const cursor = cursorStack[cursorStack.length - 1];

  const filters = useMemo<AuditFilters>(() => {
    const next: AuditFilters = {};
    const actorId = applied.actorId.trim();
    if (actorId) next.actorId = actorId;
    const targetId = applied.targetId.trim();
    if (targetId) next.targetId = targetId;
    if (applied.action) next.action = applied.action;
    const from = toUtcInstant(applied.from);
    if (from) next.from = from;
    const before = toUtcInstant(applied.before);
    if (before) next.before = before;
    if (cursor) next.cursor = cursor;
    return next;
  }, [applied, cursor]);

  const auditQuery = useAudit(filters);
  const events = auditQuery.data?.items ?? [];
  const nextCursor = auditQuery.data?.nextCursor ?? null;

  const updateDraft = <K extends keyof FilterDraft>(
    key: K,
    value: FilterDraft[K],
  ) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };

  const applyFilters = () => {
    setApplied({ ...draft });
    setCursorStack([]);
  };

  const resetFilters = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setCursorStack([]);
  };

  const handleNext = () => {
    if (!nextCursor) return;
    setCursorStack((previous) => [...previous, nextCursor]);
  };

  const handlePrevious = () => {
    setCursorStack((previous) => previous.slice(0, -1));
  };

  const fieldClass = "v2-input ui-focus-ring min-w-0";
  const labelClass = "text-xs font-semibold text-[var(--v2-muted)]";

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold text-[var(--v2-ink)]">
          {t("reports.audit.title")}
        </h1>
        <p className="text-sm text-[var(--v2-muted)]">
          {t("reports.audit.subtitle")}
        </p>
      </header>

      <section
        aria-label={t("reports.audit.filtersTitle")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="admin-audit-actor" className={labelClass}>
              {t("reports.audit.actor")}
            </label>
            <input
              id="admin-audit-actor"
              type="text"
              autoComplete="off"
              className={fieldClass}
              placeholder={t("reports.audit.actorPlaceholder")}
              value={draft.actorId}
              onChange={(event) => updateDraft("actorId", event.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="admin-audit-target" className={labelClass}>
              {t("reports.audit.target")}
            </label>
            <input
              id="admin-audit-target"
              type="text"
              autoComplete="off"
              className={fieldClass}
              placeholder={t("reports.audit.targetPlaceholder")}
              value={draft.targetId}
              onChange={(event) => updateDraft("targetId", event.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="admin-audit-action" className={labelClass}>
              {t("reports.audit.action")}
            </label>
            <select
              id="admin-audit-action"
              className={fieldClass}
              value={draft.action}
              onChange={(event) =>
                updateDraft("action", event.target.value as Action | "")
              }
            >
              <option value="">{t("reports.audit.allActions")}</option>
              {ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {t(`reports.actions.${action}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="admin-audit-from" className={labelClass}>
              {t("reports.audit.from")}
            </label>
            <input
              id="admin-audit-from"
              type="date"
              className={fieldClass}
              value={draft.from}
              onChange={(event) => updateDraft("from", event.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="admin-audit-before" className={labelClass}>
              {t("reports.audit.before")}
            </label>
            <input
              id="admin-audit-before"
              type="date"
              className={fieldClass}
              value={draft.before}
              onChange={(event) => updateDraft("before", event.target.value)}
            />
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            onClick={applyFilters}
          >
            {t("reports.audit.apply")}
          </button>
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            onClick={resetFilters}
          >
            {t("reports.audit.reset")}
          </button>
        </div>
      </section>

      <section
        aria-label={t("reports.audit.title")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        {auditQuery.isError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
          >
            <span className="text-sm text-[var(--v2-ink)]">
              {t("reports.audit.error")}
            </span>
            <button
              type="button"
              className="v2-btn ui-focus-ring"
              onClick={() => {
                void auditQuery.refetch();
              }}
            >
              {t("reports.retry")}
            </button>
          </div>
        ) : auditQuery.isPending ? (
          <p className="text-sm text-[var(--v2-muted)]">
            {t("reports.audit.loading")}
          </p>
        ) : events.length === 0 ? (
          <p className="text-sm text-[var(--v2-muted)]">
            {t("reports.audit.empty")}
          </p>
        ) : (
          <AuditRows events={events} />
        )}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            disabled={cursorStack.length === 0}
            onClick={handlePrevious}
          >
            {t("reports.audit.previous")}
          </button>
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            disabled={!nextCursor}
            onClick={handleNext}
          >
            {t("reports.audit.next")}
          </button>
        </div>
      </section>
    </main>
  );
}

export default AuditPage;
