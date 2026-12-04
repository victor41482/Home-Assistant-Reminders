import { describe, expect, it } from "vitest";

import { addDays, dayKey, daysBetween, dueDay, formatDue, isOverdue, quickDays, weekday } from "./dates";
import { reminder } from "./fixtures";

const clock = {
  // 23:30 UTC on 3 Jan is already 4 Jan in Copenhagen.
  now: new Date("2027-01-03T23:30:00Z"),
  timeZone: "Europe/Copenhagen",
  language: "da",
};
const t = (key: string) => ({ "date.today": "I dag", "date.tomorrow": "I morgen", "date.yesterday": "I går" })[key] ?? key;

describe("dates", () => {
  it("computes today in Home Assistant's time zone", () => {
    expect(dayKey(clock.now, clock.timeZone)).toBe("2027-01-04");
    expect(dayKey(clock.now, "America/New_York")).toBe("2027-01-03");
  });

  it("does day arithmetic across month and DST", () => {
    expect(daysBetween("2027-01-30", "2027-02-02")).toBe(3);
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(weekday("2027-01-04")).toBe(1);
    expect(weekday("2027-01-10")).toBe(7);
  });

  it("finds the local due day of timed reminders", () => {
    const r = reminder("l", "x", { due: "2027-01-04T00:30:00+01:00" });
    expect(dueDay(r, clock.timeZone)).toBe("2027-01-04");
    expect(dueDay(reminder("l", "y", { due: "2027-01-05" }), clock.timeZone)).toBe("2027-01-05");
  });

  it("formats relative due text", () => {
    expect(formatDue(reminder("l", "a", { due: "2027-01-04" }), clock, t)).toBe("I dag");
    expect(formatDue(reminder("l", "b", { due: "2027-01-05T08:00:00+01:00" }), clock, t)).toBe(
      "I morgen 08.00",
    );
    expect(formatDue(reminder("l", "c", { due: "2027-01-03" }), clock, t)).toBe("I går");
    expect(formatDue(reminder("l", "d", { due: "2027-01-07" }), clock, t)).toBe("Torsdag");
    expect(formatDue(reminder("l", "e", { due: "2027-02-14" }), clock, t)).toBe("14.2");
    expect(formatDue(reminder("l", "f", { due: "2028-02-14" }), clock, t)).toBe("14.2.2028");
  });

  it("knows what is overdue", () => {
    expect(isOverdue(reminder("l", "a", { due: "2027-01-03" }), clock)).toBe(true);
    expect(isOverdue(reminder("l", "b", { due: "2027-01-04" }), clock)).toBe(false);
    expect(isOverdue(reminder("l", "c", { due: "2027-01-04T00:15:00+01:00" }), clock)).toBe(true);
    expect(isOverdue(reminder("l", "d", { due: "2027-01-03", completed: true }), clock)).toBe(false);
  });
});

import { composeDue, localParts } from "./dates";

describe("localParts / composeDue", () => {
  it("splits datetimes in the HA time zone", () => {
    expect(localParts("2027-01-04T07:30:00+00:00", false, "Europe/Copenhagen")).toEqual({
      day: "2027-01-04",
      time: "08:30",
    });
    expect(localParts("2027-01-04", true, "Europe/Copenhagen")).toEqual({ day: "2027-01-04", time: null });
  });
  it("composes naive values", () => {
    expect(composeDue("2027-01-04", "08:30")).toBe("2027-01-04T08:30:00");
    expect(composeDue("2027-01-04", null)).toBe("2027-01-04");
    expect(composeDue(null, "08:30")).toBeNull();
  });
});

describe("quickDays", () => {
  it("offers today, tomorrow, Saturday and next Monday", () => {
    // 2027-01-06 is a Wednesday.
    expect(quickDays("2027-01-06").map((q) => q.day)).toEqual(["2027-01-06", "2027-01-07", "2027-01-09", "2027-01-11"]);
    // Saturday: the weekend is today; Sunday: next Saturday.
    expect(quickDays("2027-01-09")[2].day).toBe("2027-01-09");
    expect(quickDays("2027-01-10")[2].day).toBe("2027-01-16");
    expect(quickDays("2027-01-10")[3].day).toBe("2027-01-11");
  });
});
