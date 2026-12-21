import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { styleMap } from "lit/directives/style-map.js";

import { PALETTE, displayColor, paletteColor } from "../data/colors";
import { EMPTY_QUERY, allTags } from "../data/filters";
import type { FilterDue, FilterQuery, Priority, SavedFilter, Snapshot } from "../data/model";
import type { Translate } from "../localize";
import { LIST_ICONS } from "./list-editor";
import { motion, reducedMotion, tokens } from "./styles";

/** Matches --r-close-ms. */
const CLOSE_MS = 240;

export interface FilterEditorResult {
  name: string;
  color: string;
  icon: string;
  query: FilterQuery;
}

const DUES: FilterDue[] = ["any", "overdue", "today", "week", "none"];
const PRIORITIES: Priority[] = ["none", "low", "medium", "high"];

/** Sheet for creating or changing a saved filter (a user-defined smart list). */
@customElement("ha-reminders-filter-editor")
export class FilterEditor extends LitElement {
  @property({ attribute: false }) public filter?: SavedFilter;

  @property({ attribute: false }) public snapshot!: Snapshot;

  @property({ attribute: false }) public t!: Translate;

  @property({ type: Boolean }) public dark = false;

  @state() private _name = "";

  @state() private _color = PALETTE[0].light;

  @state() private _icon = "mdi:filter-variant";

  @state() private _query: FilterQuery = { ...EMPTY_QUERY };

  @state() private _closing = false;

  public connectedCallback(): void {
    super.connectedCallback();
    if (this.filter) {
      this._name = this.filter.name;
      this._color = paletteColor(this.filter.color)?.light ?? this.filter.color;
      this._icon = this.filter.icon;
      this._query = { ...this.filter.query };
    }
  }

  private _close(result: FilterEditorResult | null): void {
    if (this._closing) return;
    const send = () => this.dispatchEvent(new CustomEvent("editor-close", { detail: result }));
    if (reducedMotion()) {
      send();
      return;
    }
    this._closing = true;
    window.setTimeout(send, CLOSE_MS);
  }

  private _done(): void {
    const name = this._name.trim();
    if (name) this._close({ name, color: this._color, icon: this._icon, query: this._query });
  }

  private _set(patch: Partial<FilterQuery>): void {
    this._query = { ...this._query, ...patch };
  }

  private _toggle<K extends "list_ids" | "tags">(key: K, value: string): void {
    const current = this._query[key];
    this._set({ [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] });
  }

  private _chips(options: { value: string; label: string }[], selected: string[], key: "list_ids" | "tags") {
    return html`<div class="chips">
      ${options.map(
        (o) => html`<button
          class=${classMap({ chip: true, on: selected.includes(o.value) })}
          aria-pressed=${selected.includes(o.value) ? "true" : "false"}
          @click=${() => this._toggle(key, o.value)}
        >
          ${o.label}
        </button>`,
      )}
    </div>`;
  }

  private _segment<T extends string>(options: T[], value: T, label: (v: T) => string, pick: (v: T) => void) {
    return html`<div class="segment" role="radiogroup">
      ${options.map(
        (o) => html`<button
          role="radio"
          aria-checked=${o === value ? "true" : "false"}
          class=${classMap({ on: o === value })}
          @click=${() => pick(o)}
        >
          ${label(o)}
        </button>`,
      )}
    </div>`;
  }

