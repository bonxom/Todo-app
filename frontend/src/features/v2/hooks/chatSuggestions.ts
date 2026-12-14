import type { Project, Stat } from "@/shared/types/domain";

type Topic =
  | "progress"
  | "projectNext"
  | "projectRisk"
  | "goals"
  | "firstStep"
  | "explore"
  | "overdue"
  | "tomorrow"
  | "stale"
  | "unscheduled"
  | "weekStart"
  | "weekEnd"
  | "priority"
  | "capacity"
  | "blindSpots";
type Suggestion = { id: Topic; count?: number };

export function chatSuggestions(
  stats: Stat | undefined,
  project: Project | undefined,
  now: Date,
): Suggestion[] {
  if (project) {
    if (project.summary?.totalTasks === 0)
      return [{ id: "projectNext" }, { id: "projectRisk" }];
    return [{ id: "progress" }, { id: "projectNext" }, { id: "projectRisk" }];
  }
  if (!stats) return [{ id: "explore" }];
  if (stats.totalTasks === 0)
    return [{ id: "goals" }, { id: "firstStep" }, { id: "explore" }];
  const items: Suggestion[] = [];
  const add = (id: Topic, count?: number) => {
    if (count && count > 0) items.push({ id, count });
  };
  add("overdue", stats.overdueCount);
  add("tomorrow", stats.tomorrowCount);
  add("stale", stats.staleCount);
  add("unscheduled", stats.noDeadlineCount);
  const day = now.getDay();
  if (day === 1) items.push({ id: "weekStart" });
  if (day === 0 || day >= 5) items.push({ id: "weekEnd" });
  add("priority", stats.highPriorityCount);
  const active = stats.pendingTasks + stats.inProgressTasks;
  if (!items.length) items.push({ id: active ? "firstStep" : "goals" });
  return [
    ...items.slice(0, 2),
    { id: active >= 5 ? "capacity" : "blindSpots" },
  ];
}
