import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCROLL_MINUTE,
  WORK_END_MINUTE,
  WORK_START_MINUTE,
  buildQuickSlotRange,
  computeSmartScrollMinute,
} from "../calendar/weekDetailScroll";

describe("weekDetailScroll", () => {
  it("defines 08:00-18:00 working hours with 07:30 default scroll anchor", () => {
    expect(WORK_START_MINUTE).toBe(8 * 60);
    expect(WORK_END_MINUTE).toBe(18 * 60);
    expect(DEFAULT_SCROLL_MINUTE).toBe(7 * 60 + 30);
  });

  it("defaults to 07:30 during morning working hours when no early tasks exist", () => {
    expect(
      computeSmartScrollMinute({
        earliestTaskMinute: 9 * 60,
        hasDaytimeTask: true,
        nowMinute: 10 * 60,
        isCurrentWeek: true,
        visibleMinutes: 13 * 60,
      }),
    ).toBe(7 * 60 + 30);
  });

  it("stays anchored at 07:30 late at night (02:00) when there are no overnight tasks", () => {
    expect(
      computeSmartScrollMinute({
        earliestTaskMinute: null,
        hasDaytimeTask: false,
        nowMinute: 2 * 60,
        isCurrentWeek: true,
        visibleMinutes: 12 * 60,
      }),
    ).toBe(7 * 60 + 30);
  });

  it("pulls scroll up to reveal early-morning tasks between 05:00 and 07:30", () => {
    expect(
      computeSmartScrollMinute({
        earliestTaskMinute: 6 * 60,
        hasDaytimeTask: true,
        nowMinute: 10 * 60,
        isCurrentWeek: true,
        visibleMinutes: 13 * 60,
      }),
    ).toBe(5 * 60 + 30);
  });

  it("does not abandon working hours for a 01:00 task when daytime tasks also exist", () => {
    expect(
      computeSmartScrollMinute({
        earliestTaskMinute: 1 * 60,
        hasDaytimeTask: true,
        nowMinute: 10 * 60,
        isCurrentWeek: true,
        visibleMinutes: 13 * 60,
      }),
    ).toBe(7 * 60 + 30);
  });

  it("scrolls to an overnight task if the week only has overnight tasks", () => {
    expect(
      computeSmartScrollMinute({
        earliestTaskMinute: 2 * 60,
        hasDaytimeTask: false,
        nowMinute: 10 * 60,
        isCurrentWeek: false,
        visibleMinutes: 12 * 60,
      }),
    ).toBe(1 * 60 + 30);
  });

  it("advances scroll smoothly when viewing current week in the evening and now is near/below the fold", () => {
    // Viewport shows 10 hours (600 min). At 07:30 (450), visible end is 17:30 (1050).
    // If now is 19:00 (1140), it should scroll down so 19:00 is comfortably in view (~60% down).
    const minute = computeSmartScrollMinute({
      earliestTaskMinute: 9 * 60,
      hasDaytimeTask: true,
      nowMinute: 19 * 60,
      isCurrentWeek: true,
      visibleMinutes: 10 * 60,
    });
    expect(minute).toBe(19 * 60 - Math.floor(10 * 60 * 0.6)); // 13:00 (780)
  });

  it("clamps scroll target to the maximum scrollable minute", () => {
    const minute = computeSmartScrollMinute({
      earliestTaskMinute: null,
      hasDaytimeTask: false,
      nowMinute: 23 * 60 + 30,
      isCurrentWeek: true,
      visibleMinutes: 14 * 60, // max scroll = 24h - 14h = 10h (600)
    });
    expect(minute).toBe(10 * 60);
  });

  it("builds a snapped 30-minute quick-slot range defaulting to 1 hour duration", () => {
    const day = new Date(2026, 10, 17, 0, 0, 0, 0);
    const { startDate, dueDate } = buildQuickSlotRange(day, 14 * 60 + 22);
    expect(startDate.getHours()).toBe(14);
    expect(startDate.getMinutes()).toBe(0);
    expect(dueDate.getHours()).toBe(15);
    expect(dueDate.getMinutes()).toBe(0);
  });

  it("clamps quick-slot dueDate to 23:59 when clicking near midnight", () => {
    const day = new Date(2026, 10, 17, 0, 0, 0, 0);
    const { startDate, dueDate } = buildQuickSlotRange(day, 23 * 60 + 35);
    expect(startDate.getHours()).toBe(23);
    expect(startDate.getMinutes()).toBe(30);
    expect(dueDate.getHours()).toBe(23);
    expect(dueDate.getMinutes()).toBe(59);
  });
});