  protected render() {
    const color = displayColor(this._color, this.dark);
    const lists = [...this.snapshot.lists].sort((a, b) => a.order - b.order);
    // Tags of the filter stay selectable even when no reminder uses them now.
    const tags = [...new Set([...allTags(this.snapshot), ...this._query.tags])];
    const flagged = this._query.flagged === null ? "any" : this._query.flagged ? "yes" : "no";
    return html`<div class=${classMap({ backdrop: true, dark: this.dark, closing: this._closing })} @click=${() => this._close(null)}>
      <div class="sheet" role="dialog" aria-modal="true" @click=${(e: Event) => e.stopPropagation()}>
        <header class="bar">
          <button class="bar-button" @click=${() => this._close(null)}>${this.t("detail.cancel")}</button>
          <span class="bar-title">${this.filter ? this.t("filter.edit") : this.t("filter.new")}</span>
          <button class="bar-button strong" ?disabled=${!this._name.trim()} @click=${this._done}>
            ${this.t("detail.done")}
          </button>
        </header>
        <div class="scroll">
          <div class="group head">
            <span class="preview" style=${styleMap({ background: color })}>
              <ha-icon .icon=${this._icon}></ha-icon>
            </span>
            <input
              class="name"
              style=${styleMap({ color })}
              .value=${this._name}
              placeholder=${this.t("filter.name")}
              aria-label=${this.t("filter.name")}
              @input=${(e: Event) => (this._name = (e.target as HTMLInputElement).value)}
              @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this._done()}
            />
          </div>
          <div class="group grid" role="radiogroup" aria-label=${this.t("editor.color")}>
            ${PALETTE.map(
              (c) => html`<button
                role="radio"
                aria-checked=${c.light === this._color ? "true" : "false"}
                aria-label=${c.name}
                class=${classMap({ swatch: true, selected: c.light === this._color })}
                style=${styleMap({ background: this.dark ? c.dark : c.light })}
                @click=${() => (this._color = c.light)}
              ></button>`,
            )}
          </div>
          <h3>${this.t("filter.conditions")}</h3>
          <div class="group rows">
            <div class="field">
              <span class="label">${this.t("filter.due")}</span>
              ${this._segment(DUES, this._query.due, (v) => this.t(`filter.due.${v}`), (due) => this._set({ due }))}
            </div>
            <div class="field">
              <span class="label">${this.t("detail.flag")}</span>
              ${this._segment(
                ["any", "yes", "no"],
                flagged,
                (v) => this.t(`filter.flag.${v}`),
                (v) => this._set({ flagged: v === "any" ? null : v === "yes" }),
              )}
            </div>
            <div class="field">
              <span class="label">${this.t("filter.min_priority")}</span>
              ${this._segment(
                PRIORITIES,
                this._query.min_priority,
                (v) => this.t(`filter.priority.${v}`),
                (min_priority) => this._set({ min_priority }),
              )}
            </div>
            <div class="field">
              <span class="label">${this.t("filter.lists")}</span>
              ${this._chips(
                lists.map((l) => ({ value: l.id, label: l.name })),
                this._query.list_ids,
                "list_ids",
              )}
              <span class="hint">${this.t("filter.lists_hint")}</span>
            </div>
            <div class="field">
              <span class="label">${this.t("detail.tags")}</span>
              ${tags.length
                ? this._chips(
                    tags.map((tag) => ({ value: tag, label: `#${tag}` })),
                    this._query.tags,
                    "tags",
                  )
                : html`<span class="hint">${this.t("filter.no_tags")}</span>`}
            </div>
          </div>
          <h3>${this.t("editor.icon")}</h3>
          <div class="group grid icons" role="radiogroup" aria-label=${this.t("editor.icon")}>
            ${["mdi:filter-variant", ...LIST_ICONS].map(
              (name) => html`<button
                role="radio"
                aria-checked=${name === this._icon ? "true" : "false"}
                aria-label=${name.replace("mdi:", "")}
                class=${classMap({ glyph: true, selected: name === this._icon })}
                @click=${() => (this._icon = name)}
              >
                <ha-icon .icon=${name}></ha-icon>
              </button>`,
            )}
          </div>
        </div>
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
        animation: r-dim-in var(--r-sheet-ms) ease both;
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
        animation: r-sheet-up var(--r-sheet-ms) var(--r-ease) both;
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
      }
      .scroll {
        flex: 1;
        overflow-y: auto;
        padding: 4px 16px 32px;
      }
      h3 {
        margin: 8px 4px 8px;
        font-size: 13px;
        font-weight: 400;
        text-transform: uppercase;
        color: var(--r-secondary);
      }
      .group {
        margin-bottom: 20px;
        border-radius: 12px;
        background: var(--r-card);
      }
      .dark .group {
        background: #2c2c2e;
      }
      .head {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 16px;
        padding: 20px 16px 16px;
      }
      .preview {
        display: grid;
        place-items: center;
        width: 76px;
        height: 76px;
        border-radius: 50%;
        color: #fff;
        --mdc-icon-size: 40px;
        box-shadow: 0 6px 16px rgba(0, 0, 0, 0.15);
      }
      .name {
        width: 100%;
        box-sizing: border-box;
        padding: 12px;
        border: none;
        outline: none;
        border-radius: 12px;
        background: var(--r-fill);
        text-align: center;
        font-size: 22px;
        font-weight: 700;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
        gap: 12px;
        padding: 16px;
        justify-items: center;
      }
      .swatch,
      .glyph {
        position: relative;
        width: 40px;
        height: 40px;
        border-radius: 50%;
      }
      .swatch.selected::after,
      .glyph.selected::after {
        content: "";
        position: absolute;
        inset: -5px;
        border-radius: 50%;
        border: 3px solid var(--r-ring);
      }
      .glyph {
        display: grid;
        place-items: center;
        background: var(--r-fill);
        color: var(--r-secondary);
        --mdc-icon-size: 22px;
      }
      .rows {
        padding: 4px 16px;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px 0;
        border-bottom: 0.5px solid var(--r-separator, rgba(128, 128, 128, 0.3));
      }
      .field:last-child {
        border-bottom: none;
      }
      .label {
        font-size: 15px;
        color: var(--r-secondary);
      }
      .hint {
        font-size: 13px;
        color: var(--r-tertiary);
      }
      .segment {
        display: flex;
        padding: 2px;
        border-radius: 9px;
        background: var(--r-fill);
      }
      .segment button {
        flex: 1;
        min-height: 36px;
        padding: 0 2px;
        border-radius: 7px;
        font-size: 13px;
        white-space: nowrap;
      }
      .segment button.on {
        background: var(--r-card);
        font-weight: 600;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
      }
      .dark .segment button.on {
        background: #636366;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .chip {
        min-height: 36px;
        padding: 0 14px;
        border-radius: 18px;
        background: var(--r-fill);
        font-size: 15px;
      }
      .chip.on {
        background: var(--r-accent);
        color: #fff;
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
    "ha-reminders-filter-editor": FilterEditor;
  }
}
