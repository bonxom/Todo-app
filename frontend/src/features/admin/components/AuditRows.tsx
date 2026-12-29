import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { AuditEvent, Snapshot } from "@/shared/types/admin";

const SNAPSHOT_FIELDS = ["role", "status", "accessRevision"] as const;

type SnapshotField = (typeof SNAPSHOT_FIELDS)[number];

function actionBadgeClass(action: AuditEvent["action"]): string {
  switch (action) {
    case "RESTORE":
    case "PROMOTE":
      return "text-[var(--v2-success)]";
    case "SUSPEND":
    case "DEMOTE":
      return "text-[var(--v2-warning)]";
    default:
      return "text-[var(--v2-ink)]";
  }
}

export function AuditRows({ events }: { events: AuditEvent[] }) {
  const { t } = useTranslation("admin");

  const renderSnapshotValue = (
    field: SnapshotField,
    value: Snapshot[SnapshotField],
  ): string => {
    if (field === "role") return t(`reports.roles.${String(value)}`);
    if (field === "status") return t(`reports.statuses.${String(value)}`);
    return String(value);
  };

  return (
    <div className="min-w-0 max-w-full overflow-x-auto">
      <table className="w-full min-w-[680px] border-collapse text-left text-xs">
        <caption className="sr-only">{t("reports.audit.tableCaption")}</caption>
        <thead>
          <tr className="border-b border-[var(--v2-border)] text-[var(--v2-muted)]">
            <th
              scope="col"
              className="whitespace-nowrap px-2 py-2 font-semibold"
            >
              {t("reports.audit.columns.time")}
            </th>
            <th scope="col" className="px-2 py-2 font-semibold">
              {t("reports.audit.columns.actor")}
            </th>
            <th scope="col" className="px-2 py-2 font-semibold">
              {t("reports.audit.columns.target")}
            </th>
            <th scope="col" className="px-2 py-2 font-semibold">
              {t("reports.audit.columns.action")}
            </th>
            <th scope="col" className="px-2 py-2 font-semibold">
              {t("reports.audit.columns.reason")}
            </th>
            <th scope="col" className="px-2 py-2 font-semibold">
              {t("reports.audit.columns.changes")}
            </th>
            <th scope="col" className="px-2 py-2 font-semibold">
              {t("reports.audit.columns.request")}
            </th>
          </tr>
        </thead>
        <tbody>
          {events.map((event) => {
            const changedFields = SNAPSHOT_FIELDS.filter(
              (field) => event.before[field] !== event.after[field],
            );
            return (
              <tr
                key={event.id}
                className="border-b border-[var(--v2-border)] align-top last:border-b-0"
              >
                <td className="whitespace-nowrap px-2 py-2 text-[var(--v2-muted)]">
                  <time dateTime={event.occurredAt}>{event.occurredAt}</time>
                </td>
                <td className="px-2 py-2">
                  <Link
                    to={`/admin/users/${encodeURIComponent(event.actorId)}`}
                    className="ui-focus-ring break-all text-[var(--v2-accent)] hover:underline"
                  >
                    {event.actorId}
                  </Link>
                </td>
                <td className="px-2 py-2">
                  <Link
                    to={`/admin/users/${encodeURIComponent(event.targetId)}`}
                    className="ui-focus-ring break-all text-[var(--v2-accent)] hover:underline"
                  >
                    {event.targetId}
                  </Link>
                </td>
                <td className="px-2 py-2">
                  <span
                    className={`inline-flex whitespace-nowrap rounded-full border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-2 py-0.5 text-xs font-semibold ${actionBadgeClass(event.action)}`}
                  >
                    {t(`reports.actions.${event.action}`)}
                  </span>
                </td>
                <td className="px-2 py-2 text-[var(--v2-ink)]">
                  {t(`reports.reasons.${event.reasonCode}`)}
                </td>
                <td className="px-2 py-2 text-[var(--v2-ink)]">
                  {changedFields.length === 0 ? (
                    <span className="text-[var(--v2-muted)]">
                      {t("reports.noChanges")}
                    </span>
                  ) : (
                    <ul className="flex min-w-0 flex-col gap-0.5">
                      {changedFields.map((field) => (
                        <li key={field} className="break-words">
                          {t("reports.diff", {
                            field: t(`reports.fields.${field}`),
                            before: renderSnapshotValue(
                              field,
                              event.before[field],
                            ),
                            after: renderSnapshotValue(
                              field,
                              event.after[field],
                            ),
                          })}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="px-2 py-2 break-all text-[var(--v2-muted)]">
                  {event.requestId}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default AuditRows;
