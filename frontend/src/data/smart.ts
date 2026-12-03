/** Smart lists and section grouping, as in Apple's Reminders. */
import {
  type Clock,
  addDays,
  dayKey,
  daysBetween,
  dueDay,
  dueHour,
  formatMonth,
  formatWeekday,
} from "./dates";
import type { Reminder, ReminderList, Snapshot } from "./model";

export type SmartListId = "today" | "scheduled" | "all" | "flagged" | "completed";

export const SMART_LISTS: SmartListId[] = ["today", "scheduled", "all", "flagged", "completed"];

export interface Section {
  /** Stable key for rendering. */
  key: string;
  /** Translated heading; empty string means no heading. */
  title: string;
  /** Set when the section belongs to a user list (the "All" view). */
  list?: ReminderList;
  /** Set for a section of a user list. */
  sectionId?: string;
  reminders: Reminder[];
}

type T = (key: string, params?: Record<string, string | number>) => string;

const open = (r: Reminder) => !r.completed;

/** Sort as the reminders appear in their lists. */
export function byListOrder(snapshot: Snapshot): (a: Reminder, b: Reminder) => number {
  const listOrder = new Map(snapshot.lists.map((l) => [l.id, l.order]));
  const parentOrder = new Map(snapshot.reminders.map((r) => [r.id, r.order]));
  return (a, b) =>
    (listOrder.get(a.list_id) ?? 0) - (listOrder.get(b.list_id) ?? 0) ||
    (parentOrder.get(a.parent_id ?? a.id) ?? 0) - (parentOrder.get(b.parent_id ?? b.id) ?? 0) ||
    Number(a.parent_id !== null) - Number(b.parent_id !== null) ||
    a.order - b.order;
}

/** Sort by due moment (all-day first within a day), then list order. */
export function byDue(snapshot: Snapshot, clock: Clock): (a: Reminder, b: Reminder) => number {
  const fallback = byListOrder(snapshot);
  const key = (r: Reminder) => {
    const day = dueDay(r, clock.timeZone) ?? "9999-99-99";
    const time = r.all_day || !r.due ? 0 : new Date(r.due).getTime();
    return [day, time] as const;
  };
  return (a, b) => {
    const [da, ta] = key(a);
    const [db, tb] = key(b);
    return da < db ? -1 : da > db ? 1 : ta - tb || fallback(a, b);
  };
}

export function matches(id: SmartListId, r: Reminder, clock: Clock): boolean {
  switch (id) {
    case "today": {
      const day = dueDay(r, clock.timeZone);
      return open(r) && day !== null && day <= dayKey(clock.now, clock.timeZone);
    }
    case "scheduled":
      return open(r) && r.due !== null;
    case "all":
      return open(r);
    case "flagged":
      return open(r) && r.flagged;
    case "completed":
      return r.completed;
  }
}

export function smartCount(id: SmartListId, snapshot: Snapshot, clock: Clock): number {
  return snapshot.reminders.filter((r) => matches(id, r, clock)).length;
}

export function listCount(list: ReminderList, snapshot: Snapshot): number {
  return snapshot.reminders.filter((r) => r.list_id === list.id && open(r)).length;
}

/** Reminders of a user list: top-level in order, each followed by its subtasks. */
export function listReminders(list: ReminderList, snapshot: Snapshot, showCompleted: boolean): Reminder[] {
  const sort = byListOrder(snapshot);
  return snapshot.reminders
    .filter((r) => r.list_id === list.id && (showCompleted || open(r)))
    .sort(sort);
}

/** Build the sections of a smart list. */
export function smartSections(
  id: SmartListId,
  snapshot: Snapshot,
  clock: Clock,
  t: T,
): Section[] {
  const items = snapshot.reminders.filter((r) => matches(id, r, clock));
  switch (id) {
    case "today":
      return todaySections(items, snapshot, clock, t);
    case "scheduled":
      return scheduledSections(items, snapshot, clock, t);
    case "all":
      return snapshot.lists
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((list) => ({
          key: list.id,
          title: list.name,
          list,
          reminders: items.filter((r) => r.list_id === list.id).sort(byListOrder(snapshot)),
        }));
    case "flagged":
      return [{ key: "flagged", title: "", reminders: items.sort(byListOrder(snapshot)) }];
    case "completed":
      return completedSections(items, clock, t);
  }
}

function todaySections(items: Reminder[], snapshot: Snapshot, clock: Clock, t: T): Section[] {
  const today = dayKey(clock.now, clock.timeZone);
  const sorted = items.sort(byDue(snapshot, clock));
  // All-day reminders come first without a heading, as in Apple's Today.
  const sections: Section[] = [
    { key: "all_day", title: "", reminders: [] },
    { key: "overdue", title: t("section.overdue"), reminders: [] },
    { key: "morning", title: t("section.morning"), reminders: [] },
    { key: "afternoon", title: t("section.afternoon"), reminders: [] },
    { key: "tonight", title: t("section.tonight"), reminders: [] },
  ];
  const [allDay, overdue, morning, afternoon, tonight] = sections;
  for (const r of sorted) {
    const day = dueDay(r, clock.timeZone)!;
    const hour = dueHour(r, clock.timeZone);
    if (day < today) overdue.reminders.push(r);
    else if (hour === null) allDay.reminders.push(r);
    else if (hour < 12) morning.reminders.push(r);
    else if (hour < 17) afternoon.reminders.push(r);
    else tonight.reminders.push(r);
  }
  return sections;
}

