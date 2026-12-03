/** Repeat presets offered in the detail sheet, and RRULE descriptions. */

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

/** Return the preset key for a rule, "custom" for others, "never" for none. */
export function repeatKey(rule: string | null): string {
  if (!rule) return "never";
  const normalized = rule.toUpperCase();
  return REPEAT_PRESETS.find((p) => p.rule === normalized)?.key ?? "custom";
}

export function presetRule(key: string): string | null {
  return REPEAT_PRESETS.find((p) => p.key === key)?.rule ?? null;
}
