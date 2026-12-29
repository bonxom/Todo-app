import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { QuotaDialog } from "./components/QuotaDialog";
import { useAdminActor } from "./api/adminQueries";
import { useCanAdmin } from "./api/capabilities";
import {
  useUsageReport,
  type UsageFilters,
  type UsageFeature,
  type UsageGroupBy,
  type UsageMetrics,
} from "./api/usage";

const DAY_MS = 86_400_000;

const FEATURES: UsageFeature[] = ["agent", "vision", "chat", "generate_tasks"];
const GROUPINGS: UsageGroupBy[] = ["owner", "model", "feature"];

interface FilterDraft {
  from: string;
  before: string;
  ownerId: string;
  feature: UsageFeature | "";
  model: string;
  groupBy: UsageGroupBy;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultDraft(): FilterDraft {
  const now = new Date();
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return {
    from: isoDate(new Date(todayUtc - 6 * DAY_MS)),
    before: isoDate(new Date(todayUtc + DAY_MS)),
    ownerId: "",
    feature: "",
    model: "",
    groupBy: "owner",
  };
}

function toUtcIso(value: string): string | undefined {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
  const date = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

function isValidRange(draft: FilterDraft): boolean {
  const from = toUtcIso(draft.from);
  const before = toUtcIso(draft.before);
  if (!from || !before) return false;
  const start = Date.parse(from);
  const end = Date.parse(before);
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start < end &&
    end - start <= 90 * DAY_MS
  );
}

function formatMicroUsd(microUsd: number): string {
  const whole = Math.floor(microUsd / 1_000_000);
  const fraction = microUsd % 1_000_000;
  return `$${whole}.${String(fraction).padStart(6, "0")}`;
}

function MetricSummary({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-input-fill)] p-3">
      <dt className="text-xs font-semibold text-[var(--v2-muted)]">{label}</dt>
      <dd className="m-0 break-words text-lg font-semibold text-[var(--v2-ink)]">
        {children}
      </dd>
    </div>
  );
}

export function UsagePage() {
  const actor = useAdminActor();
  const canReadUsage = useCanAdmin("usage.read");
  if (!canReadUsage) return null;
  return <UsagePageContent key={`${actor.id}:${actor.revision}`} />;
}

