import { describe, expect, it } from "vitest";

import { list, reminder, snapshot } from "./fixtures";
import { listReminders, search, smartCount, smartSections } from "./smart";

const clock = { now: new Date("2027-01-04T10:00:00+01:00"), timeZone: "Europe/Copenhagen", language: "da" };
const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${Object.values(params).join(",")}` : key;

const inbox = list("l1", "Påmindelser", 0);
const shop = list("l2", "Indkøb", 1, "#FF8D28");

const data = snapshot(
  [shop, inbox].sort((a, b) => b.order - a.order),
  [
    reminder("l1", "Forfalden", { due: "2027-01-02" }),
    reminder("l1", "Hele dagen", { due: "2027-01-04" }),
    reminder("l1", "Morgen", { due: "2027-01-04T08:00:00+01:00" }),
    reminder("l1", "Aften", { due: "2027-01-04T19:00:00+01:00" }),
    reminder("l1", "Eftermiddag", { due: "2027-01-04T13:00:00+01:00" }),
    reminder("l2", "I morgen", { due: "2027-01-05", flagged: true }),
    reminder("l2", "Senere i januar", { due: "2027-01-20" }),
    reminder("l2", "Marts", { due: "2027-03-02" }),
    reminder("l2", "Næste år", { due: "2028-01-02" }),
    reminder("l2", "Uden dato"),
    reminder("l1", "Færdig i dag", { completed: true, completed_at: "2027-01-04T09:00:00+01:00" }),
    reminder("l1", "Færdig sidste måned", { completed: true, completed_at: "2026-11-20T09:00:00+01:00" }),
  ],
);

const titles = (sections: { key: string; reminders: { title: string }[] }[]) =>
  Object.fromEntries(sections.map((s) => [s.key, s.reminders.map((r) => r.title)]));

describe("smart lists", () => {
  it("counts like Apple", () => {
    expect(smartCount("today", data, clock)).toBe(5);
    expect(smartCount("scheduled", data, clock)).toBe(9);
    expect(smartCount("all", data, clock)).toBe(10);
    expect(smartCount("flagged", data, clock)).toBe(1);
    expect(smartCount("completed", data, clock)).toBe(2);
  });

  it("splits Today into overdue, all-day and parts of the day", () => {
    expect(titles(smartSections("today", data, clock, t))).toEqual({
      overdue: ["Forfalden"],
      all_day: ["Hele dagen"],
      morning: ["Morgen"],
      afternoon: ["Eftermiddag"],
      tonight: ["Aften"],
    });
  });

  it("groups Scheduled by day, rest of month and month", () => {
    const sections = smartSections("scheduled", data, clock, t);
    expect(sections.map((s) => s.title)).toEqual([
      "section.overdue",
      "date.today",
      "date.tomorrow",
      "Onsdag",
      "Torsdag",
      "Fredag",
      "Lørdag",
      "Søndag",
      "section.rest_of_month:Januar",
      "Marts",
      "Januar 2028",
    ]);
    expect(titles(sections)["2027-01-04"]).toEqual(["Hele dagen", "Morgen", "Eftermiddag", "Aften"]);
  });

  it("groups All by list in list order", () => {
    const sections = smartSections("all", data, clock, t);
    expect(sections.map((s) => s.title)).toEqual(["Påmindelser", "Indkøb"]);
  });

  it("groups Completed by completion date, newest first", () => {
    expect(smartSections("completed", data, clock, t).map((s) => s.key)).toEqual(["today", "2026-11"]);
  });

  it("keeps subtasks right after their parent", () => {
    const parent = reminder("l1", "Pak", { order: 0 });
    const data2 = snapshot(
      [inbox],
      [
        reminder("l1", "Andet", { order: 1 }),
        reminder("l1", "Tandbørste", { parent_id: parent.id, order: 0 }),
        parent,
      ],
    );
    expect(listReminders(inbox, data2, false).map((r) => r.title)).toEqual(["Pak", "Tandbørste", "Andet"]);
  });

  it("searches titles, notes and tags", () => {
    const data2 = snapshot(
      [inbox],
      [
        reminder("l1", "Ring til tandlægen"),
        reminder("l1", "Køb", { notes: "Tandpasta" }),
        reminder("l1", "Løb", { tags: ["sundhed"] }),
      ],
    );
    expect(search(data2, "tand")[0].reminders.map((r) => r.title)).toEqual(["Ring til tandlægen", "Køb"]);
    expect(search(data2, "#sund")[0].reminders.map((r) => r.title)).toEqual(["Løb"]);
    expect(search(data2, " ")).toEqual([]);
  });
});

import { listSections } from "./smart";

describe("listSections", () => {
  it("groups by section with subtasks under their parent", () => {
    const l = { ...list("l", "Indkøb"), sections: [{ id: "s1", name: "Frugt" }] };
    const a = reminder("l", "Brød");
    const b = reminder("l", "Æbler", { section_id: "s1" });
    const c = reminder("l", "Røde", { parent_id: b.id });
    const d = reminder("l", "Ukendt", { section_id: "gone" });
    const sections = listSections(l, [a, b, c, d]);
    expect(sections.map((s) => [s.title, s.reminders.map((r) => r.title)])).toEqual([
      ["", ["Brød", "Ukendt"]],
      ["Frugt", ["Æbler", "Røde"]],
    ]);
    expect(sections[1].sectionId).toBe("s1");
  });
});
