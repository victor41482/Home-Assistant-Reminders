import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import { localize } from "./localize";
import type { HomeAssistant, LovelaceCardConfig } from "./types";

const CARD_TYPE = "ha-reminders-card";

/**
 * Placeholder card. The Apple Reminders-style UI arrives in a later phase;
 * this establishes the element, build pipeline and i18n.
 */
@customElement(CARD_TYPE)
export class HaRemindersCard extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @state() private _config?: LovelaceCardConfig;

  public setConfig(config: LovelaceCardConfig): void {
    if (!config) {
      throw new Error("Invalid configuration");
    }
    this._config = config;
  }

  public getCardSize(): number {
    return 3;
  }

  public static getStubConfig(): Partial<LovelaceCardConfig> {
    return {};
  }

  private _t(key: string): string {
    return localize(this.hass?.locale?.language ?? this.hass?.language, key);
  }

  protected render() {
    if (!this._config) {
      return nothing;
    }
    return html`
      <ha-card>
        <div class="header">${this._config.title ?? this._t("card.name")}</div>
        <div class="content">${this._t("card.placeholder")}</div>
      </ha-card>
    `;
  }

  static styles = css`
    :host {
      --ha-reminders-accent: #007aff;
      font-family:
        -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue",
        var(--paper-font-body1_-_font-family, sans-serif);
    }
    .header {
      padding: 16px 16px 4px;
      font-size: 28px;
      font-weight: 700;
      color: var(--ha-reminders-accent);
    }
    .content {
      padding: 4px 16px 16px;
      color: var(--secondary-text-color);
    }
  `;
}

window.customCards = window.customCards ?? [];
window.customCards.push({
  type: CARD_TYPE,
  name: localize(navigator.language, "card.name"),
  description: localize(navigator.language, "card.description"),
  preview: true,
  documentationURL: "https://github.com/victor41482/Home-Assistant-Reminders",
});

console.info(`%c HA-REMINDERS-CARD %c ${__CARD_VERSION__} `, "color:#fff;background:#007aff", "");

declare global {
  interface HTMLElementTagNameMap {
    [CARD_TYPE]: HaRemindersCard;
  }
}
