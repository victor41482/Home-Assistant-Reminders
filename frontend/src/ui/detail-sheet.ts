import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { styleMap } from "lit/directives/style-map.js";

import { displayColor } from "../data/colors";
import {
  type Clock,
  addDays,
  composeDue,
  dayKey,
  formatClock,
  formatLongDate,
  formatMonth,
  formatShortDate,
  localParts,
  quickDays,
} from "../data/dates";
import type { LocationTrigger, Priority, Reminder, ReminderList, Snapshot } from "../data/model";
import {
  FREQS,
  REPEAT_PRESETS,
  type RepeatEnd,
  type RepeatSpec,
  WEEKDAY_CODES,
  buildSpec,
  describeRule,
  parseSpec,
  presetRule,
  repeatKey,
  splitRule,
  weekdayName,
  withEnd,
} from "../data/recurrence";
import type { Translate } from "../localize";
import type { HomeAssistant } from "../types";
import {
  icon,
  mdiAlarm,
  mdiCalendarBlank,
  mdiChevronLeft,
  mdiChevronRight,
  mdiClockOutline,
  mdiClose,
  mdiFlag,
  mdiFormatListBulleted,
  mdiMapMarker,
  mdiPound,
  mdiRepeat,
} from "./icons";
import { motion, reducedMotion, tokens } from "./styles";

/** Matches --r-close-ms. */
const CLOSE_MS = 240;

export interface DetailResult {
  listId: string;
  /** Fields for reminder/create or the changed fields for reminder/update. */
  changes: Record<string, unknown>;
  delete?: boolean;
  /** Subtask titles to create with a new reminder. */
  subtasks?: string[];
  /** Section in the new list when the reminder moves to another list. */
  sectionId?: string | null;
}

interface Draft {
  title: string;
  notes: string;
  url: string;
  day: string | null;
  time: string | null;
  recurrence: string | null;
  location: LocationTrigger | null;
  tags: string[];
  flagged: boolean;
  priority: Priority;
  listId: string;
  sectionId: string | null;
  earlyAlert: number | null;
}

/** Early reminder choices in minutes (as offered by Apple's app). */
export const EARLY_ALERTS = [5, 15, 30, 60, 120, 1440, 2880, 10080];

const DEFAULT_TIME = "09:00";

