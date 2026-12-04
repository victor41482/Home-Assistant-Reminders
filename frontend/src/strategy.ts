/**
 * Dashboard strategy: a whole dashboard for the app.
 *
 * Create a new dashboard, open its raw configuration editor and use
 *
 *     strategy:
 *       type: custom:ha-reminders
 *
 * The dashboard then has one full-page view with the app, and keeps itself
 * up to date (no cards to maintain).
 */
import { localize } from "./localize";
import type { HomeAssistant } from "./types";

interface StrategyConfig {
  type: string;
  /** Same options as the card: start, layout, hide_lists. */
  start?: string;
  layout?: string;
  hide_lists?: boolean;
}

class HaRemindersDashboardStrategy extends HTMLElement {
  static async generate(config: StrategyConfig, hass: HomeAssistant) {
    const title = localize(hass?.locale?.language ?? hass?.language, "card.name");
    const { type: _type, ...options } = config;
    return {
      title,
      views: [
        {
          title,
          path: "reminders",
          icon: "mdi:format-list-checks",
          type: "panel",
          cards: [{ type: "custom:ha-reminders-card", ...options, full_page: true }],
        },
      ],
    };
  }
}

if (!customElements.get("ll-strategy-dashboard-ha-reminders")) {
  customElements.define("ll-strategy-dashboard-ha-reminders", HaRemindersDashboardStrategy);
}
