import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { styleMap } from "lit/directives/style-map.js";

import { displayColor } from "../data/colors";
import type { ListTemplate } from "../data/model";
import type { Translate } from "../localize";
import { icon, mdiDelete } from "./icons";
import { motion, reducedMotion, tokens } from "./styles";

/** Matches --r-close-ms. */
const CLOSE_MS = 240;

export type TemplateSheetResult =
  | { action: "apply"; templateId: string; name: string }
  | { action: "save"; name: string }
  | { action: "delete"; templateId: string };

/**
 * Sheet for templates. In "apply" mode it lists the saved templates and
 * creates a list from the one that is picked; in "save" mode it asks for a
 * name and saves the open list as a template.
 */
@customElement("ha-reminders-template-sheet")
export class TemplateSheet extends LitElement {
  @property() public mode: "apply" | "save" = "apply";

  @property({ attribute: false }) public templates: ListTemplate[] = [];

  /** Suggested name when saving. */
  @property() public suggestion = "";

  @property({ attribute: false }) public t!: Translate;

  @property({ type: Boolean }) public dark = false;

  @state() private _name = "";

  /** The template picked in "apply" mode, waiting for a list name. */
  @state() private _picked: ListTemplate | null = null;

  @state() private _closing = false;

  public connectedCallback(): void {
    super.connectedCallback();
    this._name = this.suggestion;
  }

  private _close(result: TemplateSheetResult | null): void {
    if (this._closing) return;
    const send = () => this.dispatchEvent(new CustomEvent("sheet-close", { detail: result }));
    if (reducedMotion()) {
      send();
      return;
    }
    this._closing = true;
    window.setTimeout(send, CLOSE_MS);
  }

  private _pick(template: ListTemplate): void {
    this._picked = template;
    this._name = template.name;
  }

  private _done(): void {
    const name = this._name.trim();
    if (!name) return;
    if (this.mode === "save") this._close({ action: "save", name });
    else if (this._picked) this._close({ action: "apply", templateId: this._picked.id, name });
  }

  private _summary(template: ListTemplate): string {
    const subtasks = template.items.reduce((n, item) => n + item.subtasks.length, 0);
    const count = (key: string, n: number) => this.t(n === 1 ? `${key}_one` : key, { count: n });
    const parts = [count("template.reminders", template.items.length)];
    if (template.sections.length) parts.push(count("template.sections", template.sections.length));
    if (subtasks) parts.push(count("template.subtasks", subtasks));
    return parts.join(" · ");
  }

  private _renderName() {
    return html`<div class="group">
      <input
        class="name"
        .value=${this._name}
        placeholder=${this.t("editor.name")}
        aria-label=${this.t("editor.name")}
        @input=${(e: Event) => (this._name = (e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => e.key === "Enter" && !e.isComposing && this._done()}
      />
    </div>`;
  }

  protected render() {
    const saving = this.mode === "save";
    const naming = saving || this._picked !== null;
    return html`<div class=${classMap({ backdrop: true, dark: this.dark, closing: this._closing })} @click=${() => this._close(null)}>
      <div class="sheet" role="dialog" aria-modal="true" @click=${(e: Event) => e.stopPropagation()}>
        <header class="bar">
          <button class="bar-button" @click=${() => (this._picked && !saving ? (this._picked = null) : this._close(null))}>
            ${this._picked && !saving ? this.t("template.back") : this.t("detail.cancel")}
          </button>
          <span class="bar-title">${saving ? this.t("template.save_title") : this.t("template.title")}</span>
          <button class="bar-button strong" ?disabled=${!naming || !this._name.trim()} @click=${this._done}>
            ${saving ? this.t("template.save") : this.t("template.create")}
          </button>
        </header>
        <div class="scroll">
          ${saving
            ? html`<p class="hint">${this.t("template.save_hint")}</p>
                ${this._renderName()}`
            : this._picked
              ? html`<p class="hint">${this.t("template.name_hint")}</p>
                  ${this._renderName()}`
              : this.templates.length === 0
                ? html`<p class="empty">${this.t("template.none")}</p>`
                : html`<div class="group">
                    ${this.templates.map(
                      (template) => html`<div class="row">
                        <button class="pick" @click=${() => this._pick(template)}>
                          <span class="list-icon" style=${styleMap({ background: displayColor(template.color, this.dark) })}>
                            <ha-icon .icon=${template.icon}></ha-icon>
                          </span>
                          <span class="text">
                            <span class="title">${template.name}</span>
                            <span class="sub">${this._summary(template)}</span>
                          </span>
                        </button>
                        <button
                          class="trash"
                          aria-label=${this.t("template.delete", { name: template.name })}
                          @click=${() => this._close({ action: "delete", templateId: template.id })}
                        >
                          ${icon(mdiDelete)}
                        </button>
                      </div>`,
                    )}
                  </div>`}
          ${this._picked && !saving ? this._renderPreview(this._picked) : nothing}
        </div>
      </div>
    </div>`;
  }

