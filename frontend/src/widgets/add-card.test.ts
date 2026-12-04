import { describe, expect, it } from "vitest";

import { reminder } from "../data/fixtures";
import type { ReminderList } from "../data/model";
import { suggestions } from "./add-card";

const list = { id: "l1", name: "Indkøb" } as ReminderList;

describe("quick add suggestions", () => {
  it("offers earlier items, newest first, without duplicates or open ones", () => {
    const items = [
      reminder("l1", "Mælk", { id: "a", completed: true, completed_at: "2027-01-03T10:00:00Z" }),
      reminder("l1", "mælk", { id: "b", completed: true, completed_at: "2027-01-01T10:00:00Z" }),
      reminder("l1", "Æg", { id: "c", completed: true, completed_at: "2027-01-04T10:00:00Z" }),
      reminder("l1", "Smør", { id: "d", completed: true, completed_at: "2027-01-02T10:00:00Z" }),
      reminder("l1", "Smør", { id: "e", completed: false }),
      reminder("l2", "Kaffe", { id: "f", completed: true, completed_at: "2027-01-05T10:00:00Z" }),
      reminder("l1", "Sub", { id: "g", completed: true, parent_id: "c", completed_at: "2027-01-05T10:00:00Z" }),
    ];
    expect(suggestions(items, list, 8).map((r) => r.id)).toEqual(["c", "a"]);
    expect(suggestions(items, list, 1).map((r) => r.id)).toEqual(["c"]);
  });
});
