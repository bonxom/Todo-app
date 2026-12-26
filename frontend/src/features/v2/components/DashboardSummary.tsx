import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Clock, ListTodo } from "lucide-react";
import GlassPanel from "./GlassPanel";
import type { Stat } from "@/shared/types/domain";

export interface DashboardSummaryProps {
  stats?: Stat;
  isLoading: boolean;
  isError: boolean;
  overdueCount: number;
}

export default function DashboardSummary({
  stats,
  isLoading,
  isError,
  overdueCount,
}: DashboardSummaryProps) {
  const { t } = useTranslation("v2");
  const cards = [
    {
      label: "total",
      value: stats?.totalTasks,
      icon: ListTodo,
      tone: "text-[var(--v2-ink)]",
    },
    {
      label: "inProgress",
      value: stats?.inProgressTasks,
      icon: Clock,
      tone: "text-[var(--a2ui-status-in-progress)]",
    },
    {
      label: "completed",
      value: stats?.completedTasks,
      icon: CheckCircle2,
      tone: "text-[var(--v2-success)]",
    },
    {
      label: "overdueLabel",
      value: stats && overdueCount,
      icon: AlertTriangle,
      tone: "text-[var(--v2-warning)]",
    },
  ];

  return (
    <section
      aria-label={t("summary")}
      aria-busy={isLoading}
      className="v2-summary grid grid-cols-2 gap-2.5 [@container_workspace_(min-width:680px)]:grid-cols-4 [@container_workspace_(min-width:680px)]:gap-4"
    >
      {isError && !stats ? (
        <GlassPanel role="alert" className="col-span-full p-4">
          {t("errorLoadingStats")}
        </GlassPanel>
      ) : (
        cards.map(({ label, value, icon: Icon, tone }) => (
          <GlassPanel
            key={label}
            className={`v2-summary-item min-w-0 items-center ${tone}`}
          >
            <div className="min-w-0">
              {isLoading ? (
                <span className="block h-8 w-12 animate-pulse rounded bg-[var(--v2-muted)]/20" />
              ) : (
                <span className="block wrap-anywhere text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
                  {value ?? "—"}
                </span>
              )}
              <div className="mt-1 text-xs font-medium text-[var(--v2-ink)] sm:text-sm">
                {t(label)}
              </div>
            </div>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-current/10 [@container_workspace_(max-width:479px)]:hidden">
              <Icon size={19} aria-hidden="true" />
            </span>
          </GlassPanel>
        ))
      )}
    </section>
  );
}
