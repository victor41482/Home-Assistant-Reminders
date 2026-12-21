import { describe, expect, it } from "vitest";

import { EMPTY_QUERY, allTags, filterCount, filterSections, matchesQuery } from "./filters";
import { list, reminder, snapshot } from "./fixtures";
import type { FilterQuery, SavedFilter } from "./model";

const clock = { now: new Date("2027-01-04T10:00:00+01:00"), timeZone: "Europe/Copenhagen", language: "da" };

const inbox = list("l1", "Påmindelser", 0);
const shop = list("l2", "Indkøb", 1);

const data = snapshot(
  [inbox, shop],
  [
    reminder("l1", "Forfalden", { due: "2027-01-02", tags: ["Køkken"], priority: "high" }),
    reminder("l1", "I dag", { due: "2027-01-04", flagged: true }),
    reminder("l1", "Om tre dage", { due: "2027-01-07", tags: ["køkken", "weekend"] }),
    reminder("l2", "Om ti dage", { due: "2027-01-14", priority: "low" }),
    reminder("l2", "Uden dato", { tags: ["Weekend"] }),
    reminder("l2", "Færdig", { completed: true, due: "2027-01-02" }),
  ],
);

const query = (extra: Partial<FilterQuery>): FilterQuery => ({ ...EMPTY_QUERY, ...extra });
const titles = (q: FilterQuery) =>
  data.reminders.filter((r) => matchesQuery(q, r, clock)).map((r) => r.title);

describe("saved filters", () => {
  it("never matches completed reminders", () => {
    expect(titles(EMPTY_QUERY)).not.toContain("Færdig");
    expect(titles(EMPTY_QUERY)).toHaveLength(5);
  });

  it("filters by due date", () => {
    expect(titles(query({ due: "overdue" }))).toEqual(["Forfalden"]);
    expect(titles(query({ due: "today" }))).toEqual(["Forfalden", "I dag"]);
    expect(titles(query({ due: "week" }))).toEqual(["Forfalden", "I dag", "Om tre dage"]);
    expect(titles(query({ due: "none" }))).toEqual(["Uden dato"]);
  });

  it("requires all tags, ignoring case", () => {
    expect(titles(query({ tags: ["køkken"] }))).toEqual(["Forfalden", "Om tre dage"]);
    expect(titles(query({ tags: ["KØKKEN", "weekend"] }))).toEqual(["Om tre dage"]);
  });

  it("filters by list, flag and priority", () => {
    expect(titles(query({ list_ids: ["l2"] }))).toEqual(["Om ti dage", "Uden dato"]);
    expect(titles(query({ flagged: true }))).toEqual(["I dag"]);
    expect(titles(query({ flagged: false })).length).toBe(4);
    expect(titles(query({ min_priority: "low" }))).toEqual(["Forfalden", "Om ti dage"]);
    expect(titles(query({ min_priority: "high" }))).toEqual(["Forfalden"]);
  });

  it("combines conditions", () => {
    expect(titles(query({ tags: ["køkken"], due: "overdue", min_priority: "medium" }))).toEqual(["Forfalden"]);
  });

  it("counts and groups by list", () => {
    const filter: SavedFilter = {
      id: "f1",
      name: "Denne uge",
      color: "#0088FF",
      icon: "mdi:calendar",
      query: query({ due: "week" }),
      order: 0,
    };
    expect(filterCount(filter, data, clock)).toBe(3);
    const sections = filterSections(filter, data, clock);
    expect(sections.map((s) => s.key)).toEqual(["l1"]);
    expect(sections[0].reminders.map((r) => r.title)).toEqual(["Forfalden", "I dag", "Om tre dage"]);
  });

  it("lists tags, most used first", () => {
    expect(allTags(data)).toEqual(["Køkken", "weekend"]);
  });
});
