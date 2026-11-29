import { describe, expect, it } from "vitest";
import { pickMobileVisibleDays } from "../calendar/mobileCalendarDays";

const makeWeek = () =>
  Array.from({ length: 7 }, (_, i) => ({
    date: new Date(2026, 10, 22 + i, 0, 0, 0, 0), // Sun Nov 22 .. Sat Nov 28
    isCurrentMonth: true,
  }));

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

describe("pickMobileVisibleDays", () => {
  it("returns only the active day in 1-day mode", () => {
    const week = makeWeek();
    const visible = pickMobileVisibleDays(week, "2026-10-25", 1, dayKey);
    expect(visible.map((d) => d.date.getDate())).toEqual([25]);
  });

  it("centers 3-day slice around a mid-week active day", () => {
    const week = makeWeek();
    const visible = pickMobileVisibleDays(week, "2026-10-25", 3, dayKey);
    expect(visible.map((d) => d.date.getDate())).toEqual([24, 25, 26]);
  });

  it("clamps 3-day slice at the start of the week", () => {
    const week = makeWeek();
    const visible = pickMobileVisibleDays(week, "2026-10-22", 3, dayKey);
    expect(visible.map((d) => d.date.getDate())).toEqual([22, 23, 24]);
  });

  it("clamps 3-day slice at the end of the week", () => {
    const week = makeWeek();
    const visible = pickMobileVisibleDays(week, "2026-10-28", 3, dayKey);
    expect(visible.map((d) => d.date.getDate())).toEqual([26, 27, 28]);
  });

  it("falls back to the first day of the week when active key is not in the week", () => {
    const week = makeWeek();
    const visible = pickMobileVisibleDays(week, "2026-10-01", 1, dayKey);
    expect(visible.map((d) => d.date.getDate())).toEqual([22]);
  });
});
