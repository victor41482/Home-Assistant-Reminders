/** Minimal subset of the Home Assistant frontend types used by the card. */
export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
}

export interface Connection {
  subscribeMessage<T>(
    callback: (message: T) => void,
    message: Record<string, unknown>,
  ): Promise<() => Promise<void>>;
}

export interface HomeAssistant {
  language: string;
  locale?: { language: string };
  themes?: { darkMode?: boolean };
  config: { time_zone: string };
  user?: { id: string; name?: string };
  states: Record<string, HassEntity>;
  connection: Connection;
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
}

export interface LovelaceCardConfig {
  type: string;
  /** Smart list id ("today", ...) or list name to open first. */
  start?: string;
  /** "auto" (default): two panes when wide. */
  layout?: "auto" | "single" | "split";
  /** Hide the lists overview and only show the start list. */
  hide_lists?: boolean;
  /** Fill the whole view without a card frame (panel view / own dashboard). */
  full_page?: boolean;
  [key: string]: unknown;
}
