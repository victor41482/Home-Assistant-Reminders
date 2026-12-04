/** Styles and helpers shared by the widgets. */
import { css } from "lit";

import type { SmartListId } from "../data/smart";
import { mdiCalendarBlank, mdiCalendarToday, mdiCheck, mdiFlag, mdiTrayFull } from "../ui/icons";

/** Colors and icons of the smart lists (as on the app's home screen). */
export const SMART_META: Record<SmartListId, { color: string; icon: string }> = {
  today: { color: "#0088ff", icon: mdiCalendarToday },
  scheduled: { color: "#ff383c", icon: mdiCalendarBlank },
  all: { color: "#3a3a3c", icon: mdiTrayFull },
  flagged: { color: "#ff8d28", icon: mdiFlag },
  completed: { color: "#8e8e93", icon: mdiCheck },
};

export const widgetStyles = css`
  :host {
    display: block;
    --w-text: var(--primary-text-color, #000);
    --w-secondary: var(--secondary-text-color, rgba(60, 60, 67, 0.6));
    --w-separator: var(--divider-color, rgba(60, 60, 67, 0.29));
    --w-fill: rgba(120, 120, 128, 0.12);
    --w-red: #ff383c;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  ha-card {
    padding: 14px 16px 10px;
    overflow: hidden;
    color: var(--w-text);
  }
  button {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .icon {
    width: 22px;
    height: 22px;
    fill: currentColor;
    flex: none;
  }
  .badge {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    color: #fff;
    --mdc-icon-size: 18px;
  }
  .badge .icon {
    width: 18px;
    height: 18px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 36px;
    text-align: left;
  }
  .head-title {
    flex: 1;
    min-width: 0;
    font-size: 17px;
    font-weight: 700;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .head-count {
    font-size: 26px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .status {
    padding: 12px 0;
    color: var(--w-secondary);
    font-size: 15px;
  }
  .check {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
  }
  .check::before {
    /* 44px tap target */
    content: "";
    position: absolute;
    inset: -10px;
  }
  .check > span {
    width: 22px;
    height: 22px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px solid #c7c7cc;
    transition:
      border-color 0.15s,
      background 0.15s;
  }
  .check.done > span {
    border-color: var(--ring);
    background: radial-gradient(circle, var(--ring) 0 7.5px, transparent 8px);
  }
  input {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    outline: none;
    min-width: 0;
  }
  input::placeholder {
    color: var(--w-secondary);
    opacity: 0.8;
  }
  @keyframes w-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      animation-duration: 1ms !important;
      transition-duration: 1ms !important;
    }
  }
`;
