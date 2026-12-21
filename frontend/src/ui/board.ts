import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";

import { type Clock, formatDue, isOverdue } from "../data/dates";
import type { Reminder } from "../data/model";
import type { Section } from "../data/smart";
import type { Translate } from "../localize";
import { icon, mdiCheck, mdiFlag, mdiPlus, mdiRepeat } from "./icons";
import { tokens } from "./styles";

const LONG_PRESS_MS = 350;
const DRAG_SLOP = 6;

/**
 * Board view of a list (as Notion's board): one column per section, with
 * the reminders as cards that can be dragged between columns.
 *
 * Events (all `detail` objects): `board-open` {id}, `board-toggle` {id},
 * `board-add` {sectionId, title}, `board-move` {id, sectionId, previousId},
 * `board-add-section` {name}, `board-rename-section` {sectionId, name, current}.
 */
@customElement("ha-reminders-board")
export class Board extends LitElement {
  /** Columns: the list's sections, the unsectioned one first. */
  @property({ attribute: false }) public sections: Section[] = [];

  /** Subtasks of the cards, to show their progress. */
  @property({ attribute: false }) public subtasks: Reminder[] = [];

  @property({ attribute: false }) public clock!: Clock;

  @property({ attribute: false }) public t!: Translate;

  /** Display color of the list. */
  @property() public color = "#0088FF";

  @property({ type: Boolean }) public dark = false;

  /** Column that has the add field open. */
  @state() private _adding: string | null = null;

  @state() private _addingColumn = false;

  @state() private _dragId: string | null = null;

  @state() private _dropColumn: string | null = null;

  private _emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private _sectionId(section: Section): string | null {
    return section.sectionId ?? null;
  }

