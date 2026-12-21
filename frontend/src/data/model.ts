/** Data shapes sent by the ha_reminders WebSocket API (see models.py). */

export type Priority = "none" | "low" | "medium" | "high";

export interface LocationTrigger {
  zone: string;
  event: "enter" | "leave";
  person: string | null;
}

export interface ListSection {
  id: string;
  name: string;
}

export interface ReminderList {
  id: string;
  name: string;
  color: string;
  icon: string;
  order: number;
  created: string;
  updated: string;
  /** Sections in display order (reminders without one come first). */
  sections: ListSection[];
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
  section_id: string | null;
  /** Minutes before the due time for an extra alert. */
  early_alert: number | null;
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
  templates?: ListTemplate[];
  filters?: SavedFilter[];
}

export interface TemplateItem {
  title: string;
  notes: string;
  priority: Priority;
  flagged: boolean;
  tags: string[];
  /** Name of a section of the template. */
  section: string | null;
  subtasks: string[];
}

/** A reusable list (sections and reminders without dates). */
export interface ListTemplate {
  id: string;
  name: string;
  color: string;
  icon: string;
  sections: string[];
  items: TemplateItem[];
}

export type FilterDue = "any" | "overdue" | "today" | "week" | "none";

export interface FilterQuery {
  /** Any of these lists; empty means all lists. */
  list_ids: string[];
  /** Reminders with all of these tags. */
  tags: string[];
  due: FilterDue;
  flagged: boolean | null;
  /** At least this priority. */
  min_priority: Priority;
}

/** A user-defined smart list. */
export interface SavedFilter {
  id: string;
  name: string;
  color: string;
  icon: string;
  query: FilterQuery;
  order: number;
}
