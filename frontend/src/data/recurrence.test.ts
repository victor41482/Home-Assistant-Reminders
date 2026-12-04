import { describe, expect, it } from "vitest";

import { translator } from "../localize";
import {
  buildSpec,
  describeRule,
  parseSpec,
  repeatKey,
  splitRule,
  untilDay,
  untilValue,
  withEnd,
} from "./recurrence";

const TZ = "Europe/Copenhagen";
const clock = { now: new Date("2027-01-04T10:00:00Z"), timeZone: TZ, language: "da" };

describe("recurrence", () => {
  it("recognizes presets with and without an end", () => {
    expect(repeatKey(null)).toBe("never");
    expect(repeatKey("FREQ=WEEKLY")).toBe("weekly");
    expect(repeatKey("FREQ=WEEKLY;UNTIL=20270131T225959Z", TZ)).toBe("weekly");
    expect(repeatKey("FREQ=WEEKLY;COUNT=3")).toBe("weekly");
    expect(repeatKey("FREQ=WEEKLY;INTERVAL=3")).toBe("custom");
  });

  it("writes the end of the local day as UTC UNTIL", () => {
    expect(untilValue("2027-01-31", TZ)).toBe("20270131T225959Z");
    // Summer time: UTC+2.
    expect(untilValue("2027-07-01", TZ)).toBe("20270701T215959Z");
    expect(untilDay("20270131T225959Z", TZ)).toBe("2027-01-31");
    expect(untilDay("20270131T235959", TZ)).toBe("2027-01-31");
    expect(untilDay("20270131", TZ)).toBe("2027-01-31");
  });

  it("splits and joins the end", () => {
    const rule = withEnd("FREQ=DAILY", { kind: "date", day: "2027-01-31" }, TZ);
    expect(rule).toBe("FREQ=DAILY;UNTIL=20270131T225959Z");
    expect(splitRule(rule, TZ)).toEqual({ base: "FREQ=DAILY", end: { kind: "date", day: "2027-01-31" } });
    expect(splitRule("FREQ=DAILY;COUNT=4", TZ).end).toEqual({ kind: "count", count: 4 });
    expect(withEnd("FREQ=DAILY", { kind: "never" }, TZ)).toBe("FREQ=DAILY");
  });

  it("parses and builds custom rules", () => {
    expect(parseSpec("FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,MO")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      byDay: ["WE", "MO"],
    });
    // The editor is hidden for these, so their extra parts are kept.
    expect(parseSpec("FREQ=MONTHLY;BYMONTHDAY=15")).toBeNull();
    expect(parseSpec("FREQ=MONTHLY;BYDAY=1MO")).toBeNull();
    expect(buildSpec({ freq: "WEEKLY", interval: 2, byDay: ["WE", "MO"] })).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE");
    expect(buildSpec({ freq: "WEEKLY", interval: 1, byDay: ["MO", "TU", "WE", "TH", "FR"] })).toBe(
      "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    );
    expect(buildSpec({ freq: "DAILY", interval: 1, byDay: ["MO"] })).toBe("FREQ=DAILY");
  });

  it("describes rules", () => {
    const t = translator("da");
    expect(describeRule("FREQ=WEEKLY;UNTIL=20270131T225959Z", t, clock)).toBe("Ugentligt");
    expect(describeRule("FREQ=DAILY;INTERVAL=3", t, clock)).toBe("Hver 3. dag");
    expect(describeRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR", t, clock)).toBe("Hver 2. uge på man, ons og fre");
    expect(describeRule("FREQ=MONTHLY;BYMONTHDAY=15", t, clock)).toBe("Tilpasset");
  });
});
