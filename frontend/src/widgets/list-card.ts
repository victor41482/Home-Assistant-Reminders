/**
 * ``custom:ha-reminders-list-card``: a small card with one list or smart
 * list, like the Reminders widget on the iPhone home screen. Tick reminders
 * off with the circle and type new ones in the field at the bottom.
 */
import { css, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";

import { dayKey, formatDue, isOverdue } from "../data/dates";
import type { Reminder, Snapshot } from "../data/model";
import { listReminders, smartSections } from "../data/smart";
import { localize } from "../localize";
import { icon, mdiChevronRight, mdiPlusCircle } from "../ui/icons";
import { type Target, type WidgetConfig, WidgetBase } from "./base";
import { SMART_META, widgetStyles } from "./shared";

const CARD_TYPE = "ha-reminders-list-card";
/** How long a ticked reminder stays visible, as in the app. */
const LINGER_MS = 1500;
const DEFAULT_MAX_ITEMS = 6;

export interface ListCardConfig extends WidgetConfig {
  /** Most reminders shown; the rest are summed up as "N more". */
  max_items?: number;
  /** Show the "New reminder" field (default true). */
  show_add?: boolean;
}

@customElement(CARD_TYPE)
export class HaRemindersListCard extends WidgetBase<ListCardConfig> {
  /** Ticked reminders shown a moment longer (by id). */
  @state() private _lingering = new Set<string>();

  @state() private _adding = false;

  public getCardSize(): number {
    return 2 + Math.min(this._config?.max_items ?? DEFAULT_MAX_ITEMS, 6);
  }

  public getGridOptions() {
    return { columns: 6, rows: "auto", min_columns: 4 };
  }

  public static getStubConfig(): Partial<ListCardConfig> {
    return { list: "today" };
  }

  public static getConfigForm() {
    const t = (key: string) => localize(navigator.language, key);
    return {
      schema: [
        { name: "entity", selector: { entity: { domain: "todo", integration: "ha_reminders" } } },
        {
          name: "list",
          selector: {
            select: {
              mode: "dropdown",
              custom_value: true,
              options: ["today", "scheduled", "all", "flagged"].map((value) => ({
                value,
                label: localize(navigator.language, `smart.${value}`),
              })),
            },
          },
        },
        { name: "title", selector: { text: {} } },
        { name: "open_path", selector: { text: {} } },
        { name: "max_items", selector: { number: { min: 1, max: 30, mode: "box" } } },
        { name: "show_add", default: true, selector: { boolean: {} } },
      ],
      computeLabel: (schema: { name: string }) => t(`widget.${schema.name}`),
      computeHelper: (schema: { name: string }) => {
        const help = t(`widget.${schema.name}_help`);
        return help === `widget.${schema.name}_help` ? undefined : help;
      },
    };
  }

  private get _items(): Reminder[] {
    const snapshot = this._snapshot!;
    const target = this._target!;
    // Ticked reminders still count as open while they linger.
    const view: Snapshot = {
      ...snapshot,
      reminders: snapshot.reminders.map((r) => (this._lingering.has(r.id) ? { ...r, completed: false } : r)),
    };
    const items =
      target.kind === "list"
        ? listReminders(target.list, view, false)
        : smartSections(target.id, view, this._clock, this.t).flatMap((s) => s.reminders);
    return items.filter((r) => !r.parent_id);
  }

  private _meta(target: Target): { title: string; color: string; icon: unknown } {
    if (target.kind === "list") {
      return {
        title: target.list.name,
        color: this._color(target.list.color),
        icon: html`<ha-icon .icon=${target.list.icon}></ha-icon>`,
      };
    }
    const meta = SMART_META[target.id];
    return { title: this.t(`smart.${target.id}`), color: meta.color, icon: icon(meta.icon) };
  }

  protected render() {
    if (!this._config) return nothing;
    if (this._status !== "ready" || !this._snapshot) {
      return html`<ha-card>
        <div class="status">
          ${this._status === "not_set_up" ? this.t("status.not_set_up") : this.t("status.connecting")}
        </div>
      </ha-card>`;
    }
    const target = this._target;
    if (!target) return html`<ha-card><div class="status">${this.t("widget.no_list")}</div></ha-card>`;
    const meta = this._meta(target);
    const items = this._items;
    const max = Math.max(1, this._config.max_items ?? DEFAULT_MAX_ITEMS);
    const shown = items.slice(0, max);
    const more = items.length - shown.length;
    const openCount = items.filter((r) => !this._lingering.has(r.id)).length;
    return html`<ha-card style=${styleMap({ "--list-color": meta.color })}>
      <button class="head" @click=${() => this._open()}>
        <span class="badge" style=${styleMap({ background: meta.color })}>${meta.icon}</span>
        <span class="head-title" style=${styleMap({ color: meta.color })}>${this._config.title ?? meta.title}</span>
        <span class="head-count">${openCount}</span>
      </button>
      <div class="rows">
        ${repeat(
          shown,
          (r) => r.id,
          (r) => this._renderRow(r, target),
        )}
        ${items.length === 0 && !this._adding
          ? html`<div class="empty">${this.t("widget.all_done")}</div>`
          : nothing}
      </div>
      ${more > 0
        ? html`<button class="more" @click=${() => this._open()}>
            ${this.t("widget.more", { count: more })} ${icon(mdiChevronRight, "icon small")}
          </button>`
        : nothing}
      ${this._config.show_add !== false ? this._renderAdd(target, meta.color) : nothing}
    </ha-card>`;
  }

  private _renderRow(r: Reminder, target: Target) {
    const clock = this._clock;
    const done = this._lingering.has(r.id);
    const list = this._snapshot!.lists.find((l) => l.id === r.list_id);
    const ring = list ? this._color(list.color) : "var(--list-color)";
    const due = formatDue(r, clock, this.t);
    const sub = [
      due ? html`<span class=${classMap({ overdue: !done && isOverdue(r, clock) })}>${due}</span>` : nothing,
      target.kind === "smart" && list ? html`<span>${list.name}</span>` : nothing,
    ].filter((x) => x !== nothing);
    return html`<div class=${classMap({ row: true, done })}>
      <button
        class=${classMap({ check: true, done })}
        style=${styleMap({ "--ring": ring })}
        role="checkbox"
        aria-checked=${done ? "true" : "false"}
        aria-label=${r.title}
        @click=${() => this._toggle(r)}
      >
        <span></span>
      </button>
      <button class="row-text" @click=${() => this._open()}>
        <span class="row-title">${r.flagged ? html`<span class="flag">⚑</span>` : nothing}${r.title}</span>
        ${sub.length ? html`<span class="row-sub">${sub}</span>` : nothing}
      </button>
    </div>`;
  }

  private _renderAdd(target: Target, color: string) {
    if (target.kind === "smart" && target.id === "completed") return nothing;
    return html`<label class="add" style=${styleMap({ color })}>
      ${icon(mdiPlusCircle)}
      <input
        class="add-input"
        enterkeyhint="done"
        placeholder=${this.t("list.new_reminder")}
        aria-label=${this.t("list.new_reminder")}
        @focus=${() => (this._adding = true)}
        @blur=${(e: Event) => {
          this._adding = false;
          this._add(e.target as HTMLInputElement, target);
        }}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === "Enter" && !e.isComposing) this._add(e.target as HTMLInputElement, target);
          if (e.key === "Escape") {
            (e.target as HTMLInputElement).value = "";
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>`;
  }

  /** Create a reminder from the field and keep it ready for the next one. */
  private async _add(input: HTMLInputElement, target: Target): Promise<void> {
    const title = input.value.trim();
    if (!title) return;
    input.value = "";
    const today = dayKey(this._now, this._clock.timeZone);
    const data: Record<string, unknown> = { title };
    if (target.kind === "list") {
      data.list_id = target.list.id;
    } else {
      // Smart lists add to the first list, matching the smart list.
      const first = this._sortedLists[0];
      if (!first) return;
      data.list_id = first.id;
      if (target.id === "today" || target.id === "scheduled") data.due = today;
      if (target.id === "flagged") data.flagged = true;
    }
    await this._ws("reminder/create", data);
  }

  private async _toggle(r: Reminder): Promise<void> {
    if (this._lingering.has(r.id)) {
      // Tapped again while lingering: undo.
      const next = new Set(this._lingering);
      next.delete(r.id);
      this._lingering = next;
      await this._ws("reminder/complete", { reminder_id: r.id, completed: false });
      return;
    }
    this._lingering = new Set([...this._lingering, r.id]);
    window.setTimeout(() => {
      const next = new Set(this._lingering);
      next.delete(r.id);
      this._lingering = next;
    }, LINGER_MS);
    await this._ws("reminder/complete", { reminder_id: r.id, completed: true });
  }

  static styles = [
    widgetStyles,
    css`
      .head {
        margin-bottom: 4px;
      }
      .rows {
        display: flex;
        flex-direction: column;
      }
      .row {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        min-height: 44px;
        padding-top: 10px;
        box-sizing: border-box;
        animation: w-in 0.2s ease both;
      }
      .row .check {
        margin-top: -1px;
      }
      .row-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding-bottom: 10px;
        border-bottom: 0.5px solid var(--w-separator);
        text-align: left;
      }
      .row-title {
        font-size: 16px;
        line-height: 1.25;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        transition: color 0.2s;
      }
      .done .row-title {
        color: var(--w-secondary);
      }
      .flag {
        color: #ff8d28;
        margin-right: 4px;
      }
      .row-sub {
        display: flex;
        gap: 8px;
        font-size: 13px;
        color: var(--w-secondary);
      }
      .overdue {
        color: var(--w-red);
      }
      .empty {
        padding: 12px 0 8px;
        color: var(--w-secondary);
        font-size: 15px;
      }
      .more {
        display: flex;
        align-items: center;
        gap: 2px;
        min-height: 36px;
        color: var(--w-secondary);
        font-size: 14px;
      }
      .icon.small {
        width: 16px;
        height: 16px;
      }
      .add {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 44px;
        cursor: text;
      }
      .add .icon {
        width: 24px;
        height: 24px;
      }
      .add-input {
        flex: 1;
        font-size: 16px;
        color: var(--w-text);
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    [CARD_TYPE]: HaRemindersListCard;
  }
}