function UsagePageContent() {
  const { t } = useTranslation("admin");
  const canReadQuota = useCanAdmin("quotas.read");
  const canManageQuota = useCanAdmin("quotas.manage");
  const fieldPrefix = useId();
  const fieldId = (name: string) => `${fieldPrefix}-${name}`;
  const [draft, setDraft] = useState<FilterDraft>(() => defaultDraft());
  const [applied, setApplied] = useState<FilterDraft>(() => defaultDraft());
  const [rangeError, setRangeError] = useState(false);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [quotaOwner, setQuotaOwner] = useState<string | null>(null);
  const [savedEffective, setSavedEffective] = useState<Record<string, number>>(
    {},
  );
  const quotaTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (quotaOwner !== null) return;
    const trigger = quotaTriggerRef.current;
    quotaTriggerRef.current = null;
    if (trigger?.isConnected) trigger.focus();
  }, [quotaOwner]);

  const cursor = cursorStack[cursorStack.length - 1];

  const filters = useMemo<UsageFilters>(() => {
    const next: UsageFilters = { groupBy: applied.groupBy };
    const ownerId = applied.ownerId.trim();
    if (ownerId) next.ownerId = ownerId;
    const model = applied.model.trim();
    if (model) next.model = model;
    if (applied.feature) next.feature = applied.feature;
    const from = toUtcIso(applied.from);
    if (from) next.from = from;
    const before = toUtcIso(applied.before);
    if (before) next.before = before;
    if (cursor) next.cursor = cursor;
    return next;
  }, [applied, cursor]);

  const reportQuery = useUsageReport(filters);
  const data = reportQuery.data;
  const rows = data?.rows ?? [];
  const days = data?.days ?? [];
  const hasPage = Boolean(data);

  const updateDraft = <K extends keyof FilterDraft>(
    key: K,
    value: FilterDraft[K],
  ) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };

  const applyFilters = () => {
    if (!isValidRange(draft)) {
      setRangeError(true);
      return;
    }
    setRangeError(false);
    setApplied({ ...draft });
    setCursorStack([]);
  };

  const resetFilters = () => {
    const defaults = defaultDraft();
    setRangeError(false);
    setDraft(defaults);
    setApplied(defaults);
    setCursorStack([]);
  };

  const openQuota = (ownerId: string, trigger: HTMLElement) => {
    if (!canReadQuota) return;
    quotaTriggerRef.current = trigger;
    setQuotaOwner(ownerId);
  };

  const closeQuota = useCallback(() => {
    setQuotaOwner(null);
  }, []);

  const handlePolicySaved = useCallback(
    (ownerId: string, effectiveDailyLimit: number) => {
      setSavedEffective((previous) => ({
        ...previous,
        [ownerId]: effectiveDailyLimit,
      }));
    },
    [],
  );

  const costLabel = (microUsd: number | null): string =>
    microUsd === null ? t("usage.metrics.unknown") : formatMicroUsd(microUsd);

  const renderCost = (metrics: UsageMetrics): ReactNode => (
    <span className="flex flex-col gap-0.5">
      <span>{costLabel(metrics.estimatedCost.microUsd)}</span>
      {metrics.estimatedCost.unknownAttempts > 0 && (
        <span className="text-xs font-normal text-[var(--v2-muted)]">
          {t("usage.metrics.unknownAttempts", {
            value: metrics.estimatedCost.unknownAttempts,
          })}
        </span>
      )}
    </span>
  );

  const renderTokens = (tokens: { known: number; unknown: number }) => (
    <span className="flex flex-col gap-0.5">
      <span>{tokens.known}</span>
      <span className="text-xs font-normal text-[var(--v2-muted)]">
        {t("usage.metrics.unknownCount", { value: tokens.unknown })}
      </span>
    </span>
  );

  const renderLatency = (value: number | null) =>
    value === null
      ? t("usage.metrics.unknown")
      : t("usage.metrics.milliseconds", { value });

  const renderMetricCells = (metrics: UsageMetrics): ReactNode => (
    <>
      <td className="whitespace-nowrap px-2 py-2">{metrics.operations}</td>
      <td className="whitespace-nowrap px-2 py-2">{metrics.attempts}</td>
      <td className="whitespace-nowrap px-2 py-2">
        {metrics.outcomes.success}
      </td>
      <td className="whitespace-nowrap px-2 py-2">{metrics.outcomes.error}</td>
      <td className="whitespace-nowrap px-2 py-2">
        {metrics.outcomes.cancelled}
      </td>
      <td className="whitespace-nowrap px-2 py-2">
        {metrics.outcomes.pending}
      </td>
      <td className="whitespace-nowrap px-2 py-2">
        {metrics.outcomes.unknown}
      </td>
      <td className="px-2 py-2">{renderTokens(metrics.inputTokens)}</td>
      <td className="px-2 py-2">{renderTokens(metrics.outputTokens)}</td>
      <td className="whitespace-nowrap px-2 py-2">
        {renderLatency(metrics.latency.averageMs)}
      </td>
      <td className="whitespace-nowrap px-2 py-2">
        {renderLatency(metrics.latency.maxMs)}
      </td>
      <td className="whitespace-nowrap px-2 py-2">{renderCost(metrics)}</td>
    </>
  );

  const metricHeaders = (
    <>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.operations")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.attempts")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.success")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.failed")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.cancelled")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.pending")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.unknown")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.inputTokens")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.outputTokens")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.averageLatency")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.maxLatency")}
      </th>
      <th className="whitespace-nowrap px-2 py-2 font-semibold" scope="col">
        {t("usage.columns.estimatedCost")}
      </th>
    </>
  );

  const totals = data?.totals;
  const showQuotaColumn = data?.groupBy === "owner" && canReadQuota;
  const lookupOwnerId = draft.ownerId.trim();
  const canLookupQuota = canReadQuota && /^[0-9a-f]{24}$/i.test(lookupOwnerId);
  const isEmpty =
    data !== undefined && data.totals.attempts === 0 && data.rows.length === 0;

  const labelClass = "text-xs font-semibold text-[var(--v2-muted)]";
  const fieldClass = "v2-input ui-focus-ring min-h-[44px] min-w-0 w-full";

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold text-[var(--v2-ink)]">
          {t("usage.title")}
        </h1>
        <p className="m-0 text-sm text-[var(--v2-muted)]">
          {t("usage.subtitle")}
        </p>
      </header>

      <section
        aria-label={t("usage.filtersTitle")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex min-w-0 flex-col gap-1 sm:col-span-2 lg:col-span-1">
            <label htmlFor={fieldId("owner")} className={labelClass}>
              {t("usage.owner")}
            </label>
            <input
              id={fieldId("owner")}
              type="text"
              autoComplete="off"
              spellCheck={false}
              className={fieldClass}
              placeholder={t("usage.ownerPlaceholder")}
              value={draft.ownerId}
              onChange={(event) => updateDraft("ownerId", event.target.value)}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={fieldId("model")} className={labelClass}>
              {t("usage.model")}
            </label>
            <input
              id={fieldId("model")}
              type="text"
              autoComplete="off"
              spellCheck={false}
              className={fieldClass}
              placeholder={t("usage.modelPlaceholder")}
              value={draft.model}
              onChange={(event) => updateDraft("model", event.target.value)}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={fieldId("feature")} className={labelClass}>
              {t("usage.feature")}
            </label>
            <select
              id={fieldId("feature")}
              className={`${fieldClass} v2-select`}
              value={draft.feature}
              onChange={(event) =>
                updateDraft("feature", event.target.value as UsageFeature | "")
              }
            >
              <option value="">{t("usage.allFeatures")}</option>
              {FEATURES.map((feature) => (
                <option key={feature} value={feature}>
                  {t(`usage.features.${feature}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={fieldId("group-by")} className={labelClass}>
              {t("usage.groupBy")}
            </label>
            <select
              id={fieldId("group-by")}
              className={`${fieldClass} v2-select`}
              value={draft.groupBy}
              onChange={(event) =>
                updateDraft("groupBy", event.target.value as UsageGroupBy)
              }
            >
              {GROUPINGS.map((grouping) => (
                <option key={grouping} value={grouping}>
                  {t(`usage.groupings.${grouping}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={fieldId("from")} className={labelClass}>
              {t("usage.from")}
            </label>
            <input
              id={fieldId("from")}
              type="date"
              className={fieldClass}
              value={draft.from}
              onChange={(event) => updateDraft("from", event.target.value)}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={fieldId("before")} className={labelClass}>
              {t("usage.before")}
            </label>
            <input
              id={fieldId("before")}
              type="date"
              className={fieldClass}
              value={draft.before}
              onChange={(event) => updateDraft("before", event.target.value)}
            />
          </div>
        </div>

        {rangeError && (
          <p role="alert" className="m-0 text-sm text-[var(--color-danger)]">
            {t("usage.rangeError")}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="v2-btn v2-btn-primary ui-focus-ring min-h-[44px]"
            onClick={applyFilters}
          >
            {t("usage.apply")}
          </button>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-[44px]"
            onClick={resetFilters}
          >
            {t("usage.reset")}
          </button>
          {canReadQuota && (
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-[44px]"
              disabled={!canLookupQuota}
              onClick={(event) => openQuota(lookupOwnerId, event.currentTarget)}
            >
              {t("usage.quota.lookup")}
            </button>
          )}
        </div>
      </section>

      {reportQuery.isError && (
        <div
          role="alert"
          className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
        >
          <span className="text-sm text-[var(--v2-ink)]">
            {t("usage.error")}
          </span>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-[44px]"
            onClick={() => {
              void reportQuery.refetch();
            }}
          >
            {t("usage.retry")}
          </button>
        </div>
      )}

      {reportQuery.isPending && !data ? (
        <p role="status" className="m-0 text-sm text-[var(--v2-muted)]">
          {t("usage.loading")}
        </p>
      ) : data && totals ? (
        <>
          {isEmpty && (
            <p className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 text-sm text-[var(--v2-ink)]">
              {t("usage.empty")}
            </p>
          )}

          <section
            aria-label={t("usage.totalsTitle")}
            className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
          >
            <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
              {t("usage.totalsTitle")}
            </h2>
            <p className="m-0 text-xs text-[var(--v2-muted)]">
              {t("usage.overlapNote")}
            </p>
            <dl className="m-0 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetricSummary label={t("usage.metrics.operations")}>
                {totals.operations}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.attempts")}>
                {totals.attempts}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.success")}>
                {totals.outcomes.success}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.failed")}>
                {totals.outcomes.error}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.cancelled")}>
                {totals.outcomes.cancelled}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.pending")}>
                {totals.outcomes.pending}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.unknown")}>
                {totals.outcomes.unknown}
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.inputTokens")}>
                <span>{totals.inputTokens.known}</span>
                <span className="ml-2 text-xs font-normal text-[var(--v2-muted)]">
                  {t("usage.metrics.unknownCount", {
                    value: totals.inputTokens.unknown,
                  })}
                </span>
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.outputTokens")}>
                <span>{totals.outputTokens.known}</span>
                <span className="ml-2 text-xs font-normal text-[var(--v2-muted)]">
                  {t("usage.metrics.unknownCount", {
                    value: totals.outputTokens.unknown,
                  })}
                </span>
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.latency")}>
                <span className="flex flex-col gap-1">
                  <span className="text-sm font-medium">
                    {t("usage.metrics.average")}:{" "}
                    {renderLatency(totals.latency.averageMs)}
                  </span>
                  <span className="text-sm font-medium">
                    {t("usage.metrics.max")}:{" "}
                    {renderLatency(totals.latency.maxMs)}
                  </span>
                </span>
              </MetricSummary>
              <MetricSummary label={t("usage.metrics.estimatedCost")}>
                <span className="flex flex-col gap-1">
                  <span>{costLabel(totals.estimatedCost.microUsd)}</span>
                  <span className="text-xs font-normal text-[var(--v2-muted)]">
                    {t("usage.metrics.estimatedNote")}
                  </span>
                  {totals.estimatedCost.unknownAttempts > 0 && (
                    <span className="text-xs font-normal text-[var(--v2-muted)]">
                      {t("usage.metrics.unknownAttempts", {
                        value: totals.estimatedCost.unknownAttempts,
                      })}
                    </span>
                  )}
                </span>
              </MetricSummary>
            </dl>
          </section>

          {days.length > 0 && (
            <section
              aria-label={t("usage.daysTitle")}
              className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
            >
              <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
                {t("usage.daysTitle")}
              </h2>
              <div className="min-w-0 max-w-full overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-left text-xs">
                  <caption className="sr-only">
                    {t("usage.tables.daysCaption")}
                  </caption>
                  <thead>
                    <tr className="border-b border-[var(--v2-border)] text-[var(--v2-muted)]">
                      <th
                        scope="col"
                        className="whitespace-nowrap px-2 py-2 font-semibold"
                      >
                        {t("usage.columns.date")}
                      </th>
                      {metricHeaders}
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((day) => (
                      <tr
                        key={day.date}
                        className="border-b border-[var(--v2-border)] last:border-b-0"
                      >
                        <th
                          scope="row"
                          className="whitespace-nowrap px-2 py-2 font-semibold text-[var(--v2-ink)]"
                        >
                          <time dateTime={day.date}>{day.date}</time>
                        </th>
                        {renderMetricCells(day)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section
            aria-label={t("usage.rowsTitle")}
            className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
          >
            <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
              {t("usage.rowsTitle")}
            </h2>
            {rows.length > 0 && (
              <div className="min-w-0 max-w-full overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-left text-xs">
                  <caption className="sr-only">
                    {t("usage.tables.rowsCaption", {
                      groupBy: t(`usage.groupings.${data.groupBy}`),
                    })}
                  </caption>
                  <thead>
                    <tr className="border-b border-[var(--v2-border)] text-[var(--v2-muted)]">
                      <th
                        scope="col"
                        className="whitespace-nowrap px-2 py-2 font-semibold"
                      >
                        {t("usage.columns.key")}
                      </th>
                      {metricHeaders}
                      {showQuotaColumn && (
                        <th
                          scope="col"
                          className="whitespace-nowrap px-2 py-2 font-semibold"
                        >
                          {t("usage.columns.quota")}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.key}
                        className="border-b border-[var(--v2-border)] align-middle last:border-b-0"
                      >
                        <th
                          scope="row"
                          className="max-w-[260px] break-all px-2 py-2 font-semibold text-[var(--v2-ink)]"
                        >
                          {row.key}
                        </th>
                        {renderMetricCells(row)}
                        {showQuotaColumn && (
                          <td className="whitespace-nowrap px-2 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="v2-btn ui-focus-ring min-h-[44px]"
                                onClick={(event) =>
                                  openQuota(row.key, event.currentTarget)
                                }
                              >
                                {t("usage.quota.open")}
                              </button>
                              {savedEffective[row.key] !== undefined && (
                                <span className="text-xs text-[var(--v2-muted)]">
                                  {t("usage.quota.effectiveLimit")}:{" "}
                                  {savedEffective[row.key]}
                                </span>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {hasPage && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  className="v2-btn ui-focus-ring min-h-[44px]"
                  disabled={cursorStack.length === 0}
                  onClick={() => {
                    setCursorStack((previous) => previous.slice(0, -1));
                  }}
                >
                  {t("usage.previous")}
                </button>
                <button
                  type="button"
                  className="v2-btn ui-focus-ring min-h-[44px]"
                  disabled={!data.nextCursor}
                  onClick={() => {
                    if (!data.nextCursor) return;
                    setCursorStack((previous) => [
                      ...previous,
                      data.nextCursor as string,
                    ]);
                  }}
                >
                  {t("usage.next")}
                </button>
              </div>
            )}
          </section>
        </>
      ) : null}

      {quotaOwner !== null && canReadQuota && (
        <QuotaDialog
          key={quotaOwner}
          ownerId={quotaOwner}
          onClose={closeQuota}
          onPolicySaved={canManageQuota ? handlePolicySaved : undefined}
        />
      )}
    </main>
  );
}

export default UsagePage;
