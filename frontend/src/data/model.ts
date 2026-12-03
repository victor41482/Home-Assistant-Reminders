/** Data shapes sent by the ha_reminders WebSocket API (see models.py). */

export type Priority = "none" | "low" | "medium" | "high";

export interface LocationTrigger {
  zone: string;
  event: "enter" | "leave";
  person: string | null;
}

export interface ReminderList {
  id: string;
  name: string;
  color: string;
  icon: string;
  order: number;
  created: string;
  updated: string;
}

export interface Reminder {
  id: string;
  list_id: string;
  title: string;
  notes: string;
  /** "YYYY-MM-DD" for all-day, otherwise an ISO datetime with offset. */
  due: string | null;
  all_day: boolean;
  priority: Priority;
  flagged: boolean;
  tags: string[];
  url: string | null;
  parent_id: string | null;
  recurrence: string | null;
  location_trigger: LocationTrigger | null;
  completed: boolean;
  completed_at: string | null;
  snoozed_until: string | null;
  order: number;
  created: string;
  updated: string;
}

export interface Snapshot {
  lists: ReminderList[];
  reminders: Reminder[];
}