  private _cards(section: Section): Reminder[] {
    return section.reminders.filter((r) => r.parent_id === null);
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  protected render() {
    const total = this.sections.reduce((n, s) => n + this._cards(s).length, 0);
    // Without sections the board has a single column; hide its empty heading.
    return html`<div class=${classMap({ board: true, dark: this.dark })} style=${styleMap({ "--page-color": this.color })}>
      ${repeat(
        this.sections,
        (s) => s.key,
        (s) => this._renderColumn(s, total),
      )}
      ${this._renderNewColumn()}
    </div>`;
  }

  private _renderColumn(section: Section, total: number) {
    const cards = this._cards(section);
    const sectionId = this._sectionId(section);
    const key = sectionId ?? "";
    const unsectioned = sectionId === null;
    // The unsectioned column is only shown when it has cards or is the only one.
    if (unsectioned && cards.length === 0 && this.sections.length > 1 && this._adding !== key) {
      return nothing;
    }
    return html`<section
      class=${classMap({ column: true, over: this._dropColumn === key && this._dragId !== null })}
      data-section=${key}
    >
      <header class="column-head">
        ${unsectioned
          ? html`<span class="column-title plain">${this.sections.length > 1 || total > 0 ? this.t("board.no_section") : this.t("board.reminders")}</span>`
          : html`<input
              class="column-title"
              .value=${section.title}
              aria-label=${this.t("detail.section")}
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === "Enter" && !e.isComposing) (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") {
                  (e.target as HTMLInputElement).value = section.title;
                  (e.target as HTMLInputElement).blur();
                }
              }}
              @blur=${(e: Event) => {
                const input = e.target as HTMLInputElement;
                if (input.value.trim() !== section.title) {
                  this._emit("board-rename-section", { sectionId, name: input.value.trim(), current: section.title });
                  input.value = section.title;
                }
              }}
            />`}
        <span class="column-count">${cards.length}</span>
      </header>
      <div class="cards">
        ${repeat(
          cards,
          (r) => r.id,
          (r) => this._renderCard(r),
        )}
        ${this._adding === key ? this._renderAddField(sectionId) : nothing}
      </div>
      <button class="add" @click=${() => this._startAdd(key)}>${icon(mdiPlus)} ${this.t("board.add")}</button>
    </section>`;
  }

  private _renderCard(r: Reminder) {
    const done = r.completed;
    const overdue = isOverdue(r, this.clock);
    const subs = this.subtasks.filter((s) => s.parent_id === r.id);
    const subsDone = subs.filter((s) => s.completed).length;
    const priority = { none: "", low: "!", medium: "!!", high: "!!!" }[r.priority];
    return html`<div
      class=${classMap({ card: true, dragging: this._dragId === r.id })}
      data-id=${r.id}
      @pointerdown=${(e: PointerEvent) => this._pointerDown(e, r)}
    >
      <button
        class=${classMap({ check: true, done })}
        aria-label=${r.title}
        @click=${(e: Event) => {
          e.stopPropagation();
          this._emit("board-toggle", { id: r.id });
        }}
      >
        <span>${done ? icon(mdiCheck) : nothing}</span>
      </button>
      <div class="card-body">
        <div class=${classMap({ "card-title": true, done })}>
          ${priority ? html`<span class="priority">${priority}</span>` : nothing}${r.title}
        </div>
        ${r.notes ? html`<div class="card-notes">${r.notes}</div>` : nothing}
        <div class="card-meta">
          ${r.due
            ? html`<span class=${classMap({ due: true, overdue })}>${formatDue(r, this.clock, this.t)}</span>`
            : nothing}
          ${r.recurrence ? html`<span class="meta-icon">${icon(mdiRepeat)}</span>` : nothing}
          ${r.flagged ? html`<span class="meta-icon flag">${icon(mdiFlag)}</span>` : nothing}
          ${subs.length ? html`<span>${subsDone}/${subs.length}</span>` : nothing}
          ${r.tags.map((tag) => html`<span class="tag">#${tag}</span>`)}
        </div>
      </div>
    </div>`;
  }

  private _renderAddField(sectionId: string | null) {
    return html`<div class="card adding">
      <input
        class="add-input"
        placeholder=${this.t("list.new_reminder")}
        aria-label=${this.t("list.new_reminder")}
        @keydown=${(e: KeyboardEvent) => {
          const input = e.target as HTMLInputElement;
          if (e.key === "Escape") this._adding = null;
          if (e.key !== "Enter" || e.isComposing) return;
          const title = input.value.trim();
          input.value = "";
          // Enter keeps the field open for the next card; an empty one ends.
          if (title) this._emit("board-add", { sectionId, title });
          else this._adding = null;
        }}
        @blur=${(e: Event) => {
          const title = (e.target as HTMLInputElement).value.trim();
          if (title) this._emit("board-add", { sectionId, title });
          this._adding = null;
        }}
      />
    </div>`;
  }

  private _renderNewColumn() {
    return html`<div class="column new-column">
      ${this._addingColumn
        ? html`<input
            class="column-title new"
            placeholder=${this.t("list.new_section")}
            @keydown=${(e: KeyboardEvent) => {
              if (e.key === "Enter" && !e.isComposing) (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") {
                (e.target as HTMLInputElement).value = "";
                (e.target as HTMLInputElement).blur();
              }
            }}
            @blur=${(e: Event) => {
              const name = (e.target as HTMLInputElement).value.trim();
              this._addingColumn = false;
              if (name) this._emit("board-add-section", { name });
            }}
          />`
        : html`<button class="add column-add" @click=${() => this._startAddColumn()}>
            ${icon(mdiPlus)} ${this.t("list.add_section")}
          </button>`}
    </div>`;
  }

  private async _startAdd(key: string): Promise<void> {
    this._adding = key;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLInputElement>(`[data-section="${key}"] .add-input`)?.focus();
  }

  private async _startAddColumn(): Promise<void> {
    this._addingColumn = true;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLInputElement>(".column-title.new")?.focus();
  }

  // ------------------------------------------------------------------
  // Drag and drop
  // ------------------------------------------------------------------

  private _blockScroll = (e: TouchEvent): void => {
    if (this._dragId) e.preventDefault();
  };

  public connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("touchmove", this._blockScroll, { passive: false });
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("touchmove", this._blockScroll);
  }

  private _pointerDown(e: PointerEvent, r: Reminder): void {
    if (e.button !== 0 || r.completed) return;
    if ((e.target as HTMLElement).closest("button, input")) return;
    const card = e.currentTarget as HTMLElement;
    const startX = e.clientX;
    const startY = e.clientY;
    const touch = e.pointerType !== "mouse";
    let mode: "pending" | "drag" | "scroll" = "pending";
    let ghost: HTMLElement | undefined;
    let timer: number | undefined;

    const begin = () => {
      mode = "drag";
      this._dragId = r.id;
      card.setPointerCapture(e.pointerId);
      const rect = card.getBoundingClientRect();
      ghost = card.cloneNode(true) as HTMLElement;
      ghost.classList.add("ghost");
      ghost.style.cssText = `position:fixed;z-index:50;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;pointer-events:none;`;
      this.renderRoot.appendChild(ghost);
      if (touch) navigator.vibrate?.(10);
    };
    if (touch) timer = window.setTimeout(() => mode === "pending" && begin(), LONG_PRESS_MS);

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (mode === "pending" && Math.hypot(dx, dy) > DRAG_SLOP) {
        if (touch) {
          // Moving before the long press means scrolling the board.
          mode = "scroll";
          window.clearTimeout(timer);
        } else {
          begin();
        }
      }
      if (mode !== "drag" || !ghost) return;
      ghost.style.transform = `translate(${dx}px, ${dy}px) rotate(2deg)`;
      this._dropColumn = this._columnAt(ev.clientX)?.dataset.section ?? null;
    };
    const up = (ev: PointerEvent) => {
      window.clearTimeout(timer);
      card.removeEventListener("pointermove", move);
      card.removeEventListener("pointerup", up);
      card.removeEventListener("pointercancel", up);
      card.removeEventListener("lostpointercapture", up);
      ghost?.remove();
      const dragged = mode === "drag";
      this._dragId = null;
      this._dropColumn = null;
      if (dragged) {
        card.addEventListener("click", (c) => c.stopPropagation(), { capture: true, once: true });
        if (ev.type === "pointerup") this._drop(r, ev.clientX, ev.clientY);
      } else if (mode === "pending" && ev.type === "pointerup") {
        this._emit("board-open", { id: r.id });
      }
    };
    card.addEventListener("pointermove", move);
    card.addEventListener("pointerup", up);
    card.addEventListener("pointercancel", up);
    card.addEventListener("lostpointercapture", up);
  }

  private _columnAt(x: number): HTMLElement | undefined {
    const columns = [...this.renderRoot.querySelectorAll<HTMLElement>(".column[data-section]")];
    return (
      columns.find((el) => {
        const rect = el.getBoundingClientRect();
        return x >= rect.left && x <= rect.right;
      }) ??
      // Past the edges: the nearest column.
      columns
        .map((el) => ({ el, d: Math.abs(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 - x) }))
        .sort((a, b) => a.d - b.d)[0]?.el
    );
  }

  private _drop(r: Reminder, x: number, y: number): void {
    const column = this._columnAt(x);
    if (!column) return;
    const key = column.dataset.section ?? "";
    const cards = [...column.querySelectorAll<HTMLElement>(".card[data-id]")];
    let previousId: string | null = null;
    let currentPrevious: string | null = null;
    let seenSelf = false;
    for (const el of cards) {
      if (el.dataset.id === r.id) {
        seenSelf = true;
        continue;
      }
      if (!seenSelf) currentPrevious = el.dataset.id!;
      const rect = el.getBoundingClientRect();
      if (y > rect.top + rect.height / 2) previousId = el.dataset.id!;
    }
    const sectionId = key || null;
    const sectionChanged = sectionId !== (r.section_id ?? null);
    if (!sectionChanged && seenSelf && previousId === currentPrevious) return;
    this._emit("board-move", { id: r.id, sectionId: sectionChanged ? sectionId : undefined, previousId });
  }

  // ------------------------------------------------------------------
  // Styles
  // ------------------------------------------------------------------

  static styles = [
    tokens,
    css`
      :host {
        display: block;
        --column-width: 272px;
      }
      .board {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 4px 16px 24px;
        overflow-x: auto;
        scroll-snap-type: x proximity;
        -webkit-overflow-scrolling: touch;
      }
      .column {
        flex: none;
        box-sizing: border-box;
        width: min(var(--column-width), 82vw);
        padding: 10px 8px 6px;
        border-radius: var(--r-radius, 12px);
        background: var(--r-fill);
        scroll-snap-align: start;
        transition: background-color 0.15s, box-shadow 0.15s;
      }
      .column.over {
        box-shadow: inset 0 0 0 2px var(--page-color);
      }
      .column-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 6px 8px;
      }
      .column-title {
        flex: 1;
        min-width: 0;
        padding: 4px 0;
        border: none;
        outline: none;
        background: transparent;
        font: inherit;
        font-size: 17px;
        font-weight: 700;
        color: var(--page-color);
      }
      .column-title.plain {
        color: var(--r-secondary);
      }
      .column-title.new {
        padding: 10px;
        border-radius: 10px;
        background: var(--r-card);
      }
      .column-count {
        font-size: 15px;
        color: var(--r-secondary);
      }
      .cards {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-height: 8px;
      }
      .card {
        display: flex;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: var(--r-card);
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
        touch-action: pan-x pan-y;
        user-select: none;
        -webkit-user-select: none;
        cursor: pointer;
      }
      .dark .card {
        background: #2c2c2e;
      }
      .card.dragging {
        opacity: 0.35;
      }
      .card.ghost {
        opacity: 0.95;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.3);
      }
      .card.adding {
        cursor: text;
      }
      .add-input {
        width: 100%;
        border: none;
        outline: none;
        background: transparent;
        font: inherit;
        font-size: 17px;
      }
      .check {
        flex: none;
        width: 24px;
        height: 24px;
        margin-top: 1px;
        padding: 0;
        background: none;
      }
      .check > span {
        display: grid;
        place-items: center;
        box-sizing: border-box;
        width: 22px;
        height: 22px;
        border: 1.5px solid var(--page-color);
        border-radius: 50%;
        color: #fff;
      }
      .check.done > span {
        background: var(--page-color);
      }
      .check svg {
        width: 14px;
        height: 14px;
        fill: currentColor;
      }
      .card-body {
        flex: 1;
        min-width: 0;
      }
      .card-title {
        font-size: 17px;
        overflow-wrap: anywhere;
      }
      .card-title.done {
        color: var(--r-secondary);
        text-decoration: line-through;
      }
      .priority {
        margin-right: 4px;
        color: var(--page-color);
        font-weight: 600;
      }
      .card-notes {
        margin-top: 2px;
        font-size: 14px;
        color: var(--r-secondary);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .card-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        margin-top: 4px;
        font-size: 14px;
        color: var(--r-secondary);
      }
      .card-meta:empty {
        display: none;
      }
      .card-meta .overdue {
        color: var(--r-red, #ff3b30);
      }
      .card-meta .tag {
        color: var(--page-color);
      }
      .meta-icon svg {
        width: 14px;
        height: 14px;
        fill: currentColor;
        vertical-align: -2px;
      }
      .meta-icon.flag {
        color: var(--r-orange, #ff9500);
      }
      .add {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        min-height: 40px;
        padding: 0 6px;
        color: var(--page-color);
        font-size: 16px;
        font-weight: 600;
        text-align: left;
      }
      .add svg {
        width: 20px;
        height: 20px;
        fill: currentColor;
      }
      .new-column {
        background: transparent;
        border: 1.5px dashed var(--r-separator);
        padding: 6px 8px;
      }
      @media (prefers-reduced-motion: reduce) {
        .column {
          transition: none;
        }
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "ha-reminders-board": Board;
  }
}
