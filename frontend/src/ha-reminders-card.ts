import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import { localize } from "./localize";
import type { HomeAssistant, LovelaceCardConfig } from "./types";
import "./ui/app";
import "./ha-reminders-panel";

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
    const t = (key: string, hass?: HomeAssistant) => localize(hass?.locale?.language ?? hass?.language, key);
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
      ],
      computeLabel: (schema: { name: string }, hass?: HomeAssistant) => t(`editor.${schema.name}`, hass),
      computeHelper: (schema: { name: string }, hass?: HomeAssistant) => t(`editor.${schema.name}_help`, hass),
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
  `;
}

window.customCards = window.customCards ?? [];
window.customCards.push({
  type: CARD_TYPE,
  name: localize(navigator.language, "card.name"),
  description: localize(navigator.language, "card.description"),
  preview: false,
  documentationURL: "https://github.com/victor41482/Home-Assistant-Reminders",
});

console.info(`%c HA-REMINDERS-CARD %c ${__CARD_VERSION__} `, "color:#fff;background:#0088ff", "");

declare global {
  interface HTMLElementTagNameMap {
    [CARD_TYPE]: HaRemindersCard;
  }
}
