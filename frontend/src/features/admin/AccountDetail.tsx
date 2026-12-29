import { useEffect, useRef, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAccountDetail, useAdminActor } from "./api/adminQueries";
import { useCanAdmin } from "./api/capabilities";
import { AuditRows } from "./components/AuditRows";
import { AccessDialog } from "./components/AccessDialog";
import { PlanSection } from "./components/PlanSection";

function formatUtcDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().slice(0, 10);
}

function isNotFound(error: unknown): error is { status: number } {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return false;
  }
  return error.status === 404;
}

function AccountDetailContent({ id }: { id: string }) {
  const { t } = useTranslation("admin");
  const navigate = useNavigate();
  const actor = useAdminActor();
  const canReadAccounts = useCanAdmin("accounts.read");
  const canManageAccounts = useCanAdmin("accounts.manage");
  const detailQuery = useAccountDetail(id, { enabled: canReadAccounts });
  const backRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    backRef.current?.focus();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    if (
      event.target instanceof Element &&
      event.target.closest('[role="dialog"]')
    ) {
      return;
    }
    event.stopPropagation();
    navigate("/admin/users");
  };

  if (!canReadAccounts) return null;
  const detail = detailQuery.data;
  const isSelf = Boolean(detail && actor.id === detail.id);
  const counts = detail?.counts ?? {
    tasks: null,
    projects: null,
    categories: null,
  };
  const countEntries: {
    key: "tasks" | "projects" | "categories";
    value: number | null;
  }[] = [
    { key: "tasks", value: counts.tasks ?? null },
    { key: "projects", value: counts.projects ?? null },
    { key: "categories", value: counts.categories ?? null },
  ];
  const hasUnavailableCount = countEntries.some(
    (entry) => entry.value === null,
  );

  return (
    <section
      aria-label={t("users.detailTitle")}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-40 flex justify-end bg-[rgba(15,23,42,0.3)] max-lg:static max-lg:z-auto max-lg:block max-lg:bg-transparent"
    >
      <div className="flex h-full w-full max-w-[560px] min-w-0 flex-col gap-4 overflow-y-auto border-l border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 shadow-[var(--v2-shadow-lg)] max-lg:h-auto max-lg:max-w-none max-lg:border-l-0 max-lg:border-t max-lg:shadow-none">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-[var(--v2-ink)]">
            {t("users.detailTitle")}
          </h2>
          <Link
            ref={backRef}
            to="/admin/users"
            className="v2-btn ui-focus-ring"
          >
            {t("users.backToList")}
          </Link>
        </header>

        {detailQuery.isPending ? (
          <p className="text-sm text-[var(--v2-muted)]">
            {t("users.detailLoading")}
          </p>
        ) : detailQuery.isError ? (
          isNotFound(detailQuery.error) ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-[var(--v2-ink)]">
                {t("users.notFound")}
              </p>
            </div>
          ) : (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
            >
              <span className="text-sm text-[var(--v2-ink)]">
                {t("users.detailError")}
              </span>
              <button
                type="button"
                className="v2-btn ui-focus-ring"
                onClick={() => {
                  void detailQuery.refetch();
                }}
              >
                {t("users.retry")}
              </button>
            </div>
          )
        ) : detail ? (
          <>
            <div className="flex min-w-0 flex-col gap-1">
              <p className="truncate text-base font-semibold text-[var(--v2-ink)]">
                {detail.name}
              </p>
              <p className="truncate text-sm text-[var(--v2-muted)]">
                {detail.email}
              </p>
            </div>

            <dl className="grid min-w-0 grid-cols-1 gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("users.accountId")}
                </dt>
                <dd className="break-all text-sm text-[var(--v2-ink)]">
                  {detail.id}
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("users.roleLabel")}
                </dt>
                <dd className="text-sm text-[var(--v2-ink)]">
                  <span className="inline-flex w-fit rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold">
                    {t(`users.roles.${detail.role}`)}
                  </span>
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("users.statusLabel")}
                </dt>
                <dd className="text-sm text-[var(--v2-ink)]">
                  <span
                    className={`inline-flex w-fit rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold ${
                      detail.status === "ACTIVE"
                        ? "text-[var(--v2-success)]"
                        : "text-[var(--v2-warning)]"
                    }`}
                  >
                    {t(`users.statuses.${detail.status}`)}
                  </span>
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("users.createdLabel")}
                </dt>
                <dd className="text-sm text-[var(--v2-ink)]">
                  {formatUtcDate(detail.createdAt)}
                </dd>
              </div>
            </dl>

            <section className="flex min-w-0 flex-col gap-2">
              <h3 className="text-sm font-semibold text-[var(--v2-ink)]">
                {t("users.countsTitle")}
              </h3>
              <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
                {countEntries.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex min-w-0 flex-col gap-0.5 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
                  >
                    <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                      {t(`users.counts.${entry.key}`)}
                    </dt>
                    <dd className="text-base font-semibold text-[var(--v2-ink)]">
                      {entry.value === null
                        ? t("users.unavailable")
                        : entry.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {hasUnavailableCount && (
                <div>
                  <button
                    type="button"
                    className="v2-btn ui-focus-ring"
                    onClick={() => {
                      void detailQuery.refetch();
                    }}
                  >
                    {t("users.retry")}
                  </button>
                </div>
              )}
            </section>

            {isSelf && (
              <p className="text-sm text-[var(--v2-muted)]">
                {t("users.selfNotice")}
              </p>
            )}

            {canManageAccounts && <AccessDialog account={detail} />}

            <PlanSection
              accountId={detail.id}
              accountEmail={detail.email}
              isSelf={isSelf}
            />

            <section className="flex min-w-0 flex-col gap-2">
              <h3 className="text-sm font-semibold text-[var(--v2-ink)]">
                {t("users.recentEvents")}
              </h3>
              {detail.recentEvents && detail.recentEvents.length > 0 ? (
                <AuditRows events={detail.recentEvents} />
              ) : (
                <p className="text-sm text-[var(--v2-muted)]">
                  {t("users.noRecentEvents")}
                </p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </section>
  );
}

export function AccountDetail() {
  const { id } = useParams<{ id: string }>();
  if (!id) return null;
  return <AccountDetailContent id={id} />;
}

export default AccountDetail;
