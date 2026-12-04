/**
 * Date helpers. "Today" is always computed in Home Assistant's time zone,
 * so the card agrees with the backend's alerts regardless of the browser.
 */
import type { Reminder } from "./model";

export interface Clock {
  now: Date;
  timeZone: string;
  language: string;
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** Return "YYYY-MM-DD" of an instant in a time zone. */
export function dayKey(instant: Date, timeZone: string): string {
  let fmt = dayFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormatters.set(timeZone, fmt);
  }
  return fmt.format(instant);
}

/** Whole days from day ``a`` to day ``b`` (both "YYYY-MM-DD"). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

export function addDays(day: string, days: number): string {
  return new Date(toUtc(day) + days * 86_400_000).toISOString().slice(0, 10);
}

function toUtc(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** ISO weekday 1 (Monday) .. 7 (Sunday) of a "YYYY-MM-DD" day. */
export function weekday(day: string): number {
  const js = new Date(toUtc(day)).getUTCDay();
  return js === 0 ? 7 : js;
}

/** The local day a reminder is due, or null. */
export function dueDay(reminder: Reminder, timeZone: string): string | null {
  if (!reminder.due) return null;
  if (reminder.all_day) return reminder.due;
  return dayKey(new Date(reminder.due), timeZone);
}

/** Local hour (0-23) of a timed reminder, or null for all-day/no due. */
export function dueHour(reminder: Reminder, timeZone: string): number | null {
  if (!reminder.due || reminder.all_day) return null;
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hourCycle: "h23",
  }).format(new Date(reminder.due));
  return Number(hour);
}

export function isOverdue(reminder: Reminder, clock: Clock): boolean {
  if (!reminder.due || reminder.completed) return false;
  if (reminder.all_day) return reminder.due < dayKey(clock.now, clock.timeZone);
  return new Date(reminder.due).getTime() < clock.now.getTime();
}

export function formatTime(iso: string, clock: Clock): string {
  return new Intl.DateTimeFormat(clock.language, {
    timeZone: clock.timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Short date like "14.01.2027" (Danish) for a "YYYY-MM-DD" day. */
export function formatShortDate(day: string, clock: Clock, withYear: boolean): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(clock.language, {
    timeZone: "UTC",
    day: "numeric",
    month: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatWeekday(day: string, clock: Clock): string {
  const [y, m, d] = day.split("-").map(Number);
  return capitalize(
    new Intl.DateTimeFormat(clock.language, { timeZone: "UTC", weekday: "long" }).format(
      new Date(Date.UTC(y, m - 1, d)),
    ),
  );
}

export function formatMonth(day: string, clock: Clock, withYear: boolean): string {
  const [y, m] = day.split("-").map(Number);
  return capitalize(
    new Intl.DateTimeFormat(clock.language, {
      timeZone: "UTC",
      month: "long",
      ...(withYear ? { year: "numeric" } : {}),
    }).format(new Date(Date.UTC(y, m - 1, 1))),
  );
}

export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/**
 * Relative due text as Apple shows it under a reminder:
 * "I dag", "I morgen 08.00", "I går", "Mandag", "14.01.2027".
 */
export function formatDue(
  reminder: Reminder,
  clock: Clock,
  t: (key: string) => string,
): string {
  const day = dueDay(reminder, clock.timeZone);
  if (!day || !reminder.due) return "";
  const today = dayKey(clock.now, clock.timeZone);
  const diff = daysBetween(today, day);
  let text: string;
  if (diff === 0) text = t("date.today");
  else if (diff === 1) text = t("date.tomorrow");
  else if (diff === -1) text = t("date.yesterday");
  else if (diff > 1 && diff < 7) text = formatWeekday(day, clock);
  else text = formatShortDate(day, clock, day.slice(0, 4) !== today.slice(0, 4));
  if (!reminder.all_day) text += ` ${formatTime(reminder.due, clock)}`;
  return text;
}

/** Local day ("YYYY-MM-DD") and time ("HH:MM") of a due value in a time zone. */
export function localParts(
  due: string,
  allDay: boolean,
  timeZone: string,
): { day: string; time: string | null } {
  if (allDay) return { day: due.slice(0, 10), time: null };
  const instant = new Date(due);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
  return { day: dayKey(instant, timeZone), time };
}

/** Build the due value sent to the backend (naive local time is localized there). */
export function composeDue(day: string | null, time: string | null): string | null {
  if (!day) return null;
  return time ? `${day}T${time}:00` : day;
}

/** Long date like "Mandag 4. januar 2027". */
export function formatLongDate(day: string, clock: Clock): string {
  const [y, m, d] = day.split("-").map(Number);
  return capitalize(
    new Intl.DateTimeFormat(clock.language, {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(Date.UTC(y, m - 1, d))),
  );
}

/** Format "HH:MM" in the UI language. */
export function formatClock(time: string, clock: Clock): string {
  const [h, m] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(clock.language, {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

/** Quick date choices: today, tomorrow, this weekend (Saturday), next week (Monday). */
export function quickDays(today: string): { key: string; day: string }[] {
  const wd = weekday(today);
  const saturday = wd === 7 ? 6 : 6 - wd;
  return [
    { key: "today", day: today },
    { key: "tomorrow", day: addDays(today, 1) },
    { key: "weekend", day: addDays(today, saturday) },
    { key: "next_week", day: addDays(today, 8 - wd) },
  ];
}
