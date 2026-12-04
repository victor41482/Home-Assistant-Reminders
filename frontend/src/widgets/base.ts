/**
 * Shared base for the small dashboard cards (widgets): subscribes to the
 * reminders, resolves the configured list and offers translation, clock and
 * WebSocket helpers. The full app (``ha-reminders-card``) has its own.
 */
import { LitElement, type PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";

import { displayColor } from "../data/colors";
import type { Clock } from "../data/dates";
import type { ReminderList, Snapshot } from "../data/model";
import { SMART_LISTS, type SmartListId } from "../data/smart";
import { type Translate, translator, uiLanguage } from "../localize";
import type { HomeAssistant } from "../types";

/** Path of the sidebar panel, opened when a widget's header is tapped. */
export const PANEL_PATH = "/ha-reminders";

export interface WidgetConfig {
  type: string;
  /** A ``todo`` entity of HA Reminders (one per list). */
  entity?: string;
  /** A smart list (today, scheduled, all, flagged) or a list name or id. */
  list?: string;
  title?: string;
  /** Where tapping the header goes; defaults to the sidebar panel. */
  open_path?: string;
  [key: string]: unknown;
}

export type Target = { kind: "list"; list: ReminderList } | { kind: "smart"; id: SmartListId };

export class WidgetBase<C extends WidgetConfig> extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @state() protected _config?: C;

  @state() protected _snapshot?: Snapshot;

  @state() protected _status: "connecting" | "ready" | "not_set_up" = "connecting";

  private _unsubscribe?: Promise<() => Promise<void>>;

  private _tick?: number;

  protected _now = new Date();

  public setConfig(config: C): void {
    if (!config) throw new Error("Invalid configuration");
    this._config = config;
  }

  public connectedCallback(): void {
    super.connectedCallback();
    this._subscribe();
    this._tick = window.setInterval(() => {
      this._now = new Date();
      this.requestUpdate();
    }, 60_000);
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._tick);
    const unsub = this._unsubscribe;
    this._unsubscribe = undefined;
    unsub?.then((fn) => fn()).catch(() => undefined);
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && !this._unsubscribe) this._subscribe();
  }

  private _subscribe(): void {
    if (!this.hass || this._unsubscribe || !this.isConnected) return;
    this._unsubscribe = this.hass.connection.subscribeMessage<Snapshot>(
      (snapshot) => {
        this._snapshot = snapshot;
        this._status = "ready";
      },
      { type: "ha_reminders/subscribe" },
    );
    this._unsubscribe.catch(() => {
      this._status = "not_set_up";
      this._unsubscribe = undefined;
    });
  }

  protected get t(): Translate {
    return translator(this.hass?.locale?.language ?? this.hass?.language);
  }

  protected get _dark(): boolean {
    return Boolean(this.hass?.themes?.darkMode);
  }

  protected get _clock(): Clock {
    return {
      now: this._now,
      timeZone: this.hass?.config.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      language: uiLanguage(this.hass?.locale?.language ?? this.hass?.language),
    };
  }

  protected _color(hex: string): string {
    return displayColor(hex, this._dark);
  }

  protected get _sortedLists(): ReminderList[] {
    return [...(this._snapshot?.lists ?? [])].sort((a, b) => a.order - b.order);
  }

  /** The configured list or smart list; the first list when none is set. */
  protected get _target(): Target | undefined {
    const config = this._config;
    const lists = this._sortedLists;
    let wanted = config?.list;
    if (config?.entity) {
      // A renamed or deleted list entity must not silently pick another list.
      const fromEntity = this.hass?.states[config.entity]?.attributes.list_id as string | undefined;
      if (!fromEntity) return undefined;
      wanted = fromEntity;
    }
    if (wanted && (SMART_LISTS as string[]).includes(wanted)) return { kind: "smart", id: wanted as SmartListId };
    const name = wanted?.toLocaleLowerCase();
    const list = wanted ? lists.find((l) => l.id === wanted || l.name.toLocaleLowerCase() === name) : lists[0];
    return list ? { kind: "list", list } : undefined;
  }

  protected async _ws<T = unknown>(type: string, data: Record<string, unknown> = {}): Promise<T | undefined> {
    try {
      return await this.hass!.callWS<T>({ type: `ha_reminders/${type}`, ...data });
    } catch (err: any) {
      const key = err?.translation_key ?? err?.code;
      const translated = key ? this.t(`error.${key}`) : "";
      const message =
        translated && translated !== `error.${key}`
          ? translated
          : this.t("error.generic", { message: err?.message ?? String(err) });
      this.dispatchEvent(new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }));
      return undefined;
    }
  }

  /** Open the full app at the target list (sidebar panel by default). */
  protected _open(): void {
    const target = this._target;
    const start = target?.kind === "smart" ? target.id : target?.list.id;
    const base = this._config?.open_path ?? PANEL_PATH;
    const path = start && !this._config?.open_path ? `${base}?start=${encodeURIComponent(start)}` : base;
    window.history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
}
