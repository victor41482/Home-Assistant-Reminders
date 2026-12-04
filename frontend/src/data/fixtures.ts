/** Test and preview fixtures. */
import type { Reminder, ReminderList, Snapshot } from "./model";

export function list(id: string, name: string, order = 0, color = "#0088FF"): ReminderList {
  return {
    id,
    name,
    color,
    icon: "mdi:format-list-bulleted",
    order,
    sections: [],
    created: "2027-01-01T00:00:00+00:00",
    updated: "2027-01-01T00:00:00+00:00",
  };
}

let seq = 0;

export function reminder(listId: string, title: string, extra: Partial<Reminder> = {}): Reminder {
  seq += 1;
  const due = extra.due ?? null;
  return {
    id: `r${seq}`,
    list_id: listId,
    title,
    notes: "",
    due,
    all_day: due !== null && !due.includes("T"),
    priority: "none",
    flagged: false,
    tags: [],
    url: null,
    parent_id: null,
    recurrence: null,
    location_trigger: null,
    section_id: null,
    early_alert: null,
    completed: false,
    completed_at: null,
    snoozed_until: null,
    order: seq,
    created: "2027-01-01T00:00:00+00:00",
    updated: "2027-01-01T00:00:00+00:00",
    ...extra,
  };
}

export function snapshot(lists: ReminderList[], reminders: Reminder[]): Snapshot {
  return { lists, reminders };
}
