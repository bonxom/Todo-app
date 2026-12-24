import { afterEach, expect, it, vi } from "vitest";
import { normalizeTaskDateInput } from "../../src/shared/utils/dateTime.js";
import { taskRepository } from "../../repositories/taskRepository.js";
import { taskService } from "../taskService.js";
import type { IUserDocument } from "../../src/modules/users/index.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const user = { role: "ADMIN" } as IUserDocument;
it.each([
  "2026-02-30",
  "2025/02/29 09:00",
  "2026-02-30T09:15:00.000Z",
  "2026-04-01T25:01",
])("rejects impossible date %s", (value) => {
  expect(normalizeTaskDateInput(value).error).toBeTruthy();
});
it("preserves seconds and offsets", () => {
  expect(
    normalizeTaskDateInput("2024-02-29T10:00:45+07:00").value?.toISOString(),
  ).toBe("2024-02-29T03:00:45.000Z");
});
it("clears late completion on reopening and extending a deadline", async () => {
  vi.spyOn(taskRepository, "findByIdPopulated").mockResolvedValue({
    status: "completed",
    completedAt: new Date(),
    isOverDue: true,
  } as never);
  const write = vi
    .spyOn(taskRepository, "updateByIdPopulated")
    .mockResolvedValue(null);
  await taskService.update(
    "id",
    { status: "in-progress", dueDate: "2099-12-31" },
    user,
  );
  expect(write).toHaveBeenCalledWith(
    "id",
    expect.objectContaining({ isOverDue: false, completedAt: null }),
  );
});
it("today excludes tomorrow on a 23 hour day", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-03-08T15:00:00Z"));
  const find = vi
    .spyOn(taskRepository, "findPaginated")
    .mockResolvedValue({ data: [], totalCount: 0 });
  await taskService.getTodayDeadlines(user, { timeZone: "America/New_York" });
  expect(find.mock.calls[0][0].dueDate).toEqual({
    $gte: new Date("2026-03-08T05:00:00Z"),
    $lt: new Date("2026-03-09T04:00:00Z"),
  });
});
