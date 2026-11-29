import { describe, expect, it } from "vitest";
import { toISOStringLocal } from "@/shared/utils/dateTime";
import type { Task } from "@/shared/types/domain";
import { buildMovedTaskDates } from "../calendar/calendarDragDates";

const makeTask = (startDate: Date | null, dueDate: Date | null): Task => ({
  _id: "t1",
  title: "Timed task",
  status: "pending",
  priority: "Medium",
  categoryId: null,
  projectId: null,
  startDate: startDate ? startDate.toISOString() : "",
  dueDate: dueDate ? dueDate.toISOString() : undefined,
});

describe("buildMovedTaskDates", () => {
  it("moves both startDate and dueDate preserving duration when dragging a timed span later on the same day", () => {
    const task = makeTask(
      new Date(2026, 10, 25, 10, 0, 0),
      new Date(2026, 10, 25, 12, 0, 0),
    );
    const result = buildMovedTaskDates(task, new Date(2026, 10, 25), 15 * 60);
    expect(result).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 25, 15, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 25, 17, 0, 0)),
    });
  });

  it("moves both startDate and dueDate preserving duration when dragging earlier than the previous startDate", () => {
    const task = makeTask(
      new Date(2026, 10, 25, 10, 0, 0),
      new Date(2026, 10, 25, 12, 0, 0),
    );
    const result = buildMovedTaskDates(task, new Date(2026, 10, 25), 8 * 60);
    expect(result).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 25, 8, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 25, 10, 0, 0)),
    });
  });

  it("moves both startDate and dueDate to another day in Week Detail while preserving duration", () => {
    const task = makeTask(
      new Date(2026, 10, 25, 10, 0, 0),
      new Date(2026, 10, 25, 11, 30, 0),
    );
    const result = buildMovedTaskDates(task, new Date(2026, 10, 27), 14 * 60);
    expect(result).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 27, 14, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 27, 15, 30, 0)),
    });
  });

  it("clamps a late Week Detail drop so dueDate stays on the dropped day instead of crossing midnight", () => {
    const task = makeTask(
      new Date(2026, 10, 25, 10, 0, 0),
      new Date(2026, 10, 25, 12, 0, 0),
    );
    const result = buildMovedTaskDates(task, new Date(2026, 10, 25), 23 * 60);
    expect(result).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 25, 22, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 25, 23, 59, 0)),
    });
  });

  it("shifts both startDate and dueDate by calendar days in Month/Agenda view while keeping times", () => {
    const task = makeTask(
      new Date(2026, 10, 25, 10, 0, 0),
      new Date(2026, 10, 25, 12, 0, 0),
    );
    const result = buildMovedTaskDates(task, new Date(2026, 10, 28), null);
    expect(result).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 28, 10, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 28, 12, 0, 0)),
    });
  });

  it("keeps a date-only midnight start aligned to 00:00 of the target day", () => {
    const task = makeTask(
      new Date(2026, 10, 25, 0, 0, 0),
      new Date(2026, 10, 25, 11, 0, 0),
    );
    const detailMove = buildMovedTaskDates(
      task,
      new Date(2026, 10, 24),
      15 * 60,
    );
    expect(detailMove).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 24, 0, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 24, 15, 0, 0)),
    });

    const monthMove = buildMovedTaskDates(task, new Date(2026, 10, 24), null);
    expect(monthMove).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 24, 0, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 24, 11, 0, 0)),
    });
  });

  it("preserves multi-day duration when moving across days or times", () => {
    const task = makeTask(
      new Date(2026, 10, 24, 9, 0, 0),
      new Date(2026, 10, 25, 18, 0, 0),
    );
    const monthMove = buildMovedTaskDates(task, new Date(2026, 10, 27), null);
    expect(monthMove).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 26, 9, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 27, 18, 0, 0)),
    });

    const detailMove = buildMovedTaskDates(
      task,
      new Date(2026, 10, 26),
      14 * 60,
    );
    expect(detailMove).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 25, 5, 0, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 26, 14, 0, 0)),
    });
  });

  it("updates only dueDate when task has no startDate", () => {
    const task = makeTask(null, new Date(2026, 10, 25, 11, 0, 0));
    expect(buildMovedTaskDates(task, new Date(2026, 10, 26), 9 * 60)).toEqual({
      dueDate: toISOStringLocal(new Date(2026, 10, 26, 9, 0, 0)),
    });
  });

  it("self-heals previously inverted startDate > dueDate tasks on drop", () => {
    const task = makeTask(
      new Date(2026, 10, 26, 15, 0, 0),
      new Date(2026, 10, 25, 11, 0, 0),
    );
    expect(buildMovedTaskDates(task, new Date(2026, 10, 25), 14 * 60)).toEqual({
      startDate: toISOStringLocal(new Date(2026, 10, 25, 13, 30, 0)),
      dueDate: toISOStringLocal(new Date(2026, 10, 25, 14, 0, 0)),
    });
  });
});
