/**
 * ``custom:ha-reminders-add-card``: a quick "Add to <list>" field for any
 * dashboard, e.g. the shopping list in the kitchen. Earlier items of the
 * list are offered as chips; tapping one puts it back on the list (it keeps
 * its section, e.g. "Mejeri").
 */
import { css, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { styleMap } from "lit/directives/style-map.js";

import type { Reminder, ReminderList } from "../data/model";
import { listCount } from "../data/smart";
import { localize } from "../localize";
import { icon, mdiCheck, mdiChevronRight, mdiPlus } from "../ui/icons";
import { type WidgetConfig, WidgetBase } from "./base";
import { widgetStyles } from "./shared";

const CARD_TYPE = "ha-reminders-add-card";
const DEFAULT_SUGGESTIONS = 8;
const CONFIRM_MS = 2200;

export interface AddCardConfig extends WidgetConfig {
  /** Offer earlier items of the list as chips (default true). */
  suggestions?: boolean;
  max_suggestions?: number;
}

/** Completed top-level reminders, most recent first, one per title. */
export function suggestions(reminders: Reminder[], list: ReminderList, max: number): Reminder[] {
  const open = new Set(
    reminders.filter((r) => r.list_id === list.id && !r.completed).map((r) => r.title.trim().toLocaleLowerCase()),
  );
  const seen = new Set<string>();
  const result: Reminder[] = [];
  const done = reminders
    .filter((r) => r.list_id === list.id && r.completed && !r.parent_id && r.title.trim())
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
  for (const r of done) {
    const key = r.title.trim().toLocaleLowerCase();
    if (open.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(r);
    if (result.length >= max) break;
  }
  return result;
}

@customElement(CARD_TYPE)
export class HaRemindersAddCard extends WidgetBase<AddCardConfig> {
  @state() private _value = "";

  @state() private _confirm: string | null = null;

  private _confirmTimer?: number;

  public getCardSize(): number {
    return 3;
  }

  public getGridOptions() {
    return { columns: 6, rows: "auto", min_columns: 4 };
  }

  public static getStubConfig(): Partial<AddCardConfig> {
    return {};
  }

  public static getConfigForm() {
    const t = (key: string) => localize(navigator.language, key);
    return {
      schema: [
        { name: "entity", selector: { entity: { domain: "todo", integration: "ha_reminders" } } },
        { name: "title", selector: { text: {} } },
        { name: "open_path", selector: { text: {} } },
        { name: "suggestions", default: true, selector: { boolean: {} } },
        { name: "max_suggestions", selector: { number: { min: 1, max: 30, mode: "box" } } },
      ],
      computeLabel: (schema: { name: string }) => t(`widget.${schema.name}`),
      computeHelper: (schema: { name: string }) => {
        const help = t(`widget.${schema.name}_help`);
        return help === `widget.${schema.name}_help` ? undefined : help;
      },
    };
  }

  private get _list(): ReminderList | undefined {
    const target = this._target;
    if (!target) return undefined;
    // A smart list has no place to add to; use the first list.
    return target.kind === "list" ? target.list : this._sortedLists[0];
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
    const list = this._list;
    if (!list) return html`<ha-card><div class="status">${this.t("widget.no_list")}</div></ha-card>`;
    const color = this._color(list.color);
    const chips =
      this._config.suggestions === false
        ? []
        : suggestions(this._snapshot.reminders, list, this._config.max_suggestions ?? DEFAULT_SUGGESTIONS);
    const title = this._config.title ?? this.t("widget.add_to", { list: list.name });
    return html`<ha-card style=${styleMap({ "--list-color": color })}>
      <button class="head" @click=${() => this._open()}>
        <span class="badge" style=${styleMap({ background: color })}><ha-icon .icon=${list.icon}></ha-icon></span>
        <span class="head-title">${title}</span>
        <span class="head-meta">${listCount(list, this._snapshot)} ${icon(mdiChevronRight, "icon small")}</span>
      </button>
      <form class="field" @submit=${(e: Event) => this._submit(e, list)}>
        <input
          .value=${this._value}
          enterkeyhint="send"
          autocomplete="off"
          placeholder=${this.t("widget.add_placeholder")}
          aria-label=${title}
          @input=${(e: Event) => (this._value = (e.target as HTMLInputElement).value)}
        />
        <button
          class="send"
          type="submit"
          ?disabled=${!this._value.trim()}
          aria-label=${this.t("widget.add")}
          style=${styleMap({ background: this._value.trim() ? color : "" })}
        >
          ${icon(mdiPlus)}
        </button>
      </form>
      <div class=${classMap({ confirm: true, shown: Boolean(this._confirm) })} role="status">
        ${this._confirm ? html`${icon(mdiCheck, "icon small")} ${this._confirm}` : nothing}
      </div>
      ${chips.length
        ? html`<div class="chips-label">${this.t("widget.earlier")}</div>
            <div class="chips">
              ${chips.map(
                (r) => html`<button class="chip" @click=${() => this._reAdd(r)}>
                  ${icon(mdiPlus, "icon tiny")} ${r.title}
                </button>`,
              )}
            </div>`
        : nothing}
    </ha-card>`;
  }

  private async _submit(e: Event, list: ReminderList): Promise<void> {
    e.preventDefault();
    const title = this._value.trim();
    if (!title) return;
    this._value = "";
    const created = await this._ws("reminder/create", { list_id: list.id, title });
    if (created) this._flash(this.t("widget.added", { title }));
  }

  /** Put an earlier item back on the list (keeps its section and notes). */
  private async _reAdd(r: Reminder): Promise<void> {
    const result = await this._ws("reminder/complete", { reminder_id: r.id, completed: false });
    if (result) this._flash(this.t("widget.added", { title: r.title }));
  }

  private _flash(text: string): void {
    window.clearTimeout(this._confirmTimer);
    this._confirm = text;
    this._confirmTimer = window.setTimeout(() => (this._confirm = null), CONFIRM_MS);
  }

  static styles = [
    widgetStyles,
    css`
      ha-card {
        padding-bottom: 14px;
      }
      .head-title {
        font-size: 16px;
        font-weight: 600;
      }
      .head-meta {
        display: flex;
        align-items: center;
        gap: 2px;
        color: var(--w-secondary);
        font-size: 15px;
      }
      .icon.small {
        width: 16px;
        height: 16px;
      }
      .icon.tiny {
        width: 14px;
        height: 14px;
      }
      .field {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
        padding: 4px 4px 4px 14px;
        border-radius: 12px;
        background: var(--w-fill);
      }
      .field input {
        flex: 1;
        height: 40px;
        font-size: 17px;
      }
      .send {
        display: grid;
        place-items: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: rgba(120, 120, 128, 0.24);
        color: #fff;
        transition: background 0.15s;
      }
      .send:disabled {
        cursor: default;
      }
      .confirm {
        display: flex;
        align-items: center;
        gap: 4px;
        height: 0;
        overflow: hidden;
        color: #34c759;
        font-size: 14px;
        transition: height 0.2s ease;
      }
      .confirm.shown {
        height: 26px;
      }
      .chips-label {
        margin: 8px 0 6px;
        font-size: 13px;
        color: var(--w-secondary);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-height: 34px;
        padding: 0 12px;
        border-radius: 17px;
        background: var(--w-fill);
        font-size: 15px;
        animation: w-in 0.2s ease both;
      }
      .chip .icon {
        color: var(--list-color);
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    [CARD_TYPE]: HaRemindersAddCard;
  }
}
