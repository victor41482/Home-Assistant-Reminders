/** Saved filters: user-defined smart lists, evaluated in the card. */
import { type Clock, addDays, dayKey, dueDay } from "./dates";
import type { FilterQuery, Priority, Reminder, SavedFilter, Snapshot } from "./model";
import { type Section, byDue, byListOrder } from "./smart";

export const EMPTY_QUERY: FilterQuery = {
  list_ids: [],
  tags: [],
  due: "any",
  flagged: null,
  min_priority: "none",
};

const PRIORITY_RANK: Record<Priority, number> = { none: 0, low: 1, medium: 2, high: 3 };

const sameTag = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** True if an open reminder satisfies every condition of the query. */
export function matchesQuery(query: FilterQuery, r: Reminder, clock: Clock): boolean {
  if (r.completed) return false;
  if (query.list_ids.length > 0 && !query.list_ids.includes(r.list_id)) return false;
  if (!query.tags.every((tag) => r.tags.some((own) => sameTag(own, tag)))) return false;
  if (query.flagged !== null && r.flagged !== query.flagged) return false;
  if (PRIORITY_RANK[r.priority] < PRIORITY_RANK[query.min_priority]) return false;
  const day = dueDay(r, clock.timeZone);
  const today = dayKey(clock.now, clock.timeZone);
  switch (query.due) {
    case "any":
      return true;
    case "none":
      return day === null;
    case "overdue":
      return day !== null && day < today;
    case "today":
      return day !== null && day <= today;
    case "week":
      return day !== null && day <= addDays(today, 6);
  }
}

export function filterReminders(filter: SavedFilter, snapshot: Snapshot, clock: Clock): Reminder[] {
  return snapshot.reminders.filter((r) => matchesQuery(filter.query, r, clock));
}

export function filterCount(filter: SavedFilter, snapshot: Snapshot, clock: Clock): number {
  return filterReminders(filter, snapshot, clock).length;
}

/** A filter's reminders grouped by list, soonest first within each list. */
export function filterSections(filter: SavedFilter, snapshot: Snapshot, clock: Clock): Section[] {
  const items = filterReminders(filter, snapshot, clock);
  const sort = filter.query.due === "any" || filter.query.due === "none" ? byListOrder(snapshot) : byDue(snapshot, clock);
  return snapshot.lists
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((list) => ({
      key: list.id,
      title: list.name,
      list,
      reminders: items.filter((r) => r.list_id === list.id).sort(sort),
    }))
    .filter((s) => s.reminders.length > 0);
}

/** All tags in use, most used first. */
export function allTags(snapshot: Snapshot): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const r of snapshot.reminders) {
    for (const tag of r.tags) {
      const key = tag.toLocaleLowerCase();
      const entry = counts.get(key) ?? { name: tag, n: 0 };
      entry.n += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((e) => e.name);
}