@customElement("ha-reminders-detail")
export class ReminderDetail extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public snapshot!: Snapshot;

  @property({ attribute: false }) public reminderId?: string;

  @property({ attribute: false }) public defaults?: Partial<Reminder>;

  @property({ attribute: false }) public t!: Translate;

  @property({ attribute: false }) public clock!: Clock;

  @property({ type: Boolean }) public dark = false;

  @state() private _draft!: Draft;

  @state() private _calendarOpen = false;

  @state() private _timeOpen = false;

  @state() private _month = "";

  @state() private _newSubtasks: string[] = [];

  /** The sheet is sliding down before it closes. */
  @state() private _closing = false;

  /** The custom repeat editor is open. */
  @state() private _repeatOpen = false;

  private _original?: Draft;

  protected willUpdate(changed: PropertyValues): void {
    if (!this._draft || changed.has("reminderId")) this._init();
  }

  private get _reminder(): Reminder | undefined {
    return this.reminderId ? this.snapshot.reminders.find((r) => r.id === this.reminderId) : undefined;
  }

  private _init(): void {
    this._closing = false;
    this._repeatOpen = false;
    const r = { ...(this.defaults ?? {}), ...(this._reminder ?? {}) } as Partial<Reminder>;
    const parts = r.due ? localParts(r.due, r.all_day ?? !r.due.includes("T"), this.clock.timeZone) : null;
    this._draft = {
      title: r.title ?? "",
      notes: r.notes ?? "",
      url: r.url ?? "",
      day: parts?.day ?? null,
      time: parts?.time ?? null,
      recurrence: r.recurrence ?? null,
      location: r.location_trigger ?? null,
      tags: [...(r.tags ?? [])],
      flagged: r.flagged ?? false,
      priority: r.priority ?? "none",
      listId: r.list_id ?? this.snapshot.lists[0]?.id ?? "",
      sectionId: r.section_id ?? null,
      earlyAlert: r.early_alert ?? null,
    };
    this._original = this._reminder ? { ...this._draft, tags: [...this._draft.tags] } : undefined;
    this._month = (this._draft.day ?? dayKey(this.clock.now, this.clock.timeZone)).slice(0, 7);
  }

  private _set<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this._draft = { ...this._draft, [key]: value };
  }

  private get _today(): string {
    return dayKey(this.clock.now, this.clock.timeZone);
  }

  // ------------------------------------------------------------------
  // Result
  // ------------------------------------------------------------------

  private _close(result: DetailResult | null): void {
    if (this._closing) return;
    // Slide the sheet down first, as on iOS; the result is sent after that.
    const send = () => this.dispatchEvent(new CustomEvent("detail-close", { detail: result }));
    if (reducedMotion()) {
      send();
      return;
    }
    this._closing = true;
    window.setTimeout(send, CLOSE_MS);
  }

  private _fields(d: Draft): Record<string, unknown> {
    return {
      title: d.title.trim(),
      notes: d.notes,
      url: d.url.trim() || null,
      due: composeDue(d.day, d.time),
      recurrence: d.day ? d.recurrence : null,
      location_trigger: d.location,
      tags: d.tags,
      flagged: d.flagged,
      priority: d.priority,
      early_alert: d.day ? d.earlyAlert : null,
      section_id: d.sectionId,
    };
  }

  private _done(): void {
    const d = this._draft;
    if (!d.title.trim()) return;
    const fields = this._fields(d);
    if (!this._original) {
      // Only send what is set, so defaults stay on the server.
      const changes = Object.fromEntries(
        Object.entries(fields).filter(
          ([, v]) => v !== null && v !== "" && v !== false && v !== "none" && !(Array.isArray(v) && !v.length),
        ),
      );
      this._close({ listId: d.listId, changes, subtasks: this._newSubtasks });
      return;
    }
    const before = this._fields(this._original);
    const changes = Object.fromEntries(
      Object.entries(fields).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])),
    );
    if (d.listId !== this._original.listId) {
      // The section belongs to the new list; it is sent with the move.
      delete changes.section_id;
      this._close({ listId: d.listId, changes, sectionId: d.sectionId });
      return;
    }
    this._close({ listId: d.listId, changes });
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  protected render() {
    const d = this._draft;
    const isNew = !this._reminder;
    return html`<div
      class=${classMap({ backdrop: true, dark: this.dark, closing: this._closing })}
      @click=${() => this._close(null)}
      @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this._close(null)}
    >
      <div class="sheet" role="dialog" aria-modal="true" @click=${(e: Event) => e.stopPropagation()}>
        <header class="bar">
          <button class="bar-button" @click=${() => this._close(null)}>${this.t("detail.cancel")}</button>
          <span class="bar-title">${isNew ? this.t("detail.new") : this.t("detail.title")}</span>
          <button class="bar-button strong" ?disabled=${!d.title.trim()} @click=${this._done}>
            ${isNew ? this.t("detail.add") : this.t("detail.done")}
          </button>
        </header>
        <div class="scroll">
          <div class="group">
            <input
              class="field title"
              .value=${d.title}
              placeholder=${this.t("detail.title_placeholder")}
              @input=${(e: Event) => this._set("title", (e.target as HTMLInputElement).value)}
              @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this._done()}
            />
            <textarea
              class="field notes"
              rows="3"
              .value=${d.notes}
              placeholder=${this.t("detail.notes")}
              @input=${(e: Event) => this._set("notes", (e.target as HTMLTextAreaElement).value)}
            ></textarea>
            <input
              class="field url"
              type="url"
              inputmode="url"
              .value=${d.url}
              placeholder=${this.t("detail.url")}
              @input=${(e: Event) => this._set("url", (e.target as HTMLInputElement).value)}
            />
          </div>

          <div class="group">
            ${this._renderDateRows()}
          </div>

          <div class="group">
            ${this._toggleRow(
              mdiMapMarker,
              "var(--r-accent)",
              this.t("detail.location"),
              d.location !== null,
              (on) => this._set("location", on ? { zone: "zone.home", event: "enter", person: null } : null),
              d.location ? this._zoneName(d.location.zone) : "",
            )}
            ${d.location ? this._renderLocation(d.location) : nothing}
          </div>

          <div class="group">${this._renderTags()}</div>

          <div class="group">
            ${this._toggleRow(mdiFlag, "var(--r-orange)", this.t("detail.flag"), d.flagged, (on) =>
              this._set("flagged", on),
            )}
          </div>

          <div class="group">
            ${this._selectRow(
              this.t("detail.priority"),
              d.priority,
              (["none", "low", "medium", "high"] as Priority[]).map((p) => [p, this.t(`priority.${p}`)]),
              (v) => this._set("priority", v as Priority),
            )}
            ${this._renderListRow()} ${this._renderSectionRow()}
          </div>

          ${this._renderSubtasks()}

          ${isNew
            ? nothing
            : html`<div class="group">
                <button class="row delete" @click=${() => this._close({ listId: d.listId, changes: {}, delete: true })}>
                  ${this.t("detail.delete")}
                </button>
              </div>`}
        </div>
      </div>
    </div>`;
  }

  private _rowIcon(path: string, color: string) {
    return html`<span class="row-icon" style=${styleMap({ background: color })}>${icon(path)}</span>`;
  }

  private _switch(on: boolean, change: (on: boolean) => void, label: string) {
    return html`<button
      class=${classMap({ switch: true, on })}
      role="switch"
      aria-checked=${on ? "true" : "false"}
      aria-label=${label}
      @click=${(e: Event) => {
        e.stopPropagation();
        change(!on);
      }}
    ></button>`;
  }

  private _toggleRow(
    path: string,
    color: string,
    label: string,
    on: boolean,
    change: (on: boolean) => void,
    sub = "",
    onLabelClick?: () => void,
  ) {
    return html`<div class="row" @click=${() => (onLabelClick ? onLabelClick() : change(!on))}>
      ${this._rowIcon(path, color)}
      <div class="row-label">
        <span>${label}</span>
        ${sub ? html`<span class="row-sub">${sub}</span>` : nothing}
      </div>
      ${this._switch(on, change, label)}
    </div>`;
  }

  private _selectRow(
    label: string,
    value: string,
    options: [string, string][],
    change: (value: string) => void,
    path?: string,
    color?: string,
  ) {
    const current = options.find(([v]) => v === value)?.[1] ?? "";
    return html`<label class="row select-row">
      ${path ? this._rowIcon(path, color!) : nothing}
      <span class="row-label">${label}</span>
      <span class="row-value"><span class="value-text">${current}</span> ${icon(mdiChevronRight, "icon updown")}</span>
      <select
        .value=${value}
        @change=${(e: Event) => change((e.target as HTMLSelectElement).value)}
        aria-label=${label}
      >
        ${options.map(([v, text]) => html`<option value=${v} ?selected=${v === value}>${text}</option>`)}
      </select>
    </label>`;
  }

  private _renderDateRows() {
    const d = this._draft;
    const tz = this.clock.timeZone;
    const repeat = repeatKey(d.recurrence, tz);
    const repeatOptions: [string, string][] = [
      ["never", this.t("repeat.never")],
      ...REPEAT_PRESETS.map((p): [string, string] => [p.key, this.t(`repeat.${p.key}`)]),
      [
        "custom",
        repeat === "custom" && d.recurrence ? describeRule(d.recurrence, this.t, this.clock) : this.t("repeat.custom_more"),
      ],
    ];
    return html`
      ${this._toggleRow(
        mdiCalendarBlank,
        "var(--r-red)",
        this.t("detail.date"),
        d.day !== null,
        (on) => {
          this._draft = on
            ? { ...d, day: d.day ?? this._today }
            : { ...d, day: null, time: null, recurrence: null };
          this._calendarOpen = on;
          this._timeOpen = false;
        },
        d.day ? this._dayText(d.day) : "",
        d.day
          ? () => {
              this._calendarOpen = !this._calendarOpen;
              this._timeOpen = false;
            }
          : undefined,
      )}
      ${d.day && this._calendarOpen ? this._renderCalendar(d.day) : nothing}
      ${this._toggleRow(
        mdiClockOutline,
        "var(--r-accent)",
        this.t("detail.time"),
        d.time !== null,
        (on) => {
          if (on) {
            const hour = this._nextHour();
            let day = d.day ?? this._today;
            // Past midnight: the next full hour is tomorrow.
            if (hour === "00:00" && day === this._today) day = addDays(day, 1);
            this._draft = { ...d, day, time: d.time ?? hour };
          } else {
            this._draft = { ...d, time: null };
          }
          this._timeOpen = on;
          this._calendarOpen = false;
        },
        d.time ? formatClock(d.time, this.clock) : "",
        d.time ? () => (this._timeOpen = !this._timeOpen) : undefined,
      )}
      ${d.time && this._timeOpen
        ? html`<div class="row time-picker">
            <input
              type="time"
              .value=${d.time}
              @change=${(e: Event) => this._set("time", (e.target as HTMLInputElement).value || DEFAULT_TIME)}
            />
          </div>`
        : nothing}
      ${this._selectRow(
        this.t("detail.repeat"),
        repeat,
        repeatOptions,
        (key) => this._chooseRepeat(key),
        mdiRepeat,
        "var(--r-gray)",
      )}
      ${d.recurrence &&
      (this._repeatOpen || repeat === "custom") &&
      parseSpec(splitRule(d.recurrence, tz).base)
        ? this._renderCustomRepeat(d.recurrence)
        : nothing}
      ${d.recurrence ? this._renderRepeatEnd(d.recurrence) : nothing}
      ${d.day
        ? this._selectRow(
            this.t("detail.early"),
            String(d.earlyAlert ?? "none"),
            [
              ["none", this.t("early.none")],
              ...EARLY_ALERTS.map((m): [string, string] => [String(m), this.t(`early.${m}`)]),
              ...(d.earlyAlert && !EARLY_ALERTS.includes(d.earlyAlert)
                ? [[String(d.earlyAlert), this.t("early.custom", { minutes: d.earlyAlert })] as [string, string]]
                : []),
            ],
            (v) => this._set("earlyAlert", v === "none" ? null : Number(v)),
            mdiAlarm,
            "var(--r-red)",
          )
        : nothing}
    `;
  }

  private _chooseRepeat(key: string): void {
    const d = this._draft;
    const tz = this.clock.timeZone;
    const end = d.recurrence ? splitRule(d.recurrence, tz).end : ({ kind: "never" } as RepeatEnd);
    const day = d.day ?? this._today;
    let base: string | null;
    if (key === "custom") {
      // Start from the current rule, or weekly on the due day like Apple.
      const current = d.recurrence ? splitRule(d.recurrence, tz).base : null;
      base = current ?? buildSpec({ freq: "WEEKLY", interval: 1, byDay: [] });
      this._repeatOpen = true;
    } else {
      base = presetRule(key);
      this._repeatOpen = false;
    }
    this._draft = {
      ...d,
      recurrence: base ? withEnd(base, end, tz) : null,
      day: base ? day : d.day,
    };
  }

  private _setSpec(spec: RepeatSpec): void {
    const tz = this.clock.timeZone;
    const { end } = splitRule(this._draft.recurrence ?? "", tz);
    this._set("recurrence", withEnd(buildSpec(spec), end, tz));
  }

  private _renderCustomRepeat(rule: string) {
    const { base } = splitRule(rule, this.clock.timeZone);
    const spec = parseSpec(base) ?? { freq: "WEEKLY", interval: 1, byDay: [] };
    const unit = this.t(`repeat.${spec.interval === 1 ? "unit" : "units"}.${spec.freq}`);
    return html`<div class="row segmented-row">
        <div class="segmented">
          ${FREQS.map(
            (freq) => html`<button
              class=${classMap({ active: spec.freq === freq })}
              @click=${() => this._setSpec({ ...spec, freq, byDay: freq === "WEEKLY" ? spec.byDay : [] })}
            >
              ${this.t(`repeat.freq.${freq}`)}
            </button>`,
          )}
        </div>
      </div>
      <label class="row interval-row">
        <span class="row-label">${this.t("repeat.every")}</span>
        <input
          class="number"
          type="number"
          min="1"
          max="999"
          inputmode="numeric"
          .value=${String(spec.interval)}
          aria-label=${this.t("repeat.every")}
          @change=${(e: Event) => {
            const value = Math.min(999, Math.max(1, Math.round(Number((e.target as HTMLInputElement).value) || 1)));
            this._setSpec({ ...spec, interval: value });
          }}
        />
        <span class="row-value plain">${unit}</span>
      </label>
      ${spec.freq === "WEEKLY"
        ? html`<div class="row weekdays">
            ${WEEKDAY_CODES.map((code) => {
              const on = spec.byDay.includes(code);
              return html`<button
                class=${classMap({ dow: true, on })}
                aria-pressed=${on ? "true" : "false"}
                aria-label=${weekdayName(code, this.clock, "short")}
                @click=${() =>
                  this._setSpec({
                    ...spec,
                    byDay: on ? spec.byDay.filter((x) => x !== code) : [...spec.byDay, code],
                  })}
              >
                ${weekdayName(code, this.clock, "narrow")}
              </button>`;
            })}
          </div>`
        : nothing}`;
  }

  private _renderRepeatEnd(rule: string) {
    const tz = this.clock.timeZone;
    const { base, end } = splitRule(rule, tz);
    const setEnd = (next: RepeatEnd) => this._set("recurrence", withEnd(base, next, tz));
    const defaultEnd = (kind: string): RepeatEnd => {
      if (kind === "date") return { kind: "date", day: addDays(this._draft.day ?? this._today, 30) };
      if (kind === "count") return { kind: "count", count: 10 };
      return { kind: "never" };
    };
    return html`
      ${this._selectRow(
        this.t("repeat.end"),
        end.kind,
        [
          ["never", this.t("repeat.end_never")],
          ["date", end.kind === "date" ? formatShortDate(end.day, this.clock, true) : this.t("repeat.end_date")],
          ["count", end.kind === "count" ? this.t("repeat.end_after", { count: end.count }) : this.t("repeat.end_count")],
        ],
        (kind) => setEnd(defaultEnd(kind)),
      )}
      ${end.kind === "date"
        ? html`<div class="row time-picker">
            <input
              type="date"
              .value=${end.day}
              min=${this._draft.day ?? ""}
              aria-label=${this.t("repeat.end_date")}
              @change=${(e: Event) => {
                const day = (e.target as HTMLInputElement).value;
                if (day) setEnd({ kind: "date", day });
              }}
            />
          </div>`
        : nothing}
      ${end.kind === "count"
        ? html`<label class="row interval-row">
            <span class="row-label">${this.t("repeat.end_count")}</span>
            <input
              class="number"
              type="number"
              min="1"
              max="999"
              inputmode="numeric"
              .value=${String(end.count)}
              aria-label=${this.t("repeat.end_count")}
              @change=${(e: Event) => {
                const count = Math.min(999, Math.max(1, Math.round(Number((e.target as HTMLInputElement).value) || 1)));
                setEnd({ kind: "count", count });
              }}
            />
            <span class="row-value plain">${this.t("repeat.times")}</span>
          </label>`
        : nothing}
    `;
  }

  private _nextHour(): string {
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", { timeZone: this.clock.timeZone, hour: "2-digit", hourCycle: "h23" }).format(
        this.clock.now,
      ),
    );
    return `${String((hour + 1) % 24).padStart(2, "0")}:00`;
  }

  private _dayText(day: string): string {
    const diff = Math.round((Date.parse(day) - Date.parse(this._today)) / 86_400_000);
    if (diff === 0) return this.t("date.today");
    if (diff === 1) return this.t("date.tomorrow");
    return formatLongDate(day, this.clock);
  }

  private _renderCalendar(selected: string) {
    const [y, m] = this._month.split("-").map(Number);
    const first = `${this._month}-01`;
    const mondayFirst = this.clock.language !== "en";
    const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const offset = mondayFirst ? (firstWeekday + 6) % 7 : firstWeekday;
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const names = Array.from({ length: 7 }, (_, i) =>
      new Intl.DateTimeFormat(this.clock.language, { weekday: "short", timeZone: "UTC" })
        .format(new Date(Date.UTC(2024, 0, (mondayFirst ? 1 : 7) + i)))
        .replace(".", "")
        .toLocaleUpperCase(),
    );
    const shift = (months: number) => {
      const date = new Date(Date.UTC(y, m - 1 + months, 1));
      this._month = date.toISOString().slice(0, 7);
    };
    const cells = [
      ...Array.from({ length: offset }, () => html`<span></span>`),
      ...Array.from({ length: daysInMonth }, (_, i) => {
        const day = addDays(first, i);
        return html`<button
          class=${classMap({ day: true, selected: day === selected, today: day === this._today })}
          @click=${() => this._set("day", day)}
        >
          ${i + 1}
        </button>`;
      }),
    ];
    return html`<div class="calendar">
      <div class="quick-days">
        ${quickDays(this._today).map(
          (q) => html`<button
            class=${classMap({ chip: true, on: q.day === selected })}
            @click=${() => {
              this._set("day", q.day);
              this._month = q.day.slice(0, 7);
            }}
          >
            ${this.t(`date.quick_${q.key}`)}
          </button>`,
        )}
      </div>
      <div class="cal-head">
        <span class="cal-month">${formatMonth(first, this.clock, true)}</span>
        <button class="cal-nav" aria-label="‹" @click=${() => shift(-1)}>${icon(mdiChevronLeft)}</button>
        <button class="cal-nav" aria-label="›" @click=${() => shift(1)}>${icon(mdiChevronRight)}</button>
      </div>
      <div class="cal-grid">
        ${names.map((n) => html`<span class="weekday">${n}</span>`)} ${cells}
      </div>
    </div>`;
  }

  private _zoneName(entityId: string): string {
    return this.hass?.states[entityId]?.attributes.friendly_name ?? entityId;
  }

  private _renderLocation(loc: LocationTrigger) {
    const states = Object.values(this.hass?.states ?? {});
    const zones = states.filter((s) => s.entity_id.startsWith("zone."));
    const persons = states.filter((s) => s.entity_id.startsWith("person."));
    const zoneOptions: [string, string][] = zones.map((z) => [z.entity_id, z.attributes.friendly_name ?? z.entity_id]);
    if (!zoneOptions.some(([id]) => id === loc.zone)) zoneOptions.unshift([loc.zone, loc.zone]);
    const update = (patch: Partial<LocationTrigger>) => this._set("location", { ...loc, ...patch });
    return html`
      ${this._selectRow(this.t("detail.location_zone"), loc.zone, zoneOptions, (zone) => update({ zone }))}
      <div class="row segmented-row">
        <div class="segmented">
          ${(["enter", "leave"] as const).map(
            (event) => html`<button
              class=${classMap({ active: loc.event === event })}
              @click=${() => update({ event })}
            >
              ${this.t(event === "enter" ? "detail.arriving" : "detail.leaving")}
            </button>`,
          )}
        </div>
      </div>
      ${this._selectRow(
        this.t("detail.person"),
        loc.person ?? "",
        [["", this.t("detail.anyone")], ...persons.map((p): [string, string] => [p.entity_id, p.attributes.friendly_name ?? p.entity_id])],
        (person) => update({ person: person || null }),
      )}
    `;
  }

  private _renderTags() {
    const d = this._draft;
    const add = (input: HTMLInputElement) => {
      const tags = input.value
        .split(/[\s,]+/)
        .map((tag) => tag.replace(/^#/, "").trim())
        .filter((tag) => tag && !d.tags.includes(tag));
      if (tags.length) this._set("tags", [...d.tags, ...tags]);
      input.value = "";
    };
    return html`<div class="row tags-row">
      ${this._rowIcon(mdiPound, "var(--r-gray)")}
      <div class="tags">
        ${d.tags.map(
          (tag) => html`<span class="tag">
            #${tag}
            <button aria-label="×" @click=${() => this._set("tags", d.tags.filter((x) => x !== tag))}>
              ${icon(mdiClose)}
            </button>
          </span>`,
        )}
        <input
          class="tag-input"
          placeholder=${d.tags.length ? "" : this.t("detail.add_tag")}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === "," || e.key === " ") {
              e.preventDefault();
              add(e.target as HTMLInputElement);
            }
          }}
          @blur=${(e: Event) => add(e.target as HTMLInputElement)}
        />
      </div>
    </div>`;
  }

  private _renderListRow() {
    const lists = [...this.snapshot.lists].sort((a, b) => a.order - b.order);
    const current = lists.find((l) => l.id === this._draft.listId);
    // A subtask follows its parent; the list cannot change on its own.
    const locked = Boolean(this._reminder?.parent_id);
    return html`<label class=${classMap({ row: true, "select-row": true, locked })}>
      <span class="row-label">${this.t("detail.list")}</span>
      <span class="row-value">
        ${current ? html`<span class="dot" style=${styleMap({ background: this._color(current) })}></span>` : nothing}
        ${current?.name ?? ""} ${locked ? nothing : icon(mdiChevronRight, "icon updown")}
      </span>
      ${locked
        ? nothing
        : html`<select
            .value=${this._draft.listId}
            @change=${(e: Event) =>
              (this._draft = { ...this._draft, listId: (e.target as HTMLSelectElement).value, sectionId: null })}
            aria-label=${this.t("detail.list")}
          >
            ${lists.map(
              (l) => html`<option value=${l.id} ?selected=${l.id === this._draft.listId}>${l.name}</option>`,
            )}
          </select>`}
    </label>`;
  }

  private _renderSectionRow() {
    const list = this.snapshot.lists.find((l) => l.id === this._draft.listId);
    if (!list?.sections.length || this._reminder?.parent_id) return nothing;
    return this._selectRow(
      this.t("detail.section"),
      this._draft.sectionId ?? "",
      [["", this.t("detail.no_section")], ...list.sections.map((s): [string, string] => [s.id, s.name])],
      (v) => this._set("sectionId", v || null),
    );
  }

  private _color(list: ReminderList): string {
    return displayColor(list.color, this.dark);
  }

  private _renderSubtasks() {
    const r = this._reminder;
    if (r?.parent_id) return nothing;
    const subtasks = r
      ? this.snapshot.reminders.filter((s) => s.parent_id === r.id).sort((a, b) => a.order - b.order)
      : [];
    const list = this.snapshot.lists.find((l) => l.id === this._draft.listId);
    const ring = list ? this._color(list) : "var(--r-gray)";
    const action = (type: string, data: Record<string, unknown>) =>
      this.dispatchEvent(new CustomEvent("subtask-action", { detail: { type, data } }));
    const addSubtask = (input: HTMLInputElement) => {
      const title = input.value.trim();
      if (!title) return;
      input.value = "";
      if (r) action("reminder/create", { list_id: r.list_id, parent_id: r.id, title });
      else this._newSubtasks = [...this._newSubtasks, title];
    };
    return html`<div class="group">
      <div class="row">
        ${this._rowIcon(mdiFormatListBulleted, "var(--r-gray)")}
        <span class="row-label">${this.t("detail.subtasks")}</span>
        <span class="row-value">${subtasks.length + this._newSubtasks.length || ""}</span>
      </div>
      ${subtasks.map(
        (s) => html`<div class="row subtask" style=${styleMap({ "--ring": ring })}>
          <button
            class=${classMap({ check: true, done: s.completed })}
            aria-label=${s.title}
            @click=${() => action("reminder/complete", { reminder_id: s.id, completed: !s.completed })}
          >
            <span></span>
          </button>
          <span class=${classMap({ "row-label": true, muted: s.completed })}>${s.title}</span>
          <button class="remove" aria-label=${this.t("row.delete")} @click=${() => action("reminder/delete", { reminder_id: s.id })}>
            ${icon(mdiClose)}
          </button>
        </div>`,
      )}
      ${this._newSubtasks.map(
        (title, i) => html`<div class="row subtask" style=${styleMap({ "--ring": ring })}>
          <span class="check"><span></span></span>
          <span class="row-label">${title}</span>
          <button
            class="remove"
            aria-label=${this.t("row.delete")}
            @click=${() => (this._newSubtasks = this._newSubtasks.filter((_, j) => j !== i))}
          >
            ${icon(mdiClose)}
          </button>
        </div>`,
      )}
      <div class="row subtask">
        <span class="check add"><span></span></span>
        <input
          class="field inline"
          placeholder=${this.t("detail.add_subtask")}
          @keydown=${(e: KeyboardEvent) => e.key === "Enter" && !e.isComposing && addSubtask(e.target as HTMLInputElement)}
          @blur=${(e: Event) => addSubtask(e.target as HTMLInputElement)}
        />
      </div>
    </div>`;
  }

  static styles = [
    tokens,
    motion,
    css`
      .backdrop {
        position: fixed;
        inset: 0;
        z-index: 100;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        background: var(--r-backdrop);
      }
      .sheet {
        display: flex;
        flex-direction: column;
        width: 100%;
        max-width: 560px;
        height: calc(100% - 24px);
        background: var(--r-sheet);
        border-radius: 12px 12px 0 0;
        overflow: hidden;
        font-size: 17px;
      }
      @media (min-width: 700px) and (min-height: 600px) {
        .backdrop {
          align-items: center;
        }
        .sheet {
          height: min(760px, calc(100% - 64px));
          border-radius: 14px;
        }
      }
      .bar {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        min-height: 52px;
        padding: 0 16px;
      }
      .bar-title {
        font-weight: 600;
      }
      .bar-button {
        justify-self: start;
        min-height: 44px;
        color: var(--r-accent);
      }
      .bar-button.strong {
        justify-self: end;
        font-weight: 600;
      }
      .bar-button:disabled {
        color: var(--r-tertiary);
        cursor: default;
      }
      .scroll {
        flex: 1;
        overflow-y: auto;
        padding: 4px 16px 32px;
        -webkit-overflow-scrolling: touch;
      }
      .group {
        margin-bottom: 20px;
        border-radius: 10px;
        background: var(--r-card);
        overflow: hidden;
      }
      .dark .group {
        background: #2c2c2e;
      }
      .field {
        display: block;
        width: 100%;
        box-sizing: border-box;
        border: none;
        outline: none;
        background: none;
        padding: 11px 16px;
        font-size: 17px;
        resize: none;
      }
      .field::placeholder {
        color: var(--r-tertiary);
      }
      .field + .field {
        border-top: 0.5px solid var(--r-separator);
      }
      .field.notes {
        min-height: 80px;
      }
      .field.inline {
        padding: 0;
        flex: 1;
      }
      .row {
        position: relative;
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        min-height: 48px;
        padding: 6px 16px;
        box-sizing: border-box;
        text-align: left;
        cursor: pointer;
      }
      .row + .row,
      .row + .calendar,
      .calendar + .row {
        border-top: 0.5px solid var(--r-separator);
      }
      .row-icon {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        border-radius: 7px;
        color: #fff;
        font-size: 18px;
        flex: none;
      }
      .row-label {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .row-sub {
        font-size: 13px;
        color: var(--r-accent);
      }
      .row-value {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--r-secondary);
      }
      .select-row .row-label {
        flex: 0 1 auto;
      }
      .select-row .row-value {
        flex: 1 1 0;
        min-width: 0;
        justify-content: flex-end;
      }
      .value-text {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .updown {
        color: var(--r-tertiary);
        width: 18px !important;
        height: 18px !important;
      }
      .select-row select {
        position: absolute;
        inset: 0;
        opacity: 0;
        width: 100%;
        cursor: pointer;
        font-size: 17px;
      }
      .select-row.locked {
        cursor: default;
      }
      .dot {
        width: 12px;
        height: 12px;
        border-radius: 50%;
      }
      .switch {
        position: relative;
        width: 51px;
        height: 31px;
        flex: none;
        border-radius: 16px;
        background: var(--r-fill-strong);
        transition: background 0.2s;
      }
      .switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 27px;
        height: 27px;
        border-radius: 50%;
        background: #fff;
        box-shadow:
          0 3px 8px rgba(0, 0, 0, 0.15),
          0 3px 1px rgba(0, 0, 0, 0.06);
        transition: transform 0.2s;
      }
      .switch.on {
        background: #34c759;
      }
      .dark .switch.on {
        background: #30d158;
      }
      .switch.on::after {
        transform: translateX(20px);
      }
      .calendar {
        padding: 8px 12px 12px;
      }
      .quick-days {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 6px;
        padding: 4px 4px 10px;
      }
      .chip {
        padding: 6px 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        border-radius: 16px;
        background: var(--r-fill);
        font-size: 14px;
      }
      .chip.on {
        background: var(--r-accent);
        color: #fff;
      }
      .cal-head {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 4px 4px 8px;
      }
      .cal-month {
        flex: 1;
        font-weight: 600;
      }
      .cal-nav {
        display: grid;
        place-items: center;
        width: 44px;
        height: 36px;
        color: var(--r-red);
        font-size: 26px;
      }
      .cal-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        text-align: center;
        row-gap: 2px;
      }
      .weekday {
        font-size: 13px;
        font-weight: 600;
        color: var(--r-tertiary);
        padding-bottom: 6px;
      }
      .day {
        justify-self: center;
        width: 40px;
        height: 40px;
        border-radius: 50%;
        font-size: 19px;
      }
      .day.today {
        color: var(--r-red);
      }
      .day.selected {
        background: var(--r-red);
        color: #fff;
        font-weight: 600;
      }
      .day.selected:not(.today) {
        background: rgba(255, 56, 60, 0.14);
        color: var(--r-red);
      }
      .time-picker input {
        margin-left: auto;
        padding: 6px 10px;
        border: none;
        border-radius: 8px;
        background: var(--r-fill);
        font-size: 17px;
      }
      .segmented-row {
        cursor: default;
      }
      .segmented {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;
        width: 100%;
        padding: 2px;
        border-radius: 9px;
        background: var(--r-fill);
      }
      .segmented button {
        min-height: 32px;
        border-radius: 7px;
        font-size: 15px;
      }
      .segmented button.active {
        background: var(--r-card);
        box-shadow: 0 3px 8px rgba(0, 0, 0, 0.12);
        font-weight: 600;
      }
      .dark .segmented button.active {
        background: #636366;
      }
      .interval-row {
        gap: 10px;
      }
      .number {
        width: 64px;
        padding: 6px 8px;
        border: none;
        border-radius: 8px;
        background: var(--r-fill);
        font-size: 17px;
        text-align: center;
      }
      .row-value.plain {
        margin-right: auto;
      }
      .weekdays {
        justify-content: space-between;
        gap: 4px;
      }
      .dow {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--r-fill);
        font-size: 15px;
        text-transform: uppercase;
      }
      .dow.on {
        background: var(--r-accent);
        color: #fff;
        font-weight: 600;
      }
      .tags-row {
        cursor: text;
      }
      .tags {
        flex: 1;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .tag {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 4px 6px 4px 10px;
        border-radius: 14px;
        background: var(--r-fill);
        color: var(--r-accent);
        font-size: 15px;
      }
      .tag button {
        display: grid;
        place-items: center;
        color: var(--r-secondary);
        font-size: 14px;
        width: 22px;
        height: 22px;
      }
      .tag-input {
        flex: 1;
        min-width: 100px;
        border: none;
        outline: none;
        background: none;
        font-size: 17px;
      }
      .subtask {
        padding-left: 20px;
        cursor: default;
      }
      .check {
        display: grid;
        place-items: center;
        width: 24px;
        height: 24px;
        flex: none;
      }
      .check > span {
        width: 22px;
        height: 22px;
        box-sizing: border-box;
        border-radius: 50%;
        border: 1.5px solid var(--r-ring);
      }
      .check.add > span {
        border-style: dashed;
      }
      .check.done > span {
        border-color: var(--ring);
        background: radial-gradient(circle, var(--ring) 0 7.5px, transparent 8px);
      }
      .muted {
        color: var(--r-secondary);
      }
      .remove {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        color: var(--r-tertiary);
        font-size: 18px;
      }
      .delete {
        justify-content: center;
        color: var(--r-red);
      }
      .calendar,
      .time-picker,
      .segmented-row,
      .interval-row,
      .weekdays {
        animation: r-expand 0.25s ease both;
      }
      .backdrop {
        animation: r-dim-in var(--r-sheet-ms) ease both;
      }
      .sheet {
        animation: r-sheet-up var(--r-sheet-ms) var(--r-ease) both;
      }
      .backdrop.closing {
        animation: r-dim-out var(--r-close-ms) ease forwards;
        pointer-events: none;
      }
      .closing .sheet {
        animation: r-sheet-down var(--r-close-ms) var(--r-ease-in) forwards;
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "ha-reminders-detail": ReminderDetail;
  }
}
