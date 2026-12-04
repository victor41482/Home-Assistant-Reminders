/**
 * Repeat presets, custom repeat rules and their descriptions.
 *
 * A rule is an RRULE without DTSTART. It is split into a base (FREQ,
 * INTERVAL, BYDAY …) and an end (UNTIL or COUNT), so a preset like "Weekly"
 * can still be recognized when it has an end date.
 *
 * An end date is written as the end of that day in Home Assistant's time
 * zone, converted to UTC (``UNTIL=…Z``); the backend turns it back into
 * local wall-clock time.
 */
import type { Clock } from "./dates";
import { dayKey } from "./dates";

export interface RepeatPreset {
  key: string;
  rule: string;
}

export const REPEAT_PRESETS: RepeatPreset[] = [
  { key: "daily", rule: "FREQ=DAILY" },
  { key: "weekdays", rule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
  { key: "weekends", rule: "FREQ=WEEKLY;BYDAY=SA,SU" },
  { key: "weekly", rule: "FREQ=WEEKLY" },
  { key: "biweekly", rule: "FREQ=WEEKLY;INTERVAL=2" },
  { key: "monthly", rule: "FREQ=MONTHLY" },
  { key: "quarterly", rule: "FREQ=MONTHLY;INTERVAL=3" },
  { key: "semiannually", rule: "FREQ=MONTHLY;INTERVAL=6" },
  { key: "yearly", rule: "FREQ=YEARLY" },
];

export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export const FREQS: Freq[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

/** RRULE weekday codes, Monday first. */
export const WEEKDAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export type RepeatEnd = { kind: "never" } | { kind: "date"; day: string } | { kind: "count"; count: number };

/** The parts of a rule the custom editor can show. */
export interface RepeatSpec {
  freq: Freq;
  interval: number;
  byDay: string[];
}

function parts(rule: string): [string, string][] {
  return rule
    .replace(/^RRULE:/i, "")
    .toUpperCase()
    .split(";")
    .filter(Boolean)
    .map((part) => {
      const [key, ...value] = part.split("=");
      return [key, value.join("=")];
    });
}

/** Split a rule into its base and its end. */
export function splitRule(rule: string, timeZone: string): { base: string; end: RepeatEnd } {
  let end: RepeatEnd = { kind: "never" };
  const base: string[] = [];
  for (const [key, value] of parts(rule)) {
    if (key === "UNTIL") end = { kind: "date", day: untilDay(value, timeZone) };
    else if (key === "COUNT") end = { kind: "count", count: Number(value) };
    else base.push(`${key}=${value}`);
  }
  return { base: base.join(";"), end };
}

/** Return a rule with ``end`` added to ``base``. */
export function withEnd(base: string, end: RepeatEnd, timeZone: string): string {
  if (end.kind === "date") return `${base};UNTIL=${untilValue(end.day, timeZone)}`;
  if (end.kind === "count") return `${base};COUNT=${Math.max(1, Math.round(end.count))}`;
  return base;
}

/** Return the preset key for a rule, "custom" for others, "never" for none. */
export function repeatKey(rule: string | null, timeZone = "UTC"): string {
  if (!rule) return "never";
  const { base } = splitRule(rule, timeZone);
  return REPEAT_PRESETS.find((p) => p.rule === base)?.key ?? "custom";
}

export function presetRule(key: string): string | null {
  return REPEAT_PRESETS.find((p) => p.key === key)?.rule ?? null;
}

/** Parse a base rule for the custom editor; null if it uses other parts. */
export function parseSpec(base: string): RepeatSpec | null {
  const spec: RepeatSpec = { freq: "WEEKLY", interval: 1, byDay: [] };
  for (const [key, value] of parts(base)) {
    if (key === "FREQ" && (FREQS as string[]).includes(value)) spec.freq = value as Freq;
    else if (key === "INTERVAL" && /^\d+$/.test(value) && Number(value) >= 1) spec.interval = Number(value);
    else if (key === "BYDAY" && value.split(",").every((d) => WEEKDAY_CODES.includes(d))) spec.byDay = value.split(",");
    else if (key !== "WKST") return null;
  }
  if (spec.byDay.length && spec.freq !== "WEEKLY") return null;
  return spec;
}

/** Build a base rule from the custom editor's values. */
export function buildSpec(spec: RepeatSpec): string {
  const rule = [`FREQ=${spec.freq}`];
  if (spec.interval > 1) rule.push(`INTERVAL=${Math.round(spec.interval)}`);
  if (spec.freq === "WEEKLY" && spec.byDay.length) {
    rule.push(`BYDAY=${WEEKDAY_CODES.filter((d) => spec.byDay.includes(d)).join(",")}`);
  }
  return rule.join(";");
}

/** Offset of a time zone at an instant, in milliseconds. */
function zoneOffset(instant: number, timeZone: string): number {
  const values = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(values.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - instant;
}

/** UNTIL value (UTC) for the end of ``day`` in ``timeZone``. */
export function untilValue(day: string, timeZone: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, 23, 59, 59);
  let utc = wall - zoneOffset(wall, timeZone);
  utc = wall - zoneOffset(utc, timeZone);
  return new Date(utc).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Local day of an UNTIL value (UTC with Z, or local wall-clock time). */
export function untilDay(value: string, timeZone: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(value.toUpperCase());
  if (!match) return value;
  const [, y, m, d, hh, mm, ss, z] = match;
  if (!z) return `${y}-${m}-${d}`;
  return dayKey(new Date(Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss)), timeZone);
}

/** Short weekday name of an RRULE code, in the UI language. */
export function weekdayName(code: string, clock: Clock, style: "short" | "narrow" = "short"): string {
  // 2024-01-01 was a Monday.
  const date = new Date(Date.UTC(2024, 0, 1 + WEEKDAY_CODES.indexOf(code)));
  return new Intl.DateTimeFormat(clock.language, { weekday: style, timeZone: "UTC" }).format(date).replace(".", "");
}

/** Describe a rule for people, e.g. "Hver 2. uge på man og ons". */
export function describeRule(
  rule: string,
  t: (key: string, params?: Record<string, string | number>) => string,
  clock: Clock,
): string {
  const { base } = splitRule(rule, clock.timeZone);
  const preset = REPEAT_PRESETS.find((p) => p.rule === base);
  if (preset) return t(`repeat.${preset.key}`);
  const spec = parseSpec(base);
  if (!spec) return t("repeat.custom");
  const unit = spec.freq.toLowerCase();
  let text = spec.interval === 1 ? t(`repeat.every_${unit}`) : t(`repeat.every_n_${unit}`, { n: spec.interval });
  if (spec.byDay.length) {
    const names = WEEKDAY_CODES.filter((d) => spec.byDay.includes(d)).map((d) => weekdayName(d, clock));
    const joined = names.length > 1 ? `${names.slice(0, -1).join(", ")} ${t("repeat.and")} ${names.at(-1)}` : names[0];
    text += ` ${t("repeat.on_days", { days: joined })}`;
  }
  return text;
}
