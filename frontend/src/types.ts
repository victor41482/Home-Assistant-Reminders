/** Minimal subset of the Home Assistant frontend types used by the card. */
export interface HomeAssistant {
  language: string;
  locale?: { language: string };
  themes?: { darkMode?: boolean };
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
}

export interface LovelaceCardConfig {
  type: string;
  title?: string;
  [key: string]: unknown;
}
