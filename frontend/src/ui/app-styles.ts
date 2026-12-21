import { css } from "lit";

/** Layout and component styles for the app (iOS Reminders look). */
export const appStyles = css`
  :host {
    display: block;
    height: 100%;
    container-type: inline-size;
  }
  .root {
    position: relative;
    display: flex;
    height: 100%;
    min-height: 420px;
    background: var(--r-bg);
    border-radius: var(--ha-card-border-radius, 12px);
    overflow: hidden;
    font-size: 17px;
    line-height: 1.3;
  }
  .toast {
    position: absolute;
    left: 50%;
    bottom: 72px;
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 16px;
    max-width: calc(100% - 32px);
    box-sizing: border-box;
    padding: 10px 10px 10px 18px;
    border-radius: 14px;
    background: rgba(44, 44, 46, 0.94);
    color: #fff;
    font-size: 15px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
    transform: translateX(-50%);
    animation: toast-in 0.25s ease;
  }
  .dark .toast {
    background: rgba(229, 229, 234, 0.96);
    color: #000;
  }
  .toast-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .toast-action {
    flex: none;
    padding: 6px 8px;
    color: #0a84ff;
    font-weight: 600;
    font-size: 15px;
  }
  .dark .toast-action {
    color: #007aff;
  }
  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translate(-50%, 12px);
    }
  }
  :host([panel]) .root {
    border-radius: 0;
    min-height: 0;
  }
  .status,
  .empty {
    margin: auto;
    padding: 32px 24px;
    text-align: center;
    color: var(--r-secondary);
    font-size: 17px;
  }
  .empty {
    margin: 24px auto;
  }

  /* ---- Panes ---- */
  .sidebar {
    width: 320px;
    flex: none;
    overflow-y: auto;
    background: var(--r-bg);
    border-right: 0.5px solid var(--r-separator);
  }
  .content {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
  /* Navigation stack (one column) */
  .content.enter,
  .content.leaving {
    background: var(--r-bg);
    will-change: transform;
  }
  .content.leaving {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .content.push.enter {
    position: relative;
    z-index: 2;
    box-shadow: -10px 0 30px rgba(0, 0, 0, 0.12);
    animation: r-page-in var(--r-page-ms) var(--r-ease) both;
  }
  .content.push.leaving {
    z-index: 1;
    animation: r-page-under var(--r-page-ms) var(--r-ease) both;
  }
  .content.pop.enter {
    position: relative;
    z-index: 1;
    animation: r-page-from-under var(--r-page-ms) var(--r-ease) both;
  }
  .content.pop.leaving {
    z-index: 2;
    box-shadow: -10px 0 30px rgba(0, 0, 0, 0.12);
    animation: r-page-out var(--r-page-ms) var(--r-ease) both;
  }
  @keyframes r-page-in {
    from {
      transform: translateX(100%);
    }
  }
  @keyframes r-page-out {
    to {
      transform: translateX(100%);
    }
  }
  @keyframes r-page-under {
    to {
      transform: translateX(-30%);
      filter: brightness(0.94);
    }
  }
  @keyframes r-page-from-under {
    from {
      transform: translateX(-30%);
      filter: brightness(0.94);
    }
  }
  /* Edit mode and other parts that appear in place */
  .tiles,
  .home .group,
  .home-bar {
    animation: r-fade-in 0.2s ease both;
  }
  .split .content {
    background: var(--r-card);
  }
  .split.dark .content {
    background: #000;
  }

  /* ---- Home ---- */
  .home {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    padding: 12px 16px 0;
    box-sizing: border-box;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 8px;
    border-radius: 10px;
    background: var(--r-fill);
    color: var(--r-secondary);
    margin-bottom: 16px;
  }
  .search svg.icon {
    width: 20px;
    height: 20px;
  }
  .search input {
    flex: 1;
    border: none;
    outline: none;
    background: none;
    font-size: 17px;
    color: var(--r-label);
    min-width: 0;
  }
  .search input::placeholder {
    color: var(--r-secondary);
  }
  .search input::-webkit-search-cancel-button {
    filter: grayscale(1);
  }
  .home-bar {
    display: flex;
    justify-content: flex-end;
    margin: -4px 0 6px;
  }
  .edit-home {
    min-height: 32px;
    padding: 0 4px;
    color: var(--r-accent);
    font-size: 17px;
  }
  .edit-check {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px solid var(--r-tertiary);
    color: #fff;
  }
  .edit-check.on {
    border: none;
    background: var(--r-accent);
  }
  .edit-check .icon {
    width: 16px;
    height: 16px;
  }
  .edit-list .info {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    color: var(--r-accent);
  }
  .edit-list .handle {
    display: grid;
    place-items: center;
    width: 36px;
    height: 44px;
    color: var(--r-tertiary);
    cursor: grab;
    touch-action: none;
  }
  .edit-list.dragging {
    z-index: 5;
    background: var(--r-card);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
    transition: none;
  }
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .tile {
    display: grid;
    grid-template-columns: 1fr auto;
    grid-template-rows: auto auto;
    align-items: start;
    min-height: 80px;
    padding: 10px 12px 9px;
    border-radius: var(--r-radius);
    background: var(--r-card);
    text-align: left;
    box-sizing: border-box;
    transition: background-color 0.15s;
  }
  .dark .tile {
    background: var(--r-card);
  }
  .tile:active,
  .tile.active {
    background: var(--tile-color);
  }
  .tile.active .tile-icon {
    background: #fff;
    color: var(--tile-color);
  }
  .tile.active .tile-count,
  .tile.active .tile-title,
  .tile:active .tile-count,
  .tile:active .tile-title {
    color: #fff;
  }
  .tile-icon {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--tile-color);
    color: #fff;
    font-size: 19px;
  }
  .tile-count {
    font-size: 28px;
    font-weight: 700;
    line-height: 32px;
    letter-spacing: 0.2px;
  }
  .tile-title {
    grid-column: 1 / -1;
    margin-top: 8px;
    font-size: 16px;
    font-weight: 600;
    color: var(--r-secondary);
  }
  .lists-header {
    margin: 26px 0 8px 4px;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.35px;
  }
  .group {
    border-radius: var(--r-radius);
    background: var(--r-card);
    overflow: hidden;
  }
  .list-row {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 52px;
    padding: 0 12px 0 12px;
    text-align: left;
    position: relative;
  }
  .list-row:not(:last-child)::after {
    content: "";
    position: absolute;
    left: 56px;
    right: 0;
    bottom: 0;
    border-bottom: 0.5px solid var(--r-separator);
  }
  .list-row:active,
  .list-row.active {
    background: var(--r-fill-strong);
  }
  .list-icon {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    color: #fff;
    --mdc-icon-size: 18px;
    flex: none;
  }
  .list-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .list-count {
    color: var(--r-secondary);
  }
  .chevron {
    color: var(--r-tertiary);
    width: 22px !important;
    height: 22px !important;
    margin-right: -6px;
  }
  .home-footer {
    position: sticky;
    bottom: 0;
    margin: auto -16px 0;
    padding: 12px 16px 14px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: var(--r-bg);
  }
  .new-reminder,
  .page-add {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 17px;
    font-weight: 600;
    color: var(--r-accent);
  }
  .new-reminder svg.icon,
  .page-add svg.icon {
    width: 26px;
    height: 26px;
  }
  .add-list {
    min-height: 44px;
    color: var(--r-accent);
  }
  [hidden] {
    display: none !important;
  }
  .home-extras {
    display: flex;
    justify-content: space-between;
    margin: -6px 0 10px;
  }
  .home-extras button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    color: var(--r-accent);
    font-size: 15px;
  }
  .home-extras svg.icon {
    width: 20px;
    height: 20px;
  }
  .search-results {
    padding-bottom: 12px;
  }

  /* ---- List page ---- */
  .page {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    padding: 0 0 0 16px;
    box-sizing: border-box;
    background: var(--r-card);
  }
  .dark .page {
    background: #000;
  }
  .page-header {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 48px;
    padding-right: 12px;
    margin-left: -8px;
    background: inherit;
  }
  .back {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--r-accent);
    font-size: 17px;
  }
  .back svg.icon {
    width: 30px;
    height: 30px;
    margin-right: -4px;
  }
  .round {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--r-fill);
    color: var(--r-accent);
    font-size: 20px;
  }
  .menu-anchor {
    position: relative;
  }
  .menu {
    position: absolute;
    right: 0;
    top: 40px;
    min-width: 240px;
    border-radius: 14px;
    background: var(--r-card-raised);
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
    overflow: hidden;
    z-index: 10;
  }
  .dark .menu {
    background: #2c2c2e;
  }
  .menu button {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 0 16px;
    text-align: left;
    font-size: 17px;
  }
  .menu button + button {
    border-top: 0.5px solid var(--r-separator);
  }
  .menu button:active {
    background: var(--r-fill);
  }
  .destructive {
    color: var(--r-red) !important;
  }
  .page-title {
    margin: 2px 0 8px;
    font-size: 34px;
    font-weight: 700;
    letter-spacing: 0.37px;
    line-height: 41px;
    color: var(--page-color, var(--r-label));
  }
  .completed-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 36px;
    padding-right: 16px;
    color: var(--r-secondary);
    font-size: 15px;
    border-bottom: 0.5px solid var(--r-separator);
  }
  .completed-bar button {
    color: var(--page-color, var(--r-accent));
    font-size: 15px;
  }
  .sections {
    flex: 1;
  }
  .section + .section.titled {
    margin-top: 20px;
  }
  .section-title {
    margin: 0;
    padding: 8px 0 6px;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.38px;
    border-bottom: 0.5px solid var(--r-separator);
    cursor: default;
  }
  .section-head {
    display: flex;
    align-items: center;
    border-bottom: 0.5px solid var(--r-separator);
  }
  .section-head .section-title {
    border-bottom: none;
  }
  .section-input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--r-label);
    font-family: inherit;
    width: 100%;
    box-sizing: border-box;
  }
  .section-input::placeholder {
    color: var(--r-tertiary);
  }
  .section-add {
    display: grid;
    place-items: center;
    width: 44px;
    height: 40px;
    color: var(--page-color, var(--r-accent));
    font-size: 22px;
  }
  .page-add {
    position: sticky;
    bottom: 0;
    padding: 10px 0 14px;
    background: inherit;
    z-index: 2;
  }

  /* ---- Rows ---- */
  .rows {
    position: relative;
  }
  .row-wrap {
    position: relative;
    overflow: hidden;
  }
  .row-wrap.subtask {
    margin-left: 34px;
  }
  .row-wrap.dragging {
    z-index: 5;
    overflow: visible;
  }
  .row-wrap.dragging .row {
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    border-radius: 10px;
    transform: scale(1.02);
  }
  .row-actions {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    display: flex;
  }
  .action {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 2px;
    width: 76px;
    color: #fff;
    font-size: 13px;
  }
  .action svg.icon {
    width: 22px;
    height: 22px;
  }
  .action.flag {
    background: var(--r-orange);
  }
  .action.delete {
    background: var(--r-red);
  }
  .row {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 11px 12px 0 0;
    background: var(--r-card);
    transition: transform 0.25s ease;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    min-height: 44px;
    box-sizing: border-box;
  }
  .dark .row {
    background: #000;
  }
  .split.dark .row {
    background: #000;
  }
  .swiped .row {
    transform: translateX(-152px);
  }
  .check {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    margin: -1px 0 0;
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
    border: 1.5px solid var(--r-ring);
    transition:
      border-color 0.15s,
      background 0.15s;
  }
  .check.done > span {
    border-color: var(--ring);
    background: radial-gradient(circle, var(--ring) 0 7.5px, transparent 8px);
  }
  .row::after {
    content: "";
    position: absolute;
    left: 36px;
    right: 0;
    bottom: 0;
    border-bottom: 0.5px solid var(--r-separator);
  }
  .row-body {
    flex: 1;
    min-width: 0;
    padding-bottom: 11px;
    cursor: text;
  }
  .row-title {
    display: flex;
    gap: 4px;
    min-height: 22px;
    word-break: break-word;
  }
  .priority {
    font-weight: 600;
  }
  .title-text.done {
    color: var(--r-secondary);
  }
  .inline-input {
    flex: 1;
    width: 100%;
    border: none;
    outline: none;
    background: none;
    padding: 0;
    font-size: 17px;
    line-height: 22px;
  }
  .inline-notes {
    display: block;
    width: 100%;
    margin-top: 2px;
    padding: 0;
    border: none;
    outline: none;
    background: none;
    resize: none;
    overflow: hidden;
    font: inherit;
    font-size: 15px;
    line-height: 20px;
    color: var(--r-secondary);
    field-sizing: content;
    animation: r-expand 0.2s ease both;
  }
  .inline-notes::placeholder {
    color: var(--r-tertiary);
  }
  .tap-add {
    flex: 1;
    min-height: 120px;
    cursor: text;
  }
  /* In a dashboard card, do not make short lists taller. */
  :host(:not([panel])) .tap-add {
    min-height: 44px;
  }
  .tap-add.disabled {
    cursor: default;
  }
  .row-notes {
    color: var(--r-secondary);
    font-size: 15px;
    margin-top: 2px;
    white-space: pre-wrap;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .row-url {
    display: block;
    margin-top: 2px;
    font-size: 15px;
    color: var(--r-accent);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    margin-top: 2px;
    font-size: 15px;
    color: var(--r-secondary);
  }
  .row-meta > * + *::before {
    content: "";
  }
  .due.overdue {
    color: var(--r-red);
  }
  .meta-icon {
    display: inline-flex;
    font-size: 14px;
  }
  .row-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 2px;
    font-size: 15px;
    color: var(--r-accent);
  }
  .row-flag {
    color: var(--r-orange);
    font-size: 18px;
    padding-top: 1px;
  }
  .info {
    display: none;
    color: var(--r-accent);
    font-size: 24px;
    margin-top: -2px;
    min-width: 28px;
    min-height: 28px;
  }
  .row:hover .info,
  .row:focus-within .info {
    display: grid;
    place-items: center;
  }
  @media (hover: none) {
    .info {
      display: grid;
      place-items: center;
      color: var(--r-tertiary);
    }
  }

  /* ---- Alert ---- */
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    background: var(--r-backdrop);
  }
  .alert {
    width: min(300px, 85%);
    border-radius: 18px;
    background: var(--r-card-raised);
    text-align: center;
    overflow: hidden;
  }
  .dark .alert {
    background: #2c2c2e;
  }
  .alert p {
    margin: 0;
    padding: 20px 16px;
    font-size: 15px;
  }
  .alert-buttons {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border-top: 0.5px solid var(--r-separator);
  }
  .alert-buttons button {
    min-height: 44px;
    color: var(--r-accent);
    font-size: 17px;
  }
  .alert-buttons button + button {
    border-left: 0.5px solid var(--r-separator);
    font-weight: 600;
  }
`;
