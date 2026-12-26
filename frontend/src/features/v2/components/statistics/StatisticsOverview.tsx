import { useTranslation } from "react-i18next";
import {
  ListTodo,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
} from "lucide-react";
import GlassPanel from "../GlassPanel";
import { completionRate } from "./statisticsModel";
import type { Stat } from "@/shared/types/domain";

export interface StatisticsOverviewProps {
  stats: Stat;
}

export default function StatisticsOverview({ stats }: StatisticsOverviewProps) {
  const { t, i18n } = useTranslation("v2");
  const locale = i18n.language || "en";
  const rate = completionRate(stats);

  const metrics = [
    {
      key: "total",
      label: t("total"),
      value: (stats.totalTasks || 0).toLocaleString(locale),
      icon: ListTodo,
      color: "var(--a2ui-status-total)",
    },
    {
      key: "completed",
      label: t("completed"),
      value: (stats.completedTasks || 0).toLocaleString(locale),
      icon: CheckCircle2,
      color: "var(--a2ui-status-completed)",
    },
    {
      key: "inProgress",
      label: t("inProgress"),
      value: (stats.inProgressTasks || 0).toLocaleString(locale),
      icon: Clock,
      color: "var(--a2ui-status-in-progress)",
    },
    {
      key: "pending",
      label: t("pending"),
      value: (stats.pendingTasks || 0).toLocaleString(locale),
      icon: AlertCircle,
      color: "var(--a2ui-status-pending)",
    },
    {
      key: "givenUp",
      label: t("givenUp"),
      value: (stats.givenUpTasks || 0).toLocaleString(locale),
      icon: XCircle,
      color: "var(--a2ui-status-given-up)",
    },
  ];

  return (
    <section
      aria-label={t("statisticsPage.allTimeOverview")}
      className="v2-statistics-overview flex flex-col gap-[1rem]"
    >
      <div className="v2-statistics-metric-grid grid grid-cols-2 gap-3 @min-[740px]:grid-cols-5">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <GlassPanel
              key={metric.key}
              className="v2-summary-item items-center relative [@media(max-width:767px)]:[&_p]:[letter-spacing:0.2px]
                v2-statistics-metric-card flex-row min-w-0 last:col-span-full @min-[740px]:last:col-span-1"
            >
              <div className="min-w-0">
                <p className="v2-statistics-metric-label text-[13px] font-medium leading-snug text-[var(--v2-muted)]">
                  {metric.label}
                </p>
                <span className="v2-statistics-metric-value text-[1.875rem] [font-weight:700] text-[var(--v2-ink)] [font-variant-numeric:tabular-nums] [line-height:1.1] [letter-spacing:-0.02em] mt-1.5 block">
                  {metric.value}
                </span>
              </div>
              <div
                className="v2-summary-icon w-[44px] h-[44px] [border:1px_solid_var(--v2-border)] rounded-[50%] grid place-items-center
                  bg-[color-mix(in_srgb,currentColor_9%,transparent)] @max-[960px]:hidden shrink-0"
                style={{ color: metric.color }}
              >
                <Icon size={22} aria-hidden="true" />
              </div>
            </GlassPanel>
          );
        })}
      </div>

      <GlassPanel className="v2-workspace-panel overflow-hidden v2-statistics-track-card flex flex-col gap-[0.75rem]">
        <div className="v2-statistics-track-header flex justify-between items-center text-[0.875rem] [font-weight:600] text-[var(--v2-ink)] [@media(max-width:600px)]:gap-[1rem]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--v2-ink)]">
              {t("statisticsPage.allTimeCompletionRate")}
            </span>
          </div>
          <span className="v2-statistics-track-rate text-[1.375rem] [font-weight:800] text-[var(--v2-accent,#14675f)] [font-variant-numeric:tabular-nums] [letter-spacing:-0.02em]">
            {rate}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={rate}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t("statisticsPage.completionRate")}
          className="v2-statistics-progress-bg w-full h-[0.75rem] rounded-[9999px] overflow-hidden relative"
        >
          <div
            className="v2-statistics-progress-fill h-full rounded-[9999px]"
            style={{ width: `${rate}%` }}
          />
        </div>
      </GlassPanel>
    </section>
  );
}
