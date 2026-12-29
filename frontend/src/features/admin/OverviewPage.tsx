import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { AuditFilters, Overview } from "@/shared/types/admin";
import { useAudit, useOverview } from "./api/adminQueries";
import { AuditRows } from "./components/AuditRows";
import { DAY_MS, registrationBounds } from "./registrationBounds";
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function buildUtcDays(
  asOf: string,
  daily: Overview["dailyRegistrations"],
): { date: string; count: number }[] {
  const end = new Date(asOf);
  if (Number.isNaN(end.getTime())) return daily;
  const counts = new Map(daily.map((entry) => [entry.date, entry.count]));
  const dayStart = Date.UTC(
    end.getUTCFullYear(),
    end.getUTCMonth(),
    end.getUTCDate(),
  );
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(dayStart - (6 - index) * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const count = counts.get(date);
    return { date, count: typeof count === "number" ? count : 0 };
  });
}

function formatShortDay(date: string): string {
  const parts = date.split("-").map(Number);
  const parsed = new Date(
    Date.UTC(parts[0] ?? 1970, (parts[1] ?? 1) - 1, parts[2] ?? 1),
  );
  if (Number.isNaN(parsed.getTime())) return date;
  return `${MONTHS[parsed.getUTCMonth()]} ${parsed.getUTCDate()}`;
}

const FALLBACK_AUDIT_FILTERS: AuditFilters = { limit: 5 };

export function OverviewPage() {
  const { t } = useTranslation("admin");
  const overviewQuery = useOverview();
  const data = overviewQuery.data;
  const recentEvents = data?.recentEvents ?? null;
  const fallbackEnabled = Boolean(data) && recentEvents === null;
  const fallbackAudit = useAudit(FALLBACK_AUDIT_FILTERS, {
    enabled: fallbackEnabled,
  });

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold text-[var(--v2-ink)]">
          {t("reports.title")}
        </h1>
        <p className="text-sm text-[var(--v2-muted)]">
          {t("reports.subtitle")}
        </p>
      </header>

      {overviewQuery.isPending ? (
        <p className="text-sm text-[var(--v2-muted)]">{t("reports.loading")}</p>
      ) : overviewQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
        >
          <span className="text-sm text-[var(--v2-ink)]">
            {t("reports.overviewError")}
          </span>
          <button
            type="button"
            className="v2-btn ui-focus-ring"
            onClick={() => {
              void overviewQuery.refetch();
            }}
          >
            {t("reports.retry")}
          </button>
        </div>
      ) : data ? (
        <>
          {(() => {
            const bounds = registrationBounds(data.asOf);
            const registrationQuery = new URLSearchParams(bounds).toString();
            const cards = [
              {
                key: "total",
                to: "/admin/users",
                value: data.total,
              },
              {
                key: "active",
                to: "/admin/users?status=ACTIVE",
                value: data.active,
              },
              {
                key: "suspended",
                to: "/admin/users?status=SUSPENDED",
                value: data.suspended,
              },
              {
                key: "registrations7d",
                to: `/admin/users?${registrationQuery}`,
                value: data.registrations7d,
              },
            ] as const;
            return (
              <section
                aria-label={t("reports.title")}
                className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                {cards.map((card) => (
                  <Link
                    key={card.key}
                    to={card.to}
                    className="ui-focus-ring flex min-h-[44px] min-w-0 flex-col gap-1 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 transition-colors hover:border-[var(--v2-accent)]"
                  >
                    <span className="text-xs font-semibold text-[var(--v2-muted)]">
                      {t(`reports.cards.${card.key}`)}
                    </span>
                    <strong className="text-2xl font-semibold tabular-nums text-[var(--v2-ink)]">
                      {card.value}
                    </strong>
                  </Link>
                ))}
              </section>
            );
          })()}

          <section
            aria-label={t("reports.registrationsTitle")}
            className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
          >
            <div className="flex min-w-0 flex-wrap items-end justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <h2 className="text-base font-semibold text-[var(--v2-ink)]">
                  {t("reports.registrationsTitle")}
                </h2>
                <p className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("reports.registrationsPeriod")}
                </p>
              </div>
              <p className="text-sm text-[var(--v2-ink)]">
                {t("reports.registrationsSummary", {
                  count: data.registrations7d,
                })}
              </p>
            </div>
            <figure className="m-0 flex min-w-0 flex-col gap-2">
              {(() => {
                const days = buildUtcDays(data.asOf, data.dailyRegistrations);
                const maxCount = Math.max(1, ...days.map((day) => day.count));
                return (
                  <ol
                    aria-label={t("reports.chartAriaLabel")}
                    className="grid min-w-0 grid-cols-7 items-end gap-1 sm:gap-2"
                  >
                    {days.map((day) => {
                      const heightPercent = Math.round(
                        (day.count / maxCount) * 100,
                      );
                      return (
                        <li
                          key={day.date}
                          aria-label={t("reports.dailyAriaLabel", {
                            date: day.date,
                            count: day.count,
                          })}
                          className="flex min-w-0 flex-col items-center gap-1"
                        >
                          <span className="text-[11px] font-semibold tabular-nums text-[var(--v2-ink)]">
                            {day.count}
                          </span>
                          <span
                            aria-hidden="true"
                            className="flex h-20 w-full items-end rounded-[4px] bg-[var(--v2-input-fill)]"
                          >
                            <span
                              style={{
                                height:
                                  day.count === 0
                                    ? "0px"
                                    : `${Math.max(4, heightPercent)}%`,
                              }}
                              className={
                                day.count === 0
                                  ? "block w-full rounded-[4px] bg-transparent"
                                  : "block w-full rounded-[4px] bg-[var(--v2-accent)]"
                              }
                            />
                          </span>
                          <span className="w-full truncate text-center text-[10px] leading-none text-[var(--v2-muted)]">
                            {formatShortDay(day.date)}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                );
              })()}
            </figure>
          </section>

          <section
            aria-label={t("reports.recentEventsTitle")}
            className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--v2-ink)]">
                {t("reports.recentEventsTitle")}
              </h2>
              <Link to="/admin/audit?limit=5" className="v2-btn ui-focus-ring">
                {t("reports.viewAllAudit")}
              </Link>
            </div>

            {recentEvents === null ? (
              fallbackAudit.isError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
                >
                  <span className="text-sm text-[var(--v2-ink)]">
                    {t("reports.recentEventsError")}
                  </span>
                  <button
                    type="button"
                    className="v2-btn ui-focus-ring"
                    onClick={() => {
                      void fallbackAudit.refetch();
                    }}
                  >
                    {t("reports.retry")}
                  </button>
                </div>
              ) : fallbackAudit.isPending ? (
                <p className="text-sm text-[var(--v2-muted)]">
                  {t("reports.recentEventsLoading")}
                </p>
              ) : fallbackAudit.data && fallbackAudit.data.items.length > 0 ? (
                <AuditRows events={fallbackAudit.data.items.slice(0, 5)} />
              ) : fallbackAudit.data ? (
                <p className="text-sm text-[var(--v2-muted)]">
                  {t("reports.recentEventsEmpty")}
                </p>
              ) : null
            ) : recentEvents.length > 0 ? (
              <AuditRows events={recentEvents.slice(0, 5)} />
            ) : (
              <p className="text-sm text-[var(--v2-muted)]">
                {t("reports.recentEventsEmpty")}
              </p>
            )}
          </section>
        </>
      ) : null}
    </main>
  );
}

export default OverviewPage;
