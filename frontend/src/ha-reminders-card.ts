import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import { localize } from "./localize";
import type { HomeAssistant, LovelaceCardConfig } from "./types";
import "./ui/app";
import "./ha-reminders-panel";
import "./strategy";
import "./widgets/add-card";
import "./widgets/list-card";

const CARD_TYPE = "ha-reminders-card";

/** Lovelace card: the full reminders app inside a dashboard card. */
@customElement(CARD_TYPE)
export class HaRemindersCard extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @state() private _config?: LovelaceCardConfig;

  public setConfig(config: LovelaceCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.layout && !["auto", "single", "split"].includes(config.layout)) {
      throw new Error("layout must be auto, single or split");
    }
    this._config = config;
    // Full page (the dashboard strategy, or a panel view): no card frame.
    this.toggleAttribute("full-page", Boolean(config.full_page));
  }

  public getCardSize(): number {
    return 8;
  }

  /** Sections view: full width by default, tall enough for a list. */
  public getGridOptions() {
    return { columns: "full", rows: 8, min_columns: 6, min_rows: 4 };
  }

  /** Visual editor (built-in form editor of Home Assistant). */
  public static getConfigForm() {
    // The form may not pass hass to these callbacks; use the browser language.
    const t = (key: string) => localize(navigator.language, key);
    return {
      schema: [
        {
          name: "start",
          selector: {
            select: {
              mode: "dropdown",
              custom_value: true,
              options: ["today", "scheduled", "all", "flagged", "completed"].map((value) => ({
                value,
                label: localize(navigator.language, `smart.${value}`),
              })),
            },
          },
        },
        {
          name: "layout",
          selector: {
            select: {
              mode: "dropdown",
              options: ["auto", "single", "split"].map((value) => ({
                value,
                label: localize(navigator.language, `editor.layout_${value}`),
              })),
            },
          },
        },
        { name: "hide_lists", selector: { boolean: {} } },
        { name: "full_page", selector: { boolean: {} } },
      ],
      computeLabel: (schema: { name: string }) => t(`editor.${schema.name}`),
      computeHelper: (schema: { name: string }) => t(`editor.${schema.name}_help`),
    };
  }

  public static getStubConfig(): Partial<LovelaceCardConfig> {
    return { start: "today" };
  }

  protected render() {
    if (!this._config) return nothing;
    return html`<ha-card>
      <ha-reminders-app .hass=${this.hass} .config=${this._config}></ha-reminders-app>
    </ha-card>`;
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    ha-card {
      height: 100%;
      overflow: hidden;
      min-height: 480px;
    }
    ha-reminders-app {
      height: 100%;
    }
    :host([full-page]) ha-card {
      height: calc(100dvh - var(--header-height, 56px) - env(safe-area-inset-top, 0px));
      min-height: 0;
      border: none;
      border-radius: 0;
      box-shadow: none;
    }
    :host([full-page]) ha-reminders-app {
      --ha-card-border-radius: 0;
    }
  `;
}

const DOCS = "https://github.com/victor41482/Home-Assistant-Reminders";
window.customCards = window.customCards ?? [];
window.customCards.push(
  {
    type: CARD_TYPE,
    name: localize(navigator.language, "card.name"),
    description: localize(navigator.language, "card.description"),
    preview: false,
    documentationURL: DOCS,
  },
  {
    type: "ha-reminders-list-card",
    name: localize(navigator.language, "widget.list_card_name"),
    description: localize(navigator.language, "widget.list_card_description"),
    preview: true,
    documentationURL: DOCS,
  },
  {
    type: "ha-reminders-add-card",
    name: localize(navigator.language, "widget.add_card_name"),
    description: localize(navigator.language, "widget.add_card_description"),
    preview: true,
    documentationURL: DOCS,
  },
);

console.info(`%c HA-REMINDERS-CARD %c ${__CARD_VERSION__} `, "color:#fff;background:#0088ff", "");

declare global {
  interface HTMLElementTagNameMap {
    [CARD_TYPE]: HaRemindersCard;
  }
}
