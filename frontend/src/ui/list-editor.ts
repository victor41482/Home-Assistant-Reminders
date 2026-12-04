import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { styleMap } from "lit/directives/style-map.js";

import { PALETTE, displayColor, paletteColor } from "../data/colors";
import type { ReminderList } from "../data/model";
import type { Translate } from "../localize";
import { motion, reducedMotion, tokens } from "./styles";

/** Matches --r-close-ms. */
const CLOSE_MS = 240;

export interface ListEditorResult {
  name: string;
  color: string;
  icon: string;
}

/** Icons offered for lists (Material Design Icons, rendered by ha-icon). */
export const LIST_ICONS = [
  "mdi:format-list-bulleted",
  "mdi:bookmark",
  "mdi:pin",
  "mdi:gift",
  "mdi:cake-variant",
  "mdi:school",
  "mdi:bag-personal",
  "mdi:pencil-ruler",
  "mdi:file-document",
  "mdi:book-open-variant",
  "mdi:wallet",
  "mdi:credit-card",
  "mdi:cash",
  "mdi:run",
  "mdi:silverware-fork-knife",
  "mdi:glass-wine",
  "mdi:pill",
  "mdi:stethoscope",
  "mdi:chair-rolling",
  "mdi:home",
  "mdi:office-building",
  "mdi:bank",
  "mdi:tent",
  "mdi:television",
  "mdi:music-note",
  "mdi:laptop",
  "mdi:gamepad-variant",
  "mdi:headphones",
  "mdi:leaf",
  "mdi:carrot",
  "mdi:account",
  "mdi:account-group",
  "mdi:paw",
  "mdi:teddy-bear",
  "mdi:fish",
  "mdi:cart",
  "mdi:shopping",
  "mdi:basket",
  "mdi:soccer",
  "mdi:baseball",
  "mdi:basketball",
  "mdi:football",
  "mdi:tennis",
  "mdi:train",
  "mdi:airplane",
  "mdi:car",
  "mdi:sail-boat",
  "mdi:umbrella",
  "mdi:weather-sunny",
  "mdi:weather-night",
  "mdi:water",
  "mdi:snowflake",
  "mdi:fire",
  "mdi:toolbox",
  "mdi:hammer-wrench",
  "mdi:star",
  "mdi:heart",
  "mdi:lightbulb",
];

@customElement("ha-reminders-list-editor")
export class ListEditor extends LitElement {
  @property({ attribute: false }) public list?: ReminderList;

  @property({ attribute: false }) public t!: Translate;

  @property({ type: Boolean }) public dark = false;

  @state() private _name = "";

  /** The sheet is sliding down before it closes. */
  @state() private _closing = false;

  @state() private _color = PALETTE[7].light;

  @state() private _icon = LIST_ICONS[0];

  public connectedCallback(): void {
    super.connectedCallback();
    if (this.list) {
      this._name = this.list.name;
      this._color = paletteColor(this.list.color)?.light ?? this.list.color;
      this._icon = this.list.icon;
    }
  }

  private _close(result: ListEditorResult | null): void {
    if (this._closing) return;
    // Slide the sheet down first, as on iOS; the result is sent after that.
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
    if (name) this._close({ name, color: this._color, icon: this._icon });
  }

  protected render() {
    const color = displayColor(this._color, this.dark);
    return html`<div class=${classMap({ backdrop: true, dark: this.dark, closing: this._closing })} @click=${() => this._close(null)}>
      <div class="sheet" role="dialog" aria-modal="true" @click=${(e: Event) => e.stopPropagation()}>
        <header class="bar">
          <button class="bar-button" @click=${() => this._close(null)}>${this.t("detail.cancel")}</button>
          <span class="bar-title">${this.list ? this.t("editor.edit_list") : this.t("editor.new_list")}</span>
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
              placeholder=${this.t("editor.name")}
              aria-label=${this.t("editor.name")}
              @input=${(e: Event) => (this._name = (e.target as HTMLInputElement).value)}
              @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this._done()}
            />
          </div>
          <div class="group grid colors" role="radiogroup" aria-label=${this.t("editor.color")}>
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
          <div class="group grid icons" role="radiogroup" aria-label=${this.t("editor.icon")}>
            ${LIST_ICONS.map(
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
          height: min(720px, calc(100% - 64px));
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
        width: 92px;
        height: 92px;
        border-radius: 50%;
        color: #fff;
        --mdc-icon-size: 48px;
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
    "ha-reminders-list-editor": ListEditor;
  }
}
