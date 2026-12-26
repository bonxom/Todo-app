import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Clock, ListChecks, Sparkles } from "lucide-react";
import GlassPanel from "./GlassPanel";
import { completionRate } from "./statistics/statisticsModel";
import type { Stat, TaskStatus } from "@/shared/types/domain";

export interface DashboardFocusStripProps {
  stats?: Stat;
  busy?: boolean;
  overdueCount: number;
  highPriorityCount: number;
  activeStatus: TaskStatus | "";
  onSelectStatus: (status: TaskStatus | "") => void;
  onQuickChatSend: (prompt: string) => void;
}

function CompletionRing({ stats }: { stats: Stat }) {
  const { t } = useTranslation("v2");
  const gradient = useId();
  const rate = completionRate(stats);
  return (
    <div
      role="progressbar"
      aria-label={t("statisticsPage.allTimeCompletionRate")}
      aria-valuenow={rate}
      className="relative grid size-16 shrink-0 place-items-center text-sm font-bold tabular-nums [@container_workspace_(min-width:680px)]:size-24 [@container_workspace_(min-width:680px)]:text-xl"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full -rotate-90"
        fill="none"
        strokeWidth="9"
      >
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="var(--v2-action-start)" />
            <stop offset="1" stopColor="var(--v2-action-end)" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="44" stroke="var(--v2-border)" />
        {rate > 0 && (
          <circle
            cx="50"
            cy="50"
            r="44"
            pathLength="100"
            stroke={`url(#${gradient})`}
            strokeLinecap="round"
            strokeDasharray={`${rate} 100`}
          />
        )}
      </svg>
      {rate}%
    </div>
  );
}

export default function DashboardFocusStrip({
  stats,
  busy,
  overdueCount,
  highPriorityCount,
  activeStatus,
  onSelectStatus,
  onQuickChatSend,
}: DashboardFocusStripProps) {
  const { t } = useTranslation("v2");
  const filters = [
    {
      status: "in-progress",
      label: "focusBucketActiveAction",
      count: stats?.inProgressTasks,
      icon: Clock,
    },
    {
      status: "pending",
      label: "focusBucketPendingAction",
      count: stats?.pendingTasks,
      icon: ListChecks,
    },
  ] as const;

  return (
    <GlassPanel
      as="section"
      data-testid="v2-dashboard-focus"
      aria-label={t("todayFocusTitle")}
      className="v2-focus-strip grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-3 p-3 sm:px-5 sm:py-4"
    >
      <div>
        <h2 className="text-lg font-bold tracking-tight">
          {t("todayFocusTitle")}
        </h2>
        {stats && (
          <p className="mt-0.5 text-sm text-[var(--v2-muted)]">
            {t("focusBucketOverdueDesc", {
              overdue: overdueCount,
              high: highPriorityCount,
            })}
          </p>
        )}
      </div>
      {stats && (
        <div className="flex flex-col-reverse items-center gap-1 [@container_workspace_(min-width:680px)]:row-span-2 [@container_workspace_(min-width:680px)]:flex-row [@container_workspace_(min-width:680px)]:gap-4 [@container_workspace_(min-width:680px)]:border-l [@container_workspace_(min-width:680px)]:border-[var(--v2-border)] [@container_workspace_(min-width:680px)]:px-6">
          <div>
            <div className="text-xs font-semibold sm:text-sm">
              {t("completionRateLabel")}
            </div>
            <div className="mt-1 hidden text-sm text-[var(--v2-muted)] tabular-nums [@container_workspace_(min-width:680px)]:block">
              {stats.completedTasks} / {stats.totalTasks}
            </div>
          </div>
          <CompletionRing stats={stats} />
        </div>
      )}
      <div className="col-span-full grid grid-cols-2 gap-2 [@container_workspace_(min-width:480px)]:flex [@container_workspace_(min-width:480px)]:flex-wrap [@container_workspace_(min-width:680px)]:col-span-1">
        {filters.map(({ status, label, count, icon: Icon }) => {
          const active = activeStatus === status;
          return (
            <button
              key={status}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectStatus(active ? "" : status)}
              className={`v2-btn ${active ? "v2-btn-primary" : ""}`}
            >
              <Icon size={16} className="shrink-0" aria-hidden="true" />
              <span>
                {active ? t("focusResetFilter") : t(label)}
                {!active && count !== undefined && ` (${count})`}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          disabled={busy}
          onClick={() => onQuickChatSend(t("focusBucketOverduePrompt"))}
          className="v2-btn"
        >
          <Sparkles size={15} className="shrink-0" aria-hidden="true" />
          {t("focusBucketOverdueAction")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onQuickChatSend(t("askAiPlanTodayPrompt"))}
          className="v2-btn"
        >
          <Sparkles size={15} className="shrink-0" aria-hidden="true" />
          {t("askAiPlanToday")}
        </button>
      </div>
    </GlassPanel>
  );
}
