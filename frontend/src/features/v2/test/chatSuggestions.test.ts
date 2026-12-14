import { it, expect } from "vitest";
import { chatSuggestions } from "../hooks/chatSuggestions";
const stats = {
  totalTasks: 14,
  completedTasks: 2,
  givenUpTasks: 0,
  pendingTasks: 8,
  inProgressTasks: 4,
  dailyStats: [],
  overdueCount: 6,
  tomorrowCount: 3,
  staleCount: 2,
  noDeadlineCount: 4,
};
const monday = new Date(2026, 11, 14);
it("prioritizes urgent work and keeps a discovery question", () => {
  expect(chatSuggestions(stats, undefined, monday)).toEqual([
    { id: "overdue", count: 6 },
    { id: "tomorrow", count: 3 },
    { id: "capacity" },
  ]);
  expect(
    chatSuggestions(
      { ...stats, overdueCount: 0, tomorrowCount: 0 },
      undefined,
      monday,
    ).map((x) => x.id),
  ).toEqual(["stale", "unscheduled", "capacity"]);
});
it("does not use global counts for projects or empty workspaces", () => {
  expect(
    chatSuggestions(
      stats,
      { _id: "p", name: "Orbit", description: "", color: "", status: "active" },
      monday,
    ).map((x) => x.id),
  ).toEqual(["progress", "projectNext", "projectRisk"]);
  expect(
    chatSuggestions({ ...stats, totalTasks: 0 }, undefined, monday)[0].id,
  ).toBe("goals");
});
it("changes at the start and end of a week", () => {
  const quiet = {
    ...stats,
    tomorrowCount: 0,
    overdueCount: 0,
    staleCount: 0,
    noDeadlineCount: 0,
  };
  expect(chatSuggestions(quiet, undefined, monday)[0].id).toBe("weekStart");
  expect(chatSuggestions(quiet, undefined, new Date(2026, 11, 13))[0].id).toBe(
    "weekEnd",
  );
});
