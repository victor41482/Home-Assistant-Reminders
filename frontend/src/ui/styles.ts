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

/**
 * Motion shared by the app, the detail sheet and the list editor. The curve
 * is close to UIKit's default spring; "Reduce motion" turns it all off.
 */
export const motion = css`
  :host {
    --r-ease: cubic-bezier(0.32, 0.72, 0, 1);
    --r-ease-in: cubic-bezier(0.4, 0, 1, 1);
    --r-page-ms: 380ms;
    --r-sheet-ms: 420ms;
    --r-close-ms: 240ms;
  }
  @keyframes r-fade-in {
    from {
      opacity: 0;
    }
  }
  @keyframes r-fade-out {
    to {
      opacity: 0;
    }
  }
  /* Fades only the dimming, not the sheet inside the backdrop. */
  @keyframes r-dim-in {
    from {
      background-color: transparent;
    }
  }
  @keyframes r-dim-out {
    to {
      background-color: transparent;
    }
  }
  @keyframes r-sheet-up {
    from {
      transform: translateY(100%);
    }
  }
  @keyframes r-sheet-down {
    to {
      transform: translateY(100%);
    }
  }
  @keyframes r-expand {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation-duration: 1ms !important;
      transition-duration: 1ms !important;
    }
  }
`;

/** True when the user asked the system for less motion. */
export function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}