  private _renderPreview(template: ListTemplate) {
    const titles = template.items.slice(0, 8);
    return html`<h3>${this.t("template.contents")}</h3>
      <ul class="preview">
        ${titles.map((item) => html`<li>${item.title}</li>`)}
        ${template.items.length > titles.length
          ? html`<li class="more">${this.t("template.more", { count: template.items.length - titles.length })}</li>`
          : nothing}
      </ul>`;
  }

  static styles = [
    tokens,
    motion,
    css`
      .backdrop {
        position: fixed;
        inset: 0;
        z-index: 100;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        background: var(--r-backdrop);
        animation: r-dim-in var(--r-sheet-ms) ease both;
      }
      .sheet {
        display: flex;
        flex-direction: column;
        width: 100%;
        max-width: 560px;
        height: min(560px, calc(100% - 24px));
        background: var(--r-sheet);
        border-radius: 12px 12px 0 0;
        overflow: hidden;
        font-size: 17px;
        animation: r-sheet-up var(--r-sheet-ms) var(--r-ease) both;
      }
      @media (min-width: 700px) and (min-height: 600px) {
        .backdrop {
          align-items: center;
        }
        .sheet {
          border-radius: 14px;
        }
      }
      .bar {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        min-height: 52px;
        padding: 0 16px;
      }
      .bar-title {
        font-weight: 600;
      }
      .bar-button {
        justify-self: start;
        min-height: 44px;
        color: var(--r-accent);
      }
      .bar-button.strong {
        justify-self: end;
        font-weight: 600;
      }
      .bar-button:disabled {
        color: var(--r-tertiary);
      }
      .scroll {
        flex: 1;
        overflow-y: auto;
        padding: 4px 16px 32px;
      }
      .hint,
      .empty {
        margin: 4px 4px 12px;
        font-size: 15px;
        color: var(--r-secondary);
      }
      .empty {
        padding: 32px 0;
        text-align: center;
      }
      h3 {
        margin: 8px 4px;
        font-size: 13px;
        font-weight: 400;
        text-transform: uppercase;
        color: var(--r-secondary);
      }
      .group {
        margin-bottom: 20px;
        border-radius: 12px;
        background: var(--r-card);
        overflow: hidden;
      }
      .dark .group {
        background: #2c2c2e;
      }
      .name {
        width: 100%;
        box-sizing: border-box;
        padding: 14px 16px;
        border: none;
        outline: none;
        background: transparent;
        font-size: 17px;
      }
      .row {
        display: flex;
        align-items: center;
        border-bottom: 0.5px solid var(--r-separator);
      }
      .row:last-child {
        border-bottom: none;
      }
      .pick {
        flex: 1;
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 60px;
        padding: 8px 8px 8px 16px;
        text-align: left;
      }
      .list-icon {
        display: grid;
        place-items: center;
        flex: none;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        color: #fff;
        --mdc-icon-size: 20px;
      }
      .text {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .sub {
        font-size: 13px;
        color: var(--r-secondary);
      }
      .trash {
        display: grid;
        place-items: center;
        width: 48px;
        min-height: 48px;
        color: var(--r-red, #ff3b30);
      }
      .preview {
        margin: 0 0 20px;
        padding: 12px 16px 12px 36px;
        border-radius: 12px;
        background: var(--r-card);
        font-size: 15px;
      }
      .dark .preview {
        background: #2c2c2e;
      }
      .preview li {
        padding: 3px 0;
      }
      .preview .more {
        list-style: none;
        margin-left: -20px;
        color: var(--r-secondary);
      }
      .backdrop.closing {
        animation: r-dim-out var(--r-close-ms) ease forwards;
        pointer-events: none;
      }
      .closing .sheet {
        animation: r-sheet-down var(--r-close-ms) var(--r-ease-in) forwards;
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "ha-reminders-template-sheet": TemplateSheet;
  }
}