function scheduledSections(items: Reminder[], snapshot: Snapshot, clock: Clock, t: T): Section[] {
  const today = dayKey(clock.now, clock.timeZone);
  const sorted = items.sort(byDue(snapshot, clock));
  const sections = new Map<string, Section>();
  const add = (key: string, title: string, r?: Reminder) => {
    let section = sections.get(key);
    if (!section) {
      section = { key, title, reminders: [] };
      sections.set(key, section);
    }
    if (r) section.reminders.push(r);
  };
  // Today and the next six days always show, so there is room to add.
  add("overdue", t("section.overdue"));
  add(today, t("date.today"));
  add(addDays(today, 1), t("date.tomorrow"));
  for (let i = 2; i < 7; i++) add(addDays(today, i), formatWeekday(addDays(today, i), clock));
  const restKey = "rest-of-month";
  for (const r of sorted) {
    const day = dueDay(r, clock.timeZone)!;
    const diff = daysBetween(today, day);
    if (diff < 0) add("overdue", "", r);
    else if (diff < 7) add(day, "", r);
    else if (day.slice(0, 7) === today.slice(0, 7))
      add(restKey, t("section.rest_of_month", { month: formatMonth(today, clock, false) }), r);
    else
      add(
        day.slice(0, 7),
        formatMonth(day, clock, day.slice(0, 4) !== today.slice(0, 4)),
        r,
      );
  }
  const overdue = sections.get("overdue")!;
  if (overdue.reminders.length === 0) sections.delete("overdue");
  return [...sections.values()];
}

function completedSections(items: Reminder[], clock: Clock, t: T): Section[] {
  const today = dayKey(clock.now, clock.timeZone);
  const sorted = items.sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
  const sections = new Map<string, Section>();
  for (const r of sorted) {
    const day = r.completed_at ? dayKey(new Date(r.completed_at), clock.timeZone) : today;
    const diff = daysBetween(day, today);
    let key: string;
    let title: string;
    if (diff <= 0) [key, title] = ["today", t("date.today")];
    else if (diff === 1) [key, title] = ["yesterday", t("date.yesterday")];
    else if (diff < 7) [key, title] = ["week", t("section.previous_7_days")];
    else if (diff < 30) [key, title] = ["month", t("section.previous_30_days")];
    else [key, title] = [day.slice(0, 7), formatMonth(day, clock, day.slice(0, 4) !== today.slice(0, 4))];
    if (!sections.has(key)) sections.set(key, { key, title, reminders: [] });
    sections.get(key)!.reminders.push(r);
  }
  return [...sections.values()];
}

/** Case-insensitive search in title, notes and tags. */
export function search(snapshot: Snapshot, query: string): Section[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const hits = snapshot.reminders.filter(
    (r) =>
      r.title.toLocaleLowerCase().includes(q) ||
      r.notes.toLocaleLowerCase().includes(q) ||
      r.tags.some((tag) => tag.toLocaleLowerCase().includes(q.replace(/^#/, ""))),
  );
  const sort = byListOrder(snapshot);
  return snapshot.lists
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((list) => ({
      key: list.id,
      title: list.name,
      list,
      reminders: hits.filter((r) => r.list_id === list.id).sort(sort),
    }))
    .filter((s) => s.reminders.length > 0);
}

/**
 * Group a user list into its sections. Reminders without a (known) section
 * come first in an untitled section; subtasks stay with their parent.
 */
export function listSections(list: ReminderList, reminders: Reminder[]): Section[] {
  const known = new Set(list.sections.map((s) => s.id));
  const sectionOf = new Map<string, string | null>();
  for (const r of reminders) {
    if (r.parent_id === null) sectionOf.set(r.id, r.section_id && known.has(r.section_id) ? r.section_id : null);
  }
  const keyOf = (id: string | null) => (id === null ? list.id : `section:${id}`);
  const sections: Section[] = [
    { key: keyOf(null), title: "", list, reminders: [] },
    ...list.sections.map((s) => ({ key: keyOf(s.id), title: s.name, list, sectionId: s.id, reminders: [] })),
  ];
  const byKey = new Map(sections.map((s) => [s.key, s]));
  for (const r of reminders) {
    const section = sectionOf.get(r.parent_id ?? r.id) ?? null;
    byKey.get(keyOf(section))!.reminders.push(r);
  }
  return sections;
}
