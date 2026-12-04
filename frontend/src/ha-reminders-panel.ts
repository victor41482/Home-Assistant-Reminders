import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";

import { localize } from "./localize";
import type { HomeAssistant } from "./types";
import "./ui/app";

/** Full-screen sidebar panel (registered by the integration). */
@customElement("ha-reminders-panel")
export class HaRemindersPanel extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ type: Boolean, reflect: true }) public narrow = false;

  /** ``?start=<list or smart list>`` opens that list (used by the widgets). */
  private get _start(): string | undefined {
    return new URLSearchParams(window.location.search).get("start") ?? undefined;
  }

  private _onLocation = () => this.requestUpdate();

  public connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("location-changed", this._onLocation);
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("location-changed", this._onLocation);
  }

  protected render() {
    const title = localize(this.hass?.locale?.language ?? this.hass?.language, "card.name");
    return html`
      ${this.narrow
        ? html`<div class="toolbar">
            <ha-menu-button .hass=${this.hass} .narrow=${this.narrow}></ha-menu-button>
            <span>${title}</span>
          </div>`
        : ""}
      <ha-reminders-app panel .hass=${this.hass} .config=${{ layout: "auto", start: this._start }}></ha-reminders-app>
    `;
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--primary-background-color);
    }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 4px;
      height: var(--header-height, 56px);
      padding: 0 4px;
      padding-top: env(safe-area-inset-top);
      font-size: 20px;
      color: var(--app-header-text-color, var(--primary-text-color));
      background: var(--app-header-background-color, var(--primary-background-color));
      border-bottom: 1px solid var(--divider-color, transparent);
    }
    ha-reminders-app {
      flex: 1;
      min-height: 0;
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "ha-reminders-panel": HaRemindersPanel;
  }
}
