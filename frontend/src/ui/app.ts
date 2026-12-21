import { LitElement, type PropertyValues, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";

import { displayColor } from "../data/colors";
import { type Clock, dayKey, formatDue, formatTime, isOverdue } from "../data/dates";
import { filterCount, filterSections } from "../data/filters";
import type { Reminder, ReminderList, SavedFilter, Snapshot } from "../data/model";
import {
  SMART_LISTS,
  type Section,
  type SmartListId,
  listCount,
  listReminders,
  listSections,
  search,
  smartCount,
  smartSections,
} from "../data/smart";
import { type Translate, translator, uiLanguage } from "../localize";
import type { HomeAssistant } from "../types";
import "./board";
import "./detail-sheet";
import type { DetailResult } from "./detail-sheet";
import {
  icon,
  mdiCalendarBlank,
  mdiCalendarToday,
  mdiCheck,
  mdiChevronLeft,
  mdiChevronRight,
  mdiDelete,
  mdiDotsHorizontal,
  mdiDragHorizontalVariant,
  mdiFilterVariant,
  mdiFlag,
  mdiInformationOutline,
  mdiMagnify,
  mdiMapMarker,
  mdiPlus,
  mdiPlusCircle,
  mdiRepeat,
  mdiTrayFull,
  mdiViewAgenda,
} from "./icons";
import "./filter-editor";
import type { FilterEditorResult } from "./filter-editor";
import "./list-editor";
import type { ListEditorResult } from "./list-editor";
import { appStyles } from "./app-styles";
import "./template-sheet";
import type { TemplateSheetResult } from "./template-sheet";
import { motion, reducedMotion, tokens } from "./styles";

export type Route =
  | { kind: "home" }
  | { kind: "smart"; id: SmartListId }
  | { kind: "list"; id: string }
  | { kind: "filter"; id: string };

export interface AppConfig {
  start?: string;
  layout?: "auto" | "single" | "split";
  hide_lists?: boolean;
}

interface NewRow {
  listId: string;
  /** Insert after this reminder; undefined appends. */
  previousId?: string | null;
  parentId?: string | null;
  due?: string | null;
  flagged?: boolean;
  /** List section the reminder is created in. */
  sectionId?: string | null;
  /** Section the row is shown in. */
  sectionKey: string;
}

interface SmartMeta {
  title: string;
  color: string;
  icon: string;
}

const SPLIT_MIN_WIDTH = 720;
const LINGER_MS = 1500;
/** How long a delete can be undone. */
const UNDO_MS = 5000;
/** Matches --r-page-ms. */
const PAGE_MS = 380;
const LONG_PRESS_MS = 450;
const SWIPE_OPEN = -152;

@customElement("ha-reminders-app")
export class ReminderApp extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config: AppConfig = {};

  /** True when used as a full-height sidebar panel. */
  @property({ type: Boolean, reflect: true }) public panel = false;

  /** The snapshot shown: the server's, without reminders pending deletion. */
  @state() private _snapshot?: Snapshot;

  /** The latest snapshot from the server. */
  private _raw?: Snapshot;

  /** A delete that can still be undone; sent when the toast times out. */
  @state() private _pendingDelete: { ids: string[]; title: string; timer: number } | null = null;

  @state() private _status: "connecting" | "ready" | "not_set_up" = "connecting";

  @state() private _route: Route = { kind: "home" };

  @state() private _wide = false;

  @state() private _query = "";

  @state() private _showCompleted: Record<string, boolean> = {};

  @state() private _lingering = new Set<string>();

  @state() private _editingId: string | null = null;

  @state() private _newRow: NewRow | null = null;

  /** A row was being typed in when the empty area was pressed. */
  private _fillWasEditing = false;

  @state() private _detail: { id?: string; defaults?: Partial<Reminder> } | null = null;

  @state() private _listEditor: { id?: string } | null = null;

  @state() private _filterEditor: { id?: string } | null = null;

  @state() private _templateSheet: { mode: "apply" | "save"; list?: ReminderList } | null = null;

  /** Lists shown as a board on this device. */
  @state() private _boards: string[] = [];

  @state() private _menu = false;

  @state() private _newSection = false;

  @state() private _confirm: { text: string; action: () => void } | null = null;

  @state() private _swiped: string | null = null;

  @state() private _dragId: string | null = null;

  /** The home screen is in edit mode (show/hide smart lists, reorder lists). */
  @state() private _editHome = false;

  /** Smart lists hidden on this device (as in Apple's app). */
  @state() private _hiddenSmart: SmartListId[] = [];

  @state() private _dragListId: string | null = null;

  /** The page sliding out while another slides in (one column only). */
  @state() private _leaving: { route: Route; dir: "push" | "pop"; scroll: number } | null = null;

  private _leaveTimer?: number;

  private _hiddenLoadedKey?: string;

  private _unsubscribe?: Promise<() => Promise<void>>;

  private _resize?: ResizeObserver;

  private _now = new Date();

  private _tick?: number;

  private _startApplied = false;

  // ------------------------------------------------------------------
  // Lifecycle and data
  // ------------------------------------------------------------------

  public connectedCallback(): void {
    super.connectedCallback();
    this._subscribe();
    this._resize = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      const wide = width >= SPLIT_MIN_WIDTH;
      if (wide !== this._wide) this._wide = wide;
    });
    this._resize.observe(this);
    // Refresh relative dates ("I dag") once a minute.
    this._tick = window.setInterval(() => {
      this._now = new Date();
      this.requestUpdate();
    }, 60_000);
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this._resize?.disconnect();
    window.clearInterval(this._tick);
    this._flushDelete();
    const unsub = this._unsubscribe;
    this._unsubscribe = undefined;
    unsub?.then((fn) => fn()).catch(() => undefined);
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && !this._unsubscribe) this._subscribe();
    // A new start list (e.g. the panel opened from a widget): go there.
    const previous = changed.get("config") as AppConfig | undefined;
    if (previous && previous.start !== this.config.start && this.config.start) {
      this._startApplied = false;
      this._applyStart();
    }
    if (changed.has("hass") && this._hiddenKey !== this._hiddenLoadedKey) {
      this._hiddenLoadedKey = this._hiddenKey;
      this._hiddenSmart = this._loadHiddenSmart();
      this._boards = this._loadBoards();
    }
  }

  private _subscribe(): void {
    if (!this.hass || this._unsubscribe || !this.isConnected) return;
    this._unsubscribe = this.hass.connection.subscribeMessage<Snapshot>(
      (snapshot) => {
        this._raw = snapshot;
        this._applyHidden();
        this._status = "ready";
        this._applyStart();
      },
      { type: "ha_reminders/subscribe" },
    );
    this._unsubscribe.catch(() => {
      this._status = "not_set_up";
      this._unsubscribe = undefined;
    });
  }

  private _applyStart(): void {
    if (this._startApplied || !this._snapshot) return;
    this._startApplied = true;
    // Without the overview there must be a list to show.
    const start = this.config.start ?? (this.config.hide_lists ? "today" : undefined);
    if (start && (SMART_LISTS as string[]).includes(start)) {
      this._route = { kind: "smart", id: start as SmartListId };
      return;
    }
    if (start) {
      const list = this._snapshot.lists.find(
        (l) => l.id === start || l.name.toLocaleLowerCase() === start.toLocaleLowerCase(),
      );
      if (list) this._route = { kind: "list", id: list.id };
      else {
        const filter = (this._snapshot.filters ?? []).find(
          (f) => f.id === start || f.name.toLocaleLowerCase() === start.toLocaleLowerCase(),
        );
        if (filter) this._route = { kind: "filter", id: filter.id };
      }
    }
  }

  private async _ws<T = unknown>(type: string, data: Record<string, unknown> = {}): Promise<T | undefined> {
    try {
      return await this.hass!.callWS<T>({ type: `ha_reminders/${type}`, ...data });
    } catch (err: any) {
      const key = err?.translation_key ?? err?.code;
      const translated = key ? this.t(`error.${key}`) : "";
      const message =
        translated && translated !== `error.${key}`
          ? translated
          : this.t("error.generic", { message: err?.message ?? String(err) });
      this.dispatchEvent(
        new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }),
      );
      return undefined;
    }
  }

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------

  public get t(): Translate {
    return translator(this.hass?.locale?.language ?? this.hass?.language);
  }

  private get _dark(): boolean {
    return Boolean(this.hass?.themes?.darkMode);
  }

  private get _clock(): Clock {
    return {
      now: this._now,
      timeZone: this.hass?.config.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      language: uiLanguage(this.hass?.locale?.language ?? this.hass?.language),
    };
  }

  private get _split(): boolean {
    const layout = this.config.layout ?? "auto";
    if (this.config.hide_lists) return false;
    return layout === "split" || (layout === "auto" && this._wide);
  }

  private _color(hex: string): string {
    return displayColor(hex, this._dark);
  }

  private _list(id: string): ReminderList | undefined {
    return this._snapshot?.lists.find((l) => l.id === id);
  }

  private _filters(): SavedFilter[] {
    return [...(this._snapshot?.filters ?? [])].sort((a, b) => a.order - b.order);
  }

  private _sortedLists(): ReminderList[] {
    return [...(this._snapshot?.lists ?? [])].sort((a, b) => a.order - b.order);
  }

  private _smartMeta(id: SmartListId): SmartMeta {
    const meta: Record<SmartListId, Omit<SmartMeta, "title">> = {
      today: { color: "var(--r-accent)", icon: mdiCalendarToday },
      scheduled: { color: "var(--r-red)", icon: mdiCalendarBlank },
      all: { color: "var(--r-all)", icon: mdiTrayFull },
      flagged: { color: "var(--r-orange)", icon: mdiFlag },
      completed: { color: "var(--r-gray)", icon: mdiCheck },
    };
    return { title: this.t(`smart.${id}`), ...meta[id] };
  }

  /** The route shown in the content pane. */
  private get _contentRoute(): Route {
    if (this._split && this._route.kind === "home") return { kind: "smart", id: "today" };
    return this._route;
  }

  private _navigate(route: Route): void {
    const from = this._route;
    // One column: slide like a navigation stack (list in from the right,
    // back to the overview from the left).
    if (!this._split && !reducedMotion() && (from.kind === "home") !== (route.kind === "home")) {
      const current = this.renderRoot.querySelector<HTMLElement>("main.content:not(.leaving)");
      window.clearTimeout(this._leaveTimer);
      this._leaving = { route: from, dir: route.kind === "home" ? "pop" : "push", scroll: current?.scrollTop ?? 0 };
      this._leaveTimer = window.setTimeout(() => (this._leaving = null), PAGE_MS);
    }
    this._route = route;
    this._query = "";
    this._newRow = null;
    this._editingId = null;
    this._swiped = null;
    this._menu = false;
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  protected render() {
    const classes = { root: true, dark: this._dark, split: this._split, panel: this.panel };
    if (this._status !== "ready" || !this._snapshot) {
      return html`<div class=${classMap(classes)}>
        <div class="status">
          ${this._status === "not_set_up" ? this.t("status.not_set_up") : this.t("status.connecting")}
        </div>
      </div>`;
    }
    const route = this._contentRoute;
    return html`
      <div class=${classMap(classes)}>
        ${this._split
          ? html`<aside class="sidebar">${this._renderHome()}</aside>
              <main class="content">${this._renderContent(route)}</main>`
          : html`${this._renderLeaving()}
            ${route.kind === "home"
              ? html`<main class=${classMap(this._pageClasses(true))}>${this._renderHome()}</main>`
              : html`<main class=${classMap(this._pageClasses(false))}>${this._renderContent(route)}</main>`}`}
        ${this._renderUndo()} ${this._renderOverlays()}
      </div>
    `;
  }

  private _pageClasses(home: boolean): Record<string, boolean> {
    const dir = this._leaving?.dir;
    return { content: true, "home-only": home, enter: Boolean(dir), push: dir === "push", pop: dir === "pop" };
  }

  private _renderLeaving() {
    const leaving = this._leaving;
    if (!leaving) return nothing;
    const home = leaving.route.kind === "home";
    return html`<main
      class=${classMap({ content: true, "home-only": home, leaving: true, [leaving.dir]: true })}
      aria-hidden="true"
      inert
    >
      ${home ? this._renderHome() : this._renderContent(leaving.route)}
    </main>`;
  }

  protected updated(): void {
    // Keep the outgoing page where it was scrolled to while it slides out.
    const leaving = this._leaving;
    const el = leaving && this.renderRoot.querySelector<HTMLElement>("main.leaving");
    if (el && el.dataset.scrolled !== "1") {
      el.scrollTop = leaving.scroll;
      el.dataset.scrolled = "1";
    }
  }

  private _renderHome() {
    const searching = this._query.trim() !== "";
    return html`
      <div class="home">
        ${searching
          ? nothing
          : html`<div class="home-bar">
              <button class="edit-home" @click=${() => this._toggleEditHome()}>
                ${this._editHome ? this.t("common.done") : this.t("home.edit")}
              </button>
            </div>`}
        <label class="search">
          ${icon(mdiMagnify)}
          <input
            type="search"
            .value=${this._query}
            placeholder=${this.t("home.search")}
            @input=${(e: Event) => (this._query = (e.target as HTMLInputElement).value)}
          />
        </label>
        ${searching && !this._split
          ? this._renderSearch()
          : html`
              ${this._editHome ? this._renderSmartEditor() : this._renderTiles()}
              <h2 class="lists-header">${this.t("home.my_lists")}</h2>
              ${this._editHome ? this._renderListEditorRows() : this._renderListRows()}
            `}
        <div class="home-extras">
          <button @click=${() => (this._filterEditor = {})}>${icon(mdiFilterVariant)} ${this.t("home.new_filter")}</button>
          <button @click=${() => (this._templateSheet = { mode: "apply" })}>
            ${icon(mdiViewAgenda)} ${this.t("home.from_template")}
          </button>
        </div>
        <div class="home-footer">
          <button class="new-reminder" @click=${() => this._openCreate()}>
            ${icon(mdiPlusCircle)} ${this.t("home.new_reminder")}
          </button>
          <button class="add-list" @click=${() => (this._listEditor = {})}>${this.t("home.add_list")}</button>
        </div>
      </div>
    `;
  }

  private _renderTiles() {
    const snapshot = this._snapshot!;
    const clock = this._clock;
    const shown = SMART_LISTS.filter((id) => !this._hiddenSmart.includes(id));
    const filters = this._filters();
    if (!shown.length && !filters.length) return nothing;
    return html`<div class="tiles">
      ${filters.map((filter) => {
        const active = this._split && this._contentRoute.kind === "filter" && this._contentRoute.id === filter.id;
        return html`<button
          class=${classMap({ tile: true, filter: true, active })}
          style=${styleMap({ "--tile-color": this._color(filter.color) })}
          @click=${() => this._navigate({ kind: "filter", id: filter.id })}
        >
          <span class="tile-icon"><ha-icon .icon=${filter.icon}></ha-icon></span>
          <span class="tile-count">${filterCount(filter, snapshot, clock)}</span>
          <span class="tile-title">${filter.name}</span>
        </button>`;
      })}
      ${shown.map((id) => {
        const meta = this._smartMeta(id);
        const active = this._contentRoute.kind === "smart" && this._contentRoute.id === id && this._split;
        return html`<button
          class=${classMap({ tile: true, active })}
          style=${styleMap({ "--tile-color": meta.color })}
          @click=${() => this._navigate({ kind: "smart", id })}
        >
          <span class="tile-icon">${icon(meta.icon)}</span>
          <span class="tile-count">${id === "completed" ? "" : smartCount(id, snapshot, clock)}</span>
          <span class="tile-title">${meta.title}</span>
        </button>`;
      })}
    </div>`;
  }

  private _renderSmartEditor() {
    return html`<div class="group">
      ${SMART_LISTS.map((id) => {
        const meta = this._smartMeta(id);
        const shown = !this._hiddenSmart.includes(id);
        return html`<button
          class="list-row"
          role="switch"
          aria-checked=${shown ? "true" : "false"}
          @click=${() => this._toggleSmart(id)}
        >
          <span class=${classMap({ "edit-check": true, on: shown })}>${shown ? icon(mdiCheck) : nothing}</span>
          <span class="list-icon" style=${styleMap({ background: meta.color })}>${icon(meta.icon)}</span>
          <span class="list-name">${meta.title}</span>
        </button>`;
      })}
    </div>`;
  }

  private _renderListRows() {
    const snapshot = this._snapshot!;
    return html`<div class="group">
      ${repeat(
        this._sortedLists(),
        (list) => list.id,
        (list) => {
          const active = this._split && this._contentRoute.kind === "list" && this._contentRoute.id === list.id;
          return html`<button
            class=${classMap({ "list-row": true, active })}
            @click=${() => this._navigate({ kind: "list", id: list.id })}
          >
            <span class="list-icon" style=${styleMap({ background: this._color(list.color) })}>
              <ha-icon .icon=${list.icon}></ha-icon>
            </span>
            <span class="list-name">${list.name}</span>
            <span class="list-count">${listCount(list, snapshot)}</span>
            ${icon(mdiChevronRight, "icon chevron")}
          </button>`;
        },
      )}
    </div>`;
  }

  private _renderListEditorRows() {
    return html`<div class="group">
      ${repeat(
        this._sortedLists(),
        (list) => list.id,
        (list) => html`<div
          class=${classMap({ "list-row": true, "edit-list": true, dragging: this._dragListId === list.id })}
          data-list-id=${list.id}
        >
          <span class="list-icon" style=${styleMap({ background: this._color(list.color) })}>
            <ha-icon .icon=${list.icon}></ha-icon>
          </span>
          <span class="list-name">${list.name}</span>
          <button
            class="info"
            aria-label=${this.t("list.info")}
            @click=${() => (this._listEditor = { id: list.id })}
          >
            ${icon(mdiInformationOutline)}
          </button>
          <span
            class="handle"
            role="button"
            tabindex="0"
            aria-label=${this.t("home.reorder", { name: list.name })}
            @pointerdown=${(e: PointerEvent) => this._listPointerDown(e, list)}
            @keydown=${(e: KeyboardEvent) => this._listKey(e, list)}
          >
            ${icon(mdiDragHorizontalVariant)}
          </span>
        </div>`,
      )}
    </div>`;
  }

  private _toggleEditHome(): void {
    this._editHome = !this._editHome;
  }

  private get _hiddenKey(): string {
    return `ha_reminders:${this.hass?.user?.id ?? "default"}:hidden_smart_lists`;
  }

  private _loadHiddenSmart(): SmartListId[] {
    try {
      const value = JSON.parse(window.localStorage.getItem(this._hiddenKey) ?? "[]");
      return Array.isArray(value) ? value.filter((id): id is SmartListId => SMART_LISTS.includes(id)) : [];
    } catch {
      return [];
    }
  }

  private _toggleSmart(id: SmartListId): void {
    const hidden = this._hiddenSmart.includes(id)
      ? this._hiddenSmart.filter((x) => x !== id)
      : [...this._hiddenSmart, id];
    this._hiddenSmart = hidden;
    try {
      window.localStorage.setItem(this._hiddenKey, JSON.stringify(hidden));
    } catch {
      // Private mode: keep the choice for this session only.
    }
  }

  /** Move a list one step with the arrow keys on its handle. */
  private _listKey(e: KeyboardEvent, list: ReminderList): void {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const lists = this._sortedLists();
    const index = lists.findIndex((l) => l.id === list.id);
    const others = lists.filter((l) => l.id !== list.id);
    const target = Math.max(0, Math.min(others.length, index + (e.key === "ArrowUp" ? -1 : 1)));
    if (target === index) return;
    this._ws("list/move", { list_id: list.id, previous_id: target === 0 ? null : others[target - 1].id });
  }

  private _listPointerDown(e: PointerEvent, list: ReminderList): void {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const rowEl = handle.closest<HTMLElement>(".list-row")!;
    const startY = e.clientY;
    handle.setPointerCapture(e.pointerId);
    this._dragListId = list.id;
    const move = (ev: PointerEvent) => {
      rowEl.style.transform = `translateY(${ev.clientY - startY}px)`;
    };
    const up = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      rowEl.style.transform = "";
      this._dragListId = null;
      if (ev.type !== "pointerup") return;
      const rows = [...this.renderRoot.querySelectorAll<HTMLElement>(".edit-list[data-list-id]")];
      let previousId: string | null = null;
      let currentPrevious: string | null = null;
      let seenSelf = false;
      for (const el of rows) {
        if (el.dataset.listId === list.id) {
          seenSelf = true;
          continue;
        }
        if (!seenSelf) currentPrevious = el.dataset.listId!;
        const rect = el.getBoundingClientRect();
        if (ev.clientY > rect.top + rect.height / 2) previousId = el.dataset.listId!;
      }
      if (previousId !== currentPrevious) this._ws("list/move", { list_id: list.id, previous_id: previousId });
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  private _renderSearch() {
    const sections = search(this._snapshot!, this._query);
    if (sections.length === 0) return html`<div class="empty">${this.t("search.no_results")}</div>`;
    return html`<div class="sections">
      ${sections.map((section) => this._renderSection(section, { color: section.list!.color, showList: true }))}
    </div>`;
  }

  private _renderContent(route: Route) {
    if (this._split && this._query.trim()) {
      return html`<div class="page">
        <header class="page-header"><span></span></header>
        <h1 class="page-title">${this.t("home.search")}</h1>
        ${this._renderSearch()}
      </div>`;
    }
    if (route.kind === "smart") return this._renderSmart(route.id);
    if (route.kind === "filter") {
      const filter = this._filters().find((f) => f.id === route.id);
      if (filter) return this._renderFilter(filter);
    }
    if (route.kind === "list") {
      const list = this._list(route.id);
      if (list) return this._renderList(list);
    }
    return this._split ? this._renderSmart("today") : this._renderHome();
  }

  private _renderPageHeader(menu: unknown) {
    return html`<header class="page-header">
      ${this._split || this.config.hide_lists
        ? html`<span></span>`
        : html`<button class="back" @click=${() => this._navigate({ kind: "home" })}>
            ${icon(mdiChevronLeft)} ${this.t("home.lists")}
          </button>`}
      <div class="menu-anchor">
        <button class="round" aria-label=${this.t("common.more")} @click=${() => (this._menu = !this._menu)}>
          ${icon(mdiDotsHorizontal)}
        </button>
        ${this._menu ? html`<div class="menu" @click=${() => (this._menu = false)}>${menu}</div>` : nothing}
      </div>
    </header>`;
  }

  private _renderSmart(id: SmartListId) {
    const meta = this._smartMeta(id);
    const key = `smart:${id}`;
    const showCompleted = id === "completed" || Boolean(this._showCompleted[key]);
    const view = id === "completed" ? this._snapshot! : this._lingerView();
    let sections = this._real(smartSections(id, view, this._clock, this.t));
    if (showCompleted && id !== "completed") {
      sections = this._withCompleted(id, sections);
    }
    const total = sections.reduce((n, s) => n + s.reminders.length, 0);
    const defaultList = this._sortedLists()[0];
    const menu =
      id === "completed"
        ? html``
        : html`<button @click=${() => this._toggleCompleted(key)}>
            ${this.t(showCompleted ? "list.hide_completed" : "list.show_completed")}
          </button>`;
    return html`<div class="page" style=${styleMap({ "--page-color": meta.color })}>
      ${this._renderPageHeader(id === "completed" ? nothing : menu)}
      <h1 class="page-title">${meta.title}</h1>
      <div class="sections">
        ${sections.map((section) =>
          this._renderSection(section, {
            color: section.list?.color,
            showList: id !== "all",
            sectionTitleColor: id === "all" && section.list ? this._color(section.list.color) : undefined,
            canAdd: id !== "completed" && Boolean(defaultList),
            addDefaults: this._smartAddDefaults(id, section, defaultList),
            hideEmpty: id === "today" || id === "completed" || id === "flagged",
          }),
        )}
      </div>
      ${this._renderTapToAdd(
        id === "completed" || !defaultList
          ? undefined
          : () => {
              const last = [...sections].reverse().find((s) => s.reminders.length > 0) ?? sections[0];
              return last ? this._smartAddDefaults(id, last, defaultList) : undefined;
            },
        total === 0 && id !== "scheduled" && id !== "all" && !this._newRow
          ? id === "today"
            ? this.t("list.all_done")
            : this.t("list.empty")
          : "",
        () => this._openCreate(this._smartCreateDefaults(id)),
      )}
      ${id !== "completed" && defaultList
        ? html`<button class="page-add" @click=${() => this._openCreate(this._smartCreateDefaults(id))}>
            ${icon(mdiPlusCircle)} ${this.t("list.new_reminder")}
          </button>`
        : nothing}
    </div>`;
  }

  private _renderFilter(filter: SavedFilter) {
    const color = this._color(filter.color);
    const sections = this._real(filterSections(filter, this._lingerView(), this._clock));
    const total = sections.reduce((n, s) => n + s.reminders.length, 0);
    const menu = html`
      <button @click=${() => (this._filterEditor = { id: filter.id })}>${this.t("filter.edit")}</button>
      <button class="destructive" @click=${() => this._confirmDeleteFilter(filter)}>${this.t("filter.delete")}</button>
    `;
    return html`<div class="page" style=${styleMap({ "--page-color": color })}>
      ${this._renderPageHeader(menu)}
      <h1 class="page-title">${filter.name}</h1>
      <div class="sections">
        ${sections.map((section) =>
          this._renderSection(section, { color: section.list?.color, showList: false, sectionTitleColor: this._color(section.list!.color) }),
        )}
      </div>
      ${total === 0 ? html`<div class="tap-add disabled"><div class="empty">${this.t("filter.empty")}</div></div>` : nothing}
    </div>`;
  }

  private _confirmDeleteFilter(filter: SavedFilter): void {
    this._menu = false;
    this._confirm = {
      text: this.t("filter.delete_confirm", { name: filter.name }),
      action: async () => {
        this._navigate({ kind: "home" });
        await this._ws("filter/delete", { filter_id: filter.id });
      },
    };
  }

  /**
   * The empty area below the reminders: a tap starts a new reminder at the
   * end, like in Apple's app. A tap while typing only ends the typing.
   */
  private _renderTapToAdd(row: (() => NewRow | undefined) | undefined, emptyText: string, fallback?: () => void) {
    return html`<div
      class=${classMap({ "tap-add": true, disabled: !row })}
      @pointerdown=${() => (this._fillWasEditing = Boolean(this._newRow || this._editingId))}
      @click=${() => {
        if (!row) return;
        if (this._fillWasEditing || this._swiped) {
          this._fillWasEditing = false;
          this._swiped = null;
          return;
        }
        const next = row();
        if (next) this._startNewRow(next);
        else fallback?.();
      }}
    >
      ${emptyText ? html`<div class="empty">${emptyText}</div>` : nothing}
    </div>`;
  }

  private _smartAddDefaults(id: SmartListId, section: Section, defaultList?: ReminderList): NewRow | undefined {
    if (!defaultList) return undefined;
    const today = dayKey(this._now, this._clock.timeZone);
    const base = { listId: section.list?.id ?? defaultList.id, sectionKey: section.key };
    if (id === "today") return { ...base, due: today };
    if (id === "flagged") return { ...base, flagged: true };
    if (id === "scheduled") {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(section.key) ? section.key : today;
      return { ...base, due: day };
    }
    return base;
  }

  private _smartCreateDefaults(id: SmartListId): Partial<Reminder> {
    const today = dayKey(this._now, this._clock.timeZone);
    if (id === "today" || id === "scheduled") return { due: today, all_day: true };
    if (id === "flagged") return { flagged: true };
    return {};
  }

  private _withCompleted(id: SmartListId, sections: Section[]): Section[] {
    // Show completed reminders that would match the smart list if still open.
    const clock = this._clock;
    const shown = new Set(sections.flatMap((s) => s.reminders.map((r) => r.id)));
    const completed = this._snapshot!.reminders.filter((r) => r.completed && !shown.has(r.id));
    const reopened: Snapshot = {
      lists: this._snapshot!.lists,
      reminders: completed.map((r) => ({ ...r, completed: false })),
    };
    const extra = smartSections(id, reopened, clock, this.t);
    const byId = new Map(completed.map((r) => [r.id, r]));
    return sections.map((section) => {
      const more = extra.find((s) => s.key === section.key)?.reminders ?? [];
      return { ...section, reminders: [...section.reminders, ...more.map((r) => byId.get(r.id)!)] };
    });
  }

  /**
   * Snapshot in which just-completed reminders still count as open, so they
   * stay in place for a moment (as in Apple's app) before disappearing.
   */
  private _lingerView(): Snapshot {
    const snapshot = this._snapshot!;
    if (this._lingering.size === 0) return snapshot;
    return {
      lists: snapshot.lists,
      reminders: snapshot.reminders.map((r) =>
        r.completed && this._lingering.has(r.id) ? { ...r, completed: false } : r,
      ),
    };
  }

  /** Map reminders of a linger view back to their real state. */
  private _real(sections: Section[]): Section[] {
    if (this._lingering.size === 0) return sections;
    const byId = new Map(this._snapshot!.reminders.map((r) => [r.id, r]));
    return sections.map((s) => ({ ...s, reminders: s.reminders.map((r) => byId.get(r.id) ?? r) }));
  }

  private _renderList(list: ReminderList) {
    const key = `list:${list.id}`;
    const showCompleted = Boolean(this._showCompleted[key]);
    const snapshot = this._snapshot!;
    const reminders = this._real([
      { key: list.id, title: "", reminders: listReminders(list, this._lingerView(), showCompleted) },
    ])[0].reminders;
    const completedCount = snapshot.reminders.filter((r) => r.list_id === list.id && r.completed).length;
    const sections = listSections(list, reminders);
    const board = this._boards.includes(list.id);
    const menu = html`
      <button @click=${() => (this._listEditor = { id: list.id })}>${this.t("list.info")}</button>
      <button @click=${() => this._toggleBoard(list.id)}>
        ${board ? this.t("list.view_list") : this.t("list.view_board")}
      </button>
      ${board
        ? nothing
        : html`<button @click=${() => this._startNewSection()}>${this.t("list.add_section")}</button>`}
      <button @click=${() => this._toggleCompleted(key)}>
        ${this.t(showCompleted ? "list.hide_completed" : "list.show_completed")}
      </button>
      <button @click=${() => (this._templateSheet = { mode: "save", list })}>${this.t("list.save_template")}</button>
      <button class="destructive" @click=${() => this._confirmDeleteList(list)}>${this.t("list.delete")}</button>
    `;
    return html`<div class="page" style=${styleMap({ "--page-color": this._color(list.color) })}>
      ${this._renderPageHeader(menu)}
      <h1 class="page-title">${list.name}</h1>
      ${completedCount > 0
        ? html`<div class="completed-bar">
            <span>${this.t("list.completed_count", { count: completedCount })}</span>
            <button @click=${() => this._toggleCompleted(key)}>
              ${this.t(showCompleted ? "list.hide_completed" : "list.show_completed")}
            </button>
          </div>`
        : nothing}
      ${board
        ? html`<ha-reminders-board
            .sections=${sections}
            .subtasks=${reminders.filter((r) => r.parent_id !== null)}
            .clock=${this._clock}
            .t=${this.t}
            .color=${this._color(list.color)}
            .dark=${this._dark}
            @board-open=${(e: CustomEvent<{ id: string }>) => (this._detail = { id: e.detail.id })}
            @board-toggle=${(e: CustomEvent<{ id: string }>) => this._boardToggle(e.detail.id)}
            @board-add=${(e: CustomEvent<{ sectionId: string | null; title: string }>) =>
              this._ws("reminder/create", {
                list_id: list.id,
                title: e.detail.title,
                ...(e.detail.sectionId ? { section_id: e.detail.sectionId } : {}),
              })}
            @board-move=${(e: CustomEvent<{ id: string; sectionId?: string | null; previousId: string | null }>) =>
              this._ws("reminder/move", {
                reminder_id: e.detail.id,
                previous_id: e.detail.previousId,
                ...(e.detail.sectionId !== undefined ? { section_id: e.detail.sectionId } : {}),
              })}
            @board-add-section=${(e: CustomEvent<{ name: string }>) => this._createSection(list, e.detail.name)}
            @board-rename-section=${(e: CustomEvent<{ sectionId: string; name: string; current: string }>) =>
              this._renameSectionTo(list, e.detail.sectionId, e.detail.current, e.detail.name)}
          ></ha-reminders-board>`
        : nothing}
      <div class="sections" ?hidden=${board}>
        ${sections.map((section) =>
          this._renderSection(section, {
            color: list.color,
            canAdd: true,
            addDefaults: { listId: list.id, sectionKey: section.key, sectionId: section.sectionId ?? null },
            draggable: true,
            editableTitle: true,
          }),
        )}
        ${this._newSection
          ? html`<section class="section titled">
              <input
                class="section-title section-input new-section"
                placeholder=${this.t("list.new_section")}
                @keydown=${(e: KeyboardEvent) => {
                  if (e.key === "Enter" && !e.isComposing) (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") this._newSection = false;
                }}
                @blur=${(e: Event) => this._createSection(list, (e.target as HTMLInputElement).value)}
              />
            </section>`
          : nothing}
      </div>
      ${board
        ? nothing
        : html`${this._renderTapToAdd(
        () => {
          const last = sections.at(-1);
          return {
            listId: list.id,
            sectionKey: last?.key ?? list.id,
            sectionId: last?.sectionId ?? null,
          };
        },
        reminders.length === 0 && list.sections.length === 0 && !this._newRow ? this.t("list.empty") : "",
      )}
      <button
        class="page-add"
        @click=${() => this._startNewRow({ listId: list.id, sectionKey: list.id })}
      >
        ${icon(mdiPlusCircle)} ${this.t("list.new_reminder")}
      </button>`}
    </div>`;
  }

  private _renderSection(
    section: Section,
    opts: {
      color?: string;
      showList?: boolean;
      sectionTitleColor?: string;
      canAdd?: boolean;
      addDefaults?: NewRow;
      draggable?: boolean;
      hideEmpty?: boolean;
      editableTitle?: boolean;
    },
  ) {
    const newRowHere = this._newRow && this._newRow.sectionKey === section.key;
    if (opts.hideEmpty && section.reminders.length === 0 && !newRowHere) return nothing;
    const rows = section.reminders;
    const sectionId = section.sectionId;
    return html`<section
      class=${classMap({ section: true, titled: Boolean(section.title) })}
      data-section=${sectionId ?? ""}
    >
      ${opts.editableTitle && sectionId && section.list
        ? html`<div class="section-head">
            <input
              class="section-title section-input"
              .value=${section.title}
              aria-label=${this.t("detail.section")}
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === "Enter" && !e.isComposing) (e.target as HTMLInputElement).blur();
              }}
              @blur=${(e: Event) =>
                this._renameSection(section.list!, sectionId, section.title, (e.target as HTMLInputElement))}
            />
            <button
              class="section-add"
              aria-label=${this.t("list.new_reminder")}
              @click=${() => opts.addDefaults && this._startNewRow(opts.addDefaults)}
            >
              ${icon(mdiPlus)}
            </button>
          </div>`
        : section.title
        ? html`<h3
            class="section-title"
            style=${styleMap(opts.sectionTitleColor ? { color: opts.sectionTitleColor } : {})}
            @click=${() => opts.canAdd && opts.addDefaults && this._startNewRow(opts.addDefaults)}
          >
            ${section.title}
          </h3>`
        : nothing}
      <div class="rows" @touchmove=${this._preventScrollWhileDragging}>
        ${repeat(
          rows,
          (r) => r.id,
          (r) => this._renderRow(r, { ...opts, list: this._list(r.list_id) }),
        )}
        ${newRowHere ? this._renderNewRow(this._newRow!) : nothing}
      </div>
    </section>`;
  }

  private _renderRow(
    r: Reminder,
    opts: { list?: ReminderList; showList?: boolean; draggable?: boolean },
  ) {
    const clock = this._clock;
    const color = this._color(opts.list?.color ?? "#8E8E93");
    const overdue = isOverdue(r, clock);
    const priority = { none: "", low: "!", medium: "!!", high: "!!!" }[r.priority];
    const done = r.completed;
    const editing = this._editingId === r.id;
    const subtaskCount = this._snapshot!.reminders.filter((s) => s.parent_id === r.id).length;
    const meta = [
      r.due
        ? html`<span class=${classMap({ due: true, overdue })}>${formatDue(r, clock, this.t)}</span>`
        : nothing,
      r.recurrence ? html`<span class="meta-icon">${icon(mdiRepeat)}</span>` : nothing,
      r.location_trigger ? html`<span class="meta-icon">${icon(mdiMapMarker)}</span>` : nothing,
      r.snoozed_until && !done
        ? html`<span class="snoozed">${this.t("detail.snoozed", { time: formatTime(r.snoozed_until, clock) })}</span>`
        : nothing,
      opts.showList && opts.list ? html`<span class="row-list">${opts.list.name}</span>` : nothing,
      subtaskCount > 0 && !r.parent_id && opts.showList ? html`<span class="row-list">${subtaskCount} ${this.t("detail.subtasks").toLocaleLowerCase()}</span>` : nothing,
    ].filter((m) => m !== nothing);
    return html`<div
      class=${classMap({
        "row-wrap": true,
        subtask: r.parent_id !== null,
        swiped: this._swiped === r.id,
        dragging: this._dragId === r.id,
      })}
      data-id=${r.id}
      data-parent=${r.parent_id ?? ""}
      data-list=${r.list_id}
    >
      <div class="row-actions">
        <button class="action flag" @click=${() => this._flag(r)}>
          ${icon(mdiFlag)}<span>${this.t(r.flagged ? "row.unflag" : "row.flag")}</span>
        </button>
        <button class="action delete" @click=${() => this._delete(r)}>
          ${icon(mdiDelete)}<span>${this.t("row.delete")}</span>
        </button>
      </div>
      <div
        class="row"
        style=${styleMap({ "--ring": color })}
        @pointerdown=${(e: PointerEvent) => this._pointerDown(e, r, Boolean(opts.draggable))}
      >
        <button
          class=${classMap({ check: true, done })}
          aria-label=${r.title}
          @click=${(e: Event) => {
            e.stopPropagation();
            this._toggle(r);
          }}
        >
          <span></span>
        </button>
        <div
          class="row-body"
          @click=${() => this._startEditing(r)}
          @focusout=${editing ? (e: FocusEvent) => this._editFocusOut(e, r) : undefined}
        >
          <div class="row-title">
            ${priority ? html`<span class="priority" style=${styleMap({ color })}>${priority}</span>` : nothing}
            ${editing
              ? html`<input
                  class="inline-input"
                  .value=${r.title}
                  enterkeyhint="next"
                  @keydown=${(e: KeyboardEvent) => this._editKey(e, r)}
                />`
              : html`<span class=${classMap({ "title-text": true, done })}>${r.title}</span>`}
          </div>
          ${editing
            ? this._renderNotesInput(r.notes, (e) => this._editKey(e, r))
            : r.notes
              ? html`<div class="row-notes">${r.notes}</div>`
              : nothing}
          ${r.url ? html`<a class="row-url" href=${r.url} target="_blank" rel="noreferrer" @click=${(e: Event) => e.stopPropagation()}>${r.url}</a>` : nothing}
          ${meta.length ? html`<div class="row-meta">${meta}</div>` : nothing}
          ${r.tags.length ? html`<div class="row-tags">${r.tags.map((tag) => html`<span>#${tag}</span>`)}</div>` : nothing}
        </div>
        ${r.flagged ? html`<span class="row-flag">${icon(mdiFlag)}</span>` : nothing}
        <button
          class="info"
          aria-label=${this.t("row.details")}
          @click=${(e: Event) => {
            e.stopPropagation();
            this._detail = { id: r.id };
          }}
        >
          ${icon(mdiInformationOutline)}
        </button>
      </div>
    </div>`;
  }

  private _renderNewRow(row: NewRow) {
    const list = this._list(row.listId);
    return html`<div class=${classMap({ "row-wrap": true, subtask: Boolean(row.parentId) })}>
      <div class="row" style=${styleMap({ "--ring": this._color(list?.color ?? "#8E8E93") })}>
        <span class="check"><span></span></span>
        <div class="row-body" @focusout=${(e: FocusEvent) => this._newRowFocusOut(e, row)}>
          <input
            class="inline-input new"
            autofocus
            enterkeyhint="next"
            aria-label=${this.t("list.new_reminder")}
            @keydown=${(e: KeyboardEvent) => this._newRowKey(e, row)}
          />
          ${this._renderNotesInput("", (e) => this._newRowKey(e, row))}
        </div>
      </div>
    </div>`;
  }

  /** The grey "Add Note" line under a title that is being typed. */
  private _renderNotesInput(value: string, keydown: (e: KeyboardEvent) => void) {
    return html`<textarea
      class="inline-notes"
      rows=${Math.min(6, value.split("\n").length)}
      .value=${value}
      placeholder=${this.t("row.add_note")}
      aria-label=${this.t("row.add_note")}
      @keydown=${keydown}
      @input=${(e: Event) => this._autosize(e.target as HTMLTextAreaElement)}
    ></textarea>`;
  }

  private _autosize(area: HTMLTextAreaElement): void {
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }

  /** Title and notes typed in a row (new or edited). */
  private _rowValues(body: Element): { title: string; notes: string } {
    const title = body.querySelector<HTMLInputElement>("input.inline-input")?.value ?? "";
    const notes = body.querySelector<HTMLTextAreaElement>("textarea.inline-notes")?.value ?? "";
    return { title: title.trim(), notes: notes.trim() };
  }

  private _clearRow(body: Element): void {
    body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((el) => {
      el.value = "";
      el.style.height = "";
    });
  }

  private _renderOverlays() {
    return html`
      ${this._detail
        ? html`<ha-reminders-detail
            .hass=${this.hass}
            .snapshot=${this._snapshot}
            .reminderId=${this._detail.id}
            .defaults=${this._detail.defaults}
            .t=${this.t}
            .clock=${this._clock}
            .dark=${this._dark}
            @detail-close=${this._detailClosed}
            @subtask-action=${this._subtaskAction}
          ></ha-reminders-detail>`
        : nothing}
      ${this._listEditor
        ? html`<ha-reminders-list-editor
            .list=${this._listEditor.id ? this._list(this._listEditor.id) : undefined}
            .t=${this.t}
            .dark=${this._dark}
            @editor-close=${this._listEditorClosed}
          ></ha-reminders-list-editor>`
        : nothing}
      ${this._filterEditor
        ? html`<ha-reminders-filter-editor
            .filter=${this._filterEditor.id ? this._filters().find((f) => f.id === this._filterEditor!.id) : undefined}
            .snapshot=${this._snapshot}
            .t=${this.t}
            .dark=${this._dark}
            @editor-close=${this._filterEditorClosed}
          ></ha-reminders-filter-editor>`
        : nothing}
      ${this._templateSheet
        ? html`<ha-reminders-template-sheet
            .mode=${this._templateSheet.mode}
            .templates=${this._snapshot?.templates ?? []}
            .suggestion=${this._templateSheet.list?.name ?? ""}
            .t=${this.t}
            .dark=${this._dark}
            @sheet-close=${this._templateSheetClosed}
          ></ha-reminders-template-sheet>`
        : nothing}
      ${this._confirm
        ? html`<div class="backdrop" @click=${() => (this._confirm = null)}>
            <div class="alert" @click=${(e: Event) => e.stopPropagation()}>
              <p>${this._confirm.text}</p>
              <div class="alert-buttons">
                <button @click=${() => (this._confirm = null)}>${this.t("detail.cancel")}</button>
                <button
                  class="destructive"
                  @click=${() => {
                    const action = this._confirm!.action;
                    this._confirm = null;
                    action();
                  }}
                >
                  ${this.t("row.delete")}
                </button>
              </div>
            </div>
          </div>`
        : nothing}
    `;
  }

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------

  private _toggleCompleted(key: string): void {
    this._showCompleted = { ...this._showCompleted, [key]: !this._showCompleted[key] };
  }

  private async _toggle(r: Reminder): Promise<void> {
    if (!r.completed) {
      this._lingering = new Set([...this._lingering, r.id]);
      window.setTimeout(() => {
        const next = new Set(this._lingering);
        next.delete(r.id);
        this._lingering = next;
      }, LINGER_MS);
    }
    await this._ws("reminder/complete", { reminder_id: r.id, completed: !r.completed });
  }

  private async _flag(r: Reminder): Promise<void> {
    this._swiped = null;
    await this._ws("reminder/update", { reminder_id: r.id, flagged: !r.flagged });
  }

  /** Hide a reminder (and its subtasks) now; delete it unless undone. */
  private _delete(r: Reminder): void {
    this._swiped = null;
    this._flushDelete();
    const timer = window.setTimeout(() => this._flushDelete(), UNDO_MS);
    this._pendingDelete = { ids: [r.id], title: r.title, timer };
    this._applyHidden();
  }

  private _undoDelete(): void {
    if (!this._pendingDelete) return;
    window.clearTimeout(this._pendingDelete.timer);
    this._pendingDelete = null;
    this._applyHidden();
  }

  private _flushDelete(): void {
    const pending = this._pendingDelete;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    this._pendingDelete = null;
    for (const id of pending.ids) {
      // Subtasks are deleted with their parent by the backend.
      this._ws("reminder/delete", { reminder_id: id }).finally(() => this._applyHidden());
    }
  }

  /** Rebuild the shown snapshot from the server's, hiding pending deletes. */
  private _applyHidden(): void {
    const raw = this._raw;
    if (!raw) return;
    const hidden = new Set(this._pendingDelete?.ids ?? []);
    if (!hidden.size) {
      this._snapshot = raw;
      return;
    }
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of raw.reminders) {
        if (r.parent_id && hidden.has(r.parent_id) && !hidden.has(r.id)) {
          hidden.add(r.id);
          grew = true;
        }
      }
    }
    this._snapshot = { ...raw, reminders: raw.reminders.filter((r) => !hidden.has(r.id)) };
  }

  private _renderUndo() {
    const pending = this._pendingDelete;
    if (!pending) return nothing;
    return html`<div class="toast" role="status">
      <span class="toast-text">${this.t("undo.deleted", { title: pending.title || this.t("undo.untitled") })}</span>
      <button class="toast-action" @click=${() => this._undoDelete()}>${this.t("undo.undo")}</button>
    </div>`;
  }

  private _confirmDeleteList(list: ReminderList): void {
    this._confirm = {
      text: this.t("list.delete_confirm", { name: list.name }),
      action: async () => {
        await this._ws("list/delete", { list_id: list.id });
        this._navigate({ kind: "home" });
      },
    };
  }

  private _openCreate(defaults: Partial<Reminder> = {}): void {
    const route = this._contentRoute;
    const listId =
      defaults.list_id ?? (route.kind === "list" ? route.id : this._sortedLists()[0]?.id);
    if (!listId) {
      this._listEditor = {};
      return;
    }
    this._detail = { defaults: { ...defaults, list_id: listId } };
  }

  private _startNewRow(row: NewRow): void {
    this._editingId = null;
    this._newRow = row;
    this._focusNewRow();
  }

  private async _focusNewRow(): Promise<void> {
    await this.updateComplete;
    const input = this.renderRoot.querySelector<HTMLInputElement>("input.inline-input.new");
    input?.focus();
    input?.scrollIntoView({ block: "nearest" });
  }

  private async _createFromRow(row: NewRow, title: string, notes = ""): Promise<Reminder | undefined> {
    const data: Record<string, unknown> = { list_id: row.listId, title };
    if (notes) data.notes = notes;
    if (row.previousId !== undefined) data.previous_id = row.previousId;
    if (row.parentId) data.parent_id = row.parentId;
    if (row.due) data.due = row.due;
    if (row.flagged) data.flagged = true;
    if (row.sectionId && !row.parentId) data.section_id = row.sectionId;
    return this._ws<Reminder>("reminder/create", data);
  }

  private async _newRowKey(e: KeyboardEvent, row: NewRow): Promise<void> {
    const field = e.target as HTMLInputElement | HTMLTextAreaElement;
    const body = field.closest(".row-body")!;
    if (e.key === "Escape") {
      this._clearRow(body);
      this._newRow = null;
      return;
    }
    // Shift+Enter makes a new line in the note.
    if (e.key !== "Enter" || e.isComposing || (e.shiftKey && field.tagName === "TEXTAREA")) return;
    e.preventDefault();
    const { title, notes } = this._rowValues(body);
    if (!title) {
      // Enter in an empty note goes back to the title; an empty title ends.
      if (field.tagName === "TEXTAREA") {
        body.querySelector<HTMLInputElement>("input.inline-input")?.focus();
        return;
      }
      this._newRow = null;
      return;
    }
    this._clearRow(body);
    const created = await this._createFromRow(row, title, notes);
    if (created) {
      // Like Apple: Enter opens the next new row right below.
      this._newRow = { ...row, previousId: row.previousId === undefined ? undefined : created.id };
      this._focusNewRow();
    }
  }

  /** Leaving the row (not just moving between title and note) saves it. */
  private async _newRowFocusOut(e: FocusEvent, row: NewRow): Promise<void> {
    const body = e.currentTarget as HTMLElement;
    if (e.relatedTarget instanceof Node && body.contains(e.relatedTarget)) return;
    const { title, notes } = this._rowValues(body);
    this._clearRow(body);
    if (this._newRow === row) this._newRow = null;
    if (title) await this._createFromRow(row, title, notes);
  }

  private async _startEditing(r: Reminder): Promise<void> {
    if (this._swiped) {
      this._swiped = null;
      return;
    }
    if (r.completed || this._editingId === r.id) return;
    this._newRow = null;
    this._editingId = r.id;
    await this.updateComplete;
    const input = this.renderRoot.querySelector<HTMLInputElement>(`[data-id="${r.id}"] input.inline-input`);
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }

  private async _editFocusOut(e: FocusEvent, r: Reminder): Promise<void> {
    const body = e.currentTarget as HTMLElement;
    if (e.relatedTarget instanceof Node && body.contains(e.relatedTarget)) return;
    const { title, notes } = this._rowValues(body);
    if (this._editingId === r.id) this._editingId = null;
    const changes: Record<string, unknown> = {};
    if (title && title !== r.title) changes.title = title;
    if (notes !== r.notes.trim()) changes.notes = notes;
    if (Object.keys(changes).length) await this._ws("reminder/update", { reminder_id: r.id, ...changes });
  }

  private _editKey(e: KeyboardEvent, r: Reminder): void {
    const field = e.target as HTMLInputElement | HTMLTextAreaElement;
    const body = field.closest(".row-body")!;
    if (e.key === "Escape") {
      const title = body.querySelector<HTMLInputElement>("input.inline-input");
      const notes = body.querySelector<HTMLTextAreaElement>("textarea.inline-notes");
      if (title) title.value = r.title;
      if (notes) notes.value = r.notes;
      field.blur();
    } else if (e.key === "Enter" && !e.isComposing && !(e.shiftKey && field.tagName === "TEXTAREA")) {
      e.preventDefault();
      field.blur();
      // Enter on an existing reminder starts a new one below it.
      this._startNewRow({
        listId: r.list_id,
        parentId: r.parent_id,
        previousId: r.id,
        sectionId: r.section_id,
        sectionKey: this._sectionKeyOf(r),
      });
    }
  }

  private _sectionKeyOf(r: Reminder): string {
    const route = this._contentRoute;
    if (route.kind === "list") {
      const list = this._list(route.id);
      if (!list) return route.id;
      return (
        listSections(list, listReminders(list, this._snapshot!, true)).find((s) =>
          s.reminders.some((x) => x.id === r.id),
        )?.key ?? route.id
      );
    }
    const sections = smartSections(route.kind === "smart" ? route.id : "all", this._snapshot!, this._clock, this.t);
    return sections.find((s) => s.reminders.some((x) => x.id === r.id))?.key ?? "";
  }

  private async _detailClosed(e: CustomEvent<DetailResult | null>): Promise<void> {
    const result = e.detail;
    const detail = this._detail;
    this._detail = null;
    if (!result) return;
    if (result.delete && detail?.id) {
      const reminder = this._snapshot?.reminders.find((r) => r.id === detail.id);
      if (reminder) this._delete(reminder);
      return;
    }
    if (!detail?.id) {
      const created = await this._ws<Reminder>("reminder/create", {
        list_id: result.listId,
        ...result.changes,
      });
      if (created && result.subtasks?.length) {
        for (const title of result.subtasks) {
          await this._ws("reminder/create", { list_id: created.list_id, title, parent_id: created.id });
        }
      }
      return;
    }
    if (Object.keys(result.changes).length) {
      await this._ws("reminder/update", { reminder_id: detail.id, ...result.changes });
    }
    const current = this._snapshot?.reminders.find((r) => r.id === detail.id);
    if (current && result.listId !== current.list_id) {
      const move: Record<string, unknown> = { reminder_id: detail.id, list_id: result.listId };
      if (result.sectionId) move.section_id = result.sectionId;
      await this._ws("reminder/move", move);
    }
  }

  private async _subtaskAction(e: CustomEvent<{ type: string; data: Record<string, unknown> }>): Promise<void> {
    await this._ws(e.detail.type, e.detail.data);
  }

  private async _filterEditorClosed(e: CustomEvent<FilterEditorResult | null>): Promise<void> {
    const result = e.detail;
    const editing = this._filterEditor;
    this._filterEditor = null;
    if (!result) return;
    if (editing?.id) {
      await this._ws("filter/update", { filter_id: editing.id, ...result });
    } else {
      const created = await this._ws<SavedFilter>("filter/create", { ...result });
      if (created) this._navigate({ kind: "filter", id: created.id });
    }
  }

  private async _templateSheetClosed(e: CustomEvent<TemplateSheetResult | null>): Promise<void> {
    const result = e.detail;
    const sheet = this._templateSheet;
    this._templateSheet = null;
    if (!result) return;
    if (result.action === "save" && sheet?.list) {
      await this._ws("template/create", { list_id: sheet.list.id, name: result.name });
      this._toast(this.t("template.saved", { name: result.name }));
    } else if (result.action === "apply") {
      const created = await this._ws<ReminderList>("template/apply", {
        template_id: result.templateId,
        name: result.name,
      });
      if (created) this._navigate({ kind: "list", id: created.id });
    } else if (result.action === "delete") {
      const template = this._snapshot?.templates?.find((x) => x.id === result.templateId);
      this._confirm = {
        text: this.t("template.delete_confirm", { name: template?.name ?? "" }),
        action: async () => {
          await this._ws("template/delete", { template_id: result.templateId });
          this._templateSheet = { mode: "apply" };
        },
      };
    }
  }

  private _toast(message: string): void {
    this.dispatchEvent(new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }));
  }

  private async _listEditorClosed(e: CustomEvent<ListEditorResult | null>): Promise<void> {
    const result = e.detail;
    const editing = this._listEditor;
    this._listEditor = null;
    if (!result) return;
    if (editing?.id) {
      await this._ws("list/update", { list_id: editing.id, ...result });
    } else {
      const created = await this._ws<ReminderList>("list/create", { ...result });
      if (created) this._navigate({ kind: "list", id: created.id });
    }
  }

  // ------------------------------------------------------------------
  // Swipe and drag
  // ------------------------------------------------------------------

  private _preventScrollWhileDragging = (e: TouchEvent): void => {
    if (this._dragId) e.preventDefault();
  };

  private _pointerDown(e: PointerEvent, r: Reminder, draggable: boolean): void {
    if (e.button !== 0) return;
    // A swipe may start on the (i) button: on a phone it sits where the thumb
    // starts a left swipe. A plain tap on it still opens the details.
    const control = (e.target as HTMLElement).closest("input, textarea, button, a");
    if (control && !control.classList.contains("info")) return;
    const rowEl = e.currentTarget as HTMLElement;
    const wrap = rowEl.parentElement as HTMLElement;
    const startX = e.clientX;
    const startY = e.clientY;
    const base = this._swiped === r.id ? SWIPE_OPEN : 0;
    let mode: "pending" | "swipe" | "drag" | "scroll" = "pending";
    let dx = 0;
    let longPress: number | undefined;

    if (draggable && !r.completed && !this._editingId && !this._newRow) {
      longPress = window.setTimeout(() => {
        if (mode !== "pending") return;
        mode = "drag";
        this._swiped = null;
        this._dragId = r.id;
        rowEl.setPointerCapture(e.pointerId);
        navigator.vibrate?.(10);
      }, LONG_PRESS_MS);
    }

    const move = (ev: PointerEvent) => {
      const mx = ev.clientX - startX;
      const my = ev.clientY - startY;
      if (mode === "pending" && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
        window.clearTimeout(longPress);
        mode = Math.abs(mx) > Math.abs(my) ? "swipe" : "scroll";
        if (mode === "swipe") rowEl.setPointerCapture(ev.pointerId);
      }
      if (mode === "swipe") {
        dx = Math.max(SWIPE_OPEN - 40, Math.min(0, base + mx));
        rowEl.style.transition = "none";
        rowEl.style.transform = `translateX(${dx}px)`;
      } else if (mode === "drag") {
        wrap.style.transform = `translateY(${my}px)`;
      }
    };

    const up = (ev: PointerEvent) => {
      window.clearTimeout(longPress);
      rowEl.removeEventListener("pointermove", move);
      rowEl.removeEventListener("pointerup", up);
      rowEl.removeEventListener("pointercancel", up);
      rowEl.removeEventListener("lostpointercapture", up);
      if (mode === "swipe") {
        rowEl.style.transition = "";
        rowEl.style.transform = "";
        this._swiped = dx < SWIPE_OPEN / 2 ? r.id : null;
        // Swallow the click that follows a swipe.
        rowEl.addEventListener("click", (c) => c.stopPropagation(), { capture: true, once: true });
      } else if (mode === "drag") {
        wrap.style.transform = "";
        this._dragId = null;
        rowEl.addEventListener("click", (c) => c.stopPropagation(), { capture: true, once: true });
        if (ev.type === "pointerup") this._drop(r, ev.clientY);
      }
    };

    rowEl.addEventListener("pointermove", move);
    rowEl.addEventListener("pointerup", up);
    rowEl.addEventListener("pointercancel", up);
    // If the capture is lost (row re-rendered or moved), never stay stuck in
    // drag mode: that blocks scrolling and looks like a freeze.
    rowEl.addEventListener("lostpointercapture", up);
  }

  private async _drop(r: Reminder, y: number): Promise<void> {
    // Top-level reminders can move between sections; subtasks stay put.
    let sectionEl: HTMLElement | undefined;
    if (r.parent_id === null) {
      const sectionEls = [...this.renderRoot.querySelectorAll<HTMLElement>("section[data-section]")];
      sectionEl = sectionEls.find((el) => y < el.getBoundingClientRect().bottom) ?? sectionEls.at(-1);
    }
    const scope: ParentNode = sectionEl ?? this.renderRoot;
    // Siblings: same list and parent, in their current visual order.
    const siblings = [...scope.querySelectorAll<HTMLElement>(".row-wrap[data-id]")].filter(
      (el) => el.dataset.list === r.list_id && el.dataset.parent === (r.parent_id ?? ""),
    );
    let previousId: string | null = null;
    let currentPrevious: string | null = null;
    let seenSelf = false;
    for (const el of siblings) {
      if (el.dataset.id === r.id) {
        seenSelf = true;
        continue;
      }
      if (!seenSelf) currentPrevious = el.dataset.id!;
      const rect = el.getBoundingClientRect();
      if (y > rect.top + rect.height / 2) previousId = el.dataset.id!;
    }
    const sectionId = sectionEl ? sectionEl.dataset.section || null : undefined;
    const sectionChanged = sectionId !== undefined && sectionId !== (r.section_id ?? null);
    if (!sectionChanged && seenSelf && previousId === currentPrevious) return;
    const data: Record<string, unknown> = { reminder_id: r.id, previous_id: previousId };
    if (sectionChanged) data.section_id = sectionId;
    await this._ws("reminder/move", data);
  }

  // ------------------------------------------------------------------
  // Sections
  // ------------------------------------------------------------------

  private async _startNewSection(): Promise<void> {
    this._newSection = true;
    await this.updateComplete;
    const input = this.renderRoot.querySelector<HTMLInputElement>("input.new-section");
    input?.focus();
    input?.scrollIntoView({ block: "nearest" });
  }

  private async _createSection(list: ReminderList, value: string): Promise<void> {
    this._newSection = false;
    const name = value.trim();
    if (name) await this._ws("section/create", { list_id: list.id, name });
  }

  private async _boardToggle(id: string): Promise<void> {
    const r = this._snapshot?.reminders.find((x) => x.id === id);
    if (r) await this._toggle(r);
  }

  private get _boardsKey(): string {
    return `ha_reminders:${this.hass?.user?.id ?? "default"}:board_lists`;
  }

  private _loadBoards(): string[] {
    try {
      const value = JSON.parse(window.localStorage.getItem(this._boardsKey) ?? "[]");
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  }

  private _toggleBoard(listId: string): void {
    this._menu = false;
    this._boards = this._boards.includes(listId) ? this._boards.filter((id) => id !== listId) : [...this._boards, listId];
    try {
      window.localStorage.setItem(this._boardsKey, JSON.stringify(this._boards));
    } catch {
      // Private mode: keep the choice for this session only.
    }
  }

  /** Rename from the board; an empty name offers to delete the section. */
  private async _renameSectionTo(list: ReminderList, sectionId: string, current: string, name: string): Promise<void> {
    if (!name) {
      this._confirm = {
        text: this.t("list.delete_section_confirm", { name: current }),
        action: () => this._ws("section/delete", { list_id: list.id, section_id: sectionId }),
      };
      return;
    }
    await this._ws("section/update", { list_id: list.id, section_id: sectionId, name });
  }

  private async _renameSection(
    list: ReminderList,
    sectionId: string,
    current: string,
    input: HTMLInputElement,
  ): Promise<void> {
    const name = input.value.trim();
    if (name === current) return;
    if (!name) {
      // Clearing the name offers to delete the section, as in Apple's app.
      input.value = current;
      this._confirm = {
        text: this.t("list.delete_section_confirm", { name: current }),
        action: () => this._ws("section/delete", { list_id: list.id, section_id: sectionId }),
      };
      return;
    }
    await this._ws("section/update", { list_id: list.id, section_id: sectionId, name });
  }

  static styles = [tokens, motion, appStyles];
}

declare global {
  interface HTMLElementTagNameMap {
    "ha-reminders-app": ReminderApp;
  }
}
