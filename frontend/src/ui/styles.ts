import { css } from "lit";

/**
 * iOS-style design tokens (Human Interface Guidelines system colors and
 * grouped backgrounds). ``.dark`` on the root switches to dark values.
 */
export const tokens = css`
  :host {
    --r-bg: #f2f2f7;
    --r-card: #ffffff;
    --r-card-raised: #ffffff;
    --r-label: #000000;
    --r-secondary: rgba(60, 60, 67, 0.6);
    --r-tertiary: rgba(60, 60, 67, 0.3);
    --r-separator: rgba(60, 60, 67, 0.29);
    --r-fill: rgba(120, 120, 128, 0.12);
    --r-fill-strong: rgba(120, 120, 128, 0.2);
    --r-ring: #c7c7cc;
    --r-accent: #0088ff;
    --r-red: #ff383c;
    --r-orange: #ff8d28;
    --r-gray: #8e8e93;
    --r-all: #48484a;
    --r-backdrop: rgba(0, 0, 0, 0.3);
    --r-sheet: #f2f2f7;
    --r-radius: 12px;
    --r-font:
      -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue",
      Arial, sans-serif;
    font-family: var(--r-font);
    -webkit-font-smoothing: antialiased;
    color: var(--r-label);
  }
  .dark {
    --r-bg: #000000;
    --r-card: #1c1c1e;
    --r-card-raised: #2c2c2e;
    --r-label: #ffffff;
    --r-secondary: rgba(235, 235, 245, 0.6);
    --r-tertiary: rgba(235, 235, 245, 0.3);
    --r-separator: rgba(84, 84, 88, 0.6);
    --r-fill: rgba(118, 118, 128, 0.24);
    --r-fill-strong: rgba(118, 118, 128, 0.36);
    --r-ring: #48484a;
    --r-accent: #0091ff;
    --r-red: #ff4245;
    --r-orange: #ff9230;
    --r-all: #8e8e93;
    --r-backdrop: rgba(0, 0, 0, 0.5);
    --r-sheet: #1c1c1e;
    color: var(--r-label);
  }
  button {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    padding: 0;
    margin: 0;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  input,
  textarea,
  select {
    font: inherit;
    color: inherit;
  }
  svg.icon {
    width: 1em;
    height: 1em;
    fill: currentColor;
    flex: none;
  }
`;
