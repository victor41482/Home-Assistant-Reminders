/**
 * Dev harness: renders the card with an in-memory mock of the ha_reminders
 * WebSocket API. Build with `npm run harness`, open dev/index.html.
 * Query parameters: ?dark=1&lang=en&start=today&width=390
 */
import * as mdi from "@mdi/js";

import type { Reminder, ReminderList, Snapshot } from "../src/data/model";
import "../src/ha-reminders-card";

const params = new URLSearchParams(location.search);
const TZ = "Europe/Copenhagen";

// Minimal stand-ins for Home Assistant's own elements.
customElements.define(
  "ha-card",
  class extends HTMLElement {
    connectedCallback() {
      this.style.display = "block";
      this.style.background = "var(--ha-card-background, var(--card-background-color, #fff))";
      this.style.borderRadius = "var(--ha-card-border-radius, 12px)";
      this.style.border = "1px solid var(--divider-color, #e0e0e0)";
    }
  },
);
customElements.define(
  "ha-icon",
  class extends HTMLElement {
    set icon(name: string) {
      const key = "mdi" + name.replace("mdi:", "").replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());
      const path = (mdi as Record<string, string>)[key] ?? mdi.mdiHelp;
      const size = "var(--mdc-icon-size, 24px)";
      this.innerHTML = `<svg viewBox="0 0 24 24" style="width:${size};height:${size};fill:currentColor;display:block"><path d="${path}"/></svg>`;
    }
  },
);

const iso = (date: Date) => date.toISOString().replace(/\.\d+Z$/, "+00:00");
const now = new Date();
const day = (offset: number) => {
  const d = new Date(now.getTime() + offset * 86_400_000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(d);
};
const at = (offset: number, time: string) => {
  // Naive local time in Copenhagen; good enough for a preview.
  const d = new Date(`${day(offset)}T${time}:00+01:00`);
  return iso(d);
};

let seq = 0;
const lists: ReminderList[] = [
  ["Påmindelser", "#0088FF", "mdi:format-list-bulleted"],
  ["Indkøb", "#FF8D28", "mdi:cart"],
  ["Familie", "#34C759", "mdi:home"],
  ["Arbejde", "#CB30E0", "mdi:briefcase"],
].map(([name, color, icon], order) => ({
  id: `l${order}`,
  name,
  color,
  icon,
  order,
  sections: [] as { id: string; name: string }[],
  created: iso(now),
  updated: iso(now),
}));

function r(listId: string, title: string, extra: Partial<Reminder> = {}): Reminder {
  seq += 1;
  const due = extra.due ?? null;
  return {
    id: `r${seq}`,
    list_id: listId,
    title,
    notes: "",
    due,
    all_day: due !== null && !due.includes("T"),
    priority: "none",
    flagged: false,
    tags: [],
    url: null,
    parent_id: null,
    recurrence: null,
    location_trigger: null,
    section_id: null,
    early_alert: null,
    completed: false,
    completed_at: null,
    snoozed_until: null,
    order: seq,
    created: iso(now),
    updated: iso(now),
    ...extra,
  };
}

const reminders: Reminder[] = [
  r("l0", "Ring til tandlægen", { due: at(-1, "10:00"), priority: "high" }),
  r("l0", "Betal regning for el", { due: day(0), flagged: true, notes: "Forfalder i dag" }),
  r("l0", "Tag medicin", { due: at(0, "08:00"), recurrence: "FREQ=DAILY" }),
  r("l0", "Hent pakke", { due: at(0, "16:30"), location_trigger: { zone: "zone.home", event: "leave", person: null } }),
  r("l0", "Book bord til fredag", { due: at(1, "18:00"), tags: ["weekend"] }),
  r("l1", "Mælk"),
  r("l1", "Rugbrød", { priority: "low" }),
  r("l1", "Æg", { completed: true, completed_at: iso(now) }),
  r("l1", "Smør", { completed: true, completed_at: iso(new Date(now.getTime() - 3_600_000)) }),
  r("l1", "Havregryn", { completed: true, completed_at: iso(new Date(now.getTime() - 7_200_000)) }),
  r("l1", "Toiletpapir", { completed: true, completed_at: iso(new Date(now.getTime() - 9_000_000)) }),
  r("l1", "Bananer", { completed: true, completed_at: iso(new Date(now.getTime() - 86_400_000)) }),
  r("l1", "Kaffe"),
  r("l2", "Fødselsdagsgave til mormor", { due: day(4), flagged: true, url: "https://example.com/gave" }),
  r("l3", "Forbered præsentation", { due: day(2), priority: "medium", tags: ["projekt", "q1"] }),
];
lists[1].sections.push({ id: "s-frugt", name: "Frugt og grønt" });
reminders.push(r("l1", "Bananer", { section_id: "s-frugt" }));
reminders.push(r("l1", "Gulerødder", { section_id: "s-frugt" }));
const parent = reminders.find((x) => x.title === "Forbered præsentation")!;
reminders.push(r("l3", "Lav slides", { parent_id: parent.id }));
reminders.push(r("l3", "Send til teamet", { parent_id: parent.id }));

const listeners = new Set<(s: Snapshot) => void>();
const templates: any[] = [
  {
    id: "t1",
    name: "Rejsepakning",
    color: "#34C759",
    icon: "mdi:airplane",
    sections: ["Tøj", "Elektronik"],
    items: [
      { title: "T-shirts", notes: "", priority: "none", flagged: false, tags: [], section: "Tøj", subtasks: [] },
      { title: "Oplader", notes: "", priority: "none", flagged: false, tags: [], section: "Elektronik", subtasks: ["Telefon", "Computer"] },
      { title: "Pas", notes: "", priority: "high", flagged: false, tags: [], section: null, subtasks: [] },
    ],
  },
  { id: "t2", name: "Ugens indkøb", color: "#FF8D28", icon: "mdi:cart", sections: [], items: [{ title: "Mælk", notes: "", priority: "none", flagged: false, tags: [], section: null, subtasks: [] }], },
];
const filters: any[] = [
  { id: "f1", name: "Denne uge", color: "#FF3B30", icon: "mdi:calendar-week", order: 0, query: { list_ids: [], tags: [], due: "week", flagged: null, min_priority: "none" } },
];
const emit = () => listeners.forEach((cb) => cb(structuredClone({ lists, reminders, templates, filters })));
const find = (id: string) => reminders.find((x) => x.id === id)!;

function normalizeDue(due: string | null | undefined): Partial<Reminder> {
  if (due === undefined) return {};
  if (due === null) return { due: null, all_day: false };
  if (!due.includes("T")) return { due, all_day: true };
  return { due: iso(new Date(`${due}+01:00`)), all_day: false };
}

const api: Record<string, (msg: any) => unknown> = {
  "reminder/create": (msg) => {
    const { type, id, list_id, previous_id, due, ...rest } = msg;
    const item = r(list_id, rest.title, { ...rest, ...normalizeDue(due) });
    reminders.push(item);
    return item;
  },
  "reminder/update": ({ reminder_id, type, id, due, ...rest }) => {
    Object.assign(find(reminder_id), rest, normalizeDue(due));
    return find(reminder_id);
  },
  "reminder/complete": ({ reminder_id, completed = true }) => {
    const item = find(reminder_id);
    item.completed = completed;
    item.completed_at = completed ? iso(new Date()) : null;
    return { reminder: item, next: null };
  },
  "reminder/delete": ({ reminder_id }) => {
    const i = reminders.findIndex((x) => x.id === reminder_id);
    reminders.splice(i, 1);
    return null;
  },
  "reminder/move": ({ reminder_id, list_id, section_id, previous_id }) => {
    const item = find(reminder_id);
    if (list_id) Object.assign(item, { list_id, section_id: null });
    if (section_id !== undefined) item.section_id = section_id;
    const siblings = reminders
      .filter((x) => x.list_id === item.list_id && x.parent_id === item.parent_id && x.id !== item.id)
      .sort((a, b) => a.order - b.order);
    const index = previous_id ? siblings.findIndex((x) => x.id === previous_id) + 1 : 0;
    siblings.splice(index, 0, item);
    siblings.forEach((x, i) => (x.order = i));
    return item;
  },
  "section/create": ({ list_id, name }) => {
    const section = { id: `s${++seq}`, name };
    lists.find((l) => l.id === list_id)!.sections.push(section);
    return section;
  },
  "section/update": ({ list_id, section_id, name }) => {
    const section = lists.find((l) => l.id === list_id)!.sections.find((x) => x.id === section_id)!;
    section.name = name;
    return section;
  },
  "section/delete": ({ list_id, section_id }) => {
    const list = lists.find((l) => l.id === list_id)!;
    list.sections = list.sections.filter((x) => x.id !== section_id);
    reminders.forEach((x) => x.section_id === section_id && (x.section_id = null));
    return null;
  },
  "template/create": ({ list_id, name }) => {
    const list = lists.find((l) => l.id === list_id)!;
    const names = new Map(list.sections.map((x) => [x.id, x.name]));
    const items = reminders
      .filter((x) => x.list_id === list_id && x.parent_id === null && !x.completed)
      .map((x) => ({ title: x.title, notes: x.notes, priority: x.priority, flagged: x.flagged, tags: x.tags, section: names.get(x.section_id ?? "") ?? null, subtasks: reminders.filter((c) => c.parent_id === x.id).map((c) => c.title) }));
    const item = { id: `t${++seq}`, name, color: list.color, icon: list.icon, sections: list.sections.map((x) => x.name), items };
    templates.push(item);
    return item;
  },
  "template/delete": ({ template_id }) => {
    templates.splice(templates.findIndex((x) => x.id === template_id), 1);
    return null;
  },
  "template/apply": ({ template_id, name }) => {
    const tpl = templates.find((x) => x.id === template_id);
    const list = { id: `l${++seq}`, name, color: tpl.color, icon: tpl.icon, sections: [] as any[], order: lists.length, created: iso(now), updated: iso(now) };
    lists.push(list);
    for (const s of tpl.sections) list.sections.push({ id: `s${++seq}`, name: s });
    for (const it of tpl.items) {
      const section_id = list.sections.find((x) => x.name === it.section)?.id ?? null;
      const parent = r(list.id, it.title, { section_id, priority: it.priority });
      reminders.push(parent);
      for (const sub of it.subtasks) reminders.push(r(list.id, sub, { parent_id: parent.id }));
    }
    return list;
  },
  "filter/create": ({ name, color, icon, query }) => {
    const item = { id: `f${++seq}`, name, color, icon, query, order: filters.length };
    filters.push(item);
    return item;
  },
  "filter/update": ({ filter_id, type, id, ...rest }) => Object.assign(filters.find((x) => x.id === filter_id)!, rest),
  "filter/delete": ({ filter_id }) => {
    filters.splice(filters.findIndex((x) => x.id === filter_id), 1);
    return null;
  },
  "list/create": ({ name, color, icon }) => {
    const item = { id: `l${++seq}`, name, color, icon, sections: [], order: lists.length, created: iso(now), updated: iso(now) };
    lists.push(item);
    return item;
  },
  "list/update": ({ list_id, type, id, ...rest }) => Object.assign(lists.find((l) => l.id === list_id)!, rest),
  "list/move": ({ list_id, previous_id }) => {
    const sorted = [...lists].sort((a, b) => a.order - b.order).filter((l) => l.id !== list_id);
    const index = previous_id ? sorted.findIndex((l) => l.id === previous_id) + 1 : 0;
    sorted.splice(index, 0, lists.find((l) => l.id === list_id)!);
    sorted.forEach((l, i) => (l.order = i));
    return null;
  },
  "list/delete": ({ list_id }) => {
    lists.splice(lists.findIndex((l) => l.id === list_id), 1);
    return null;
  },
};

const todoStates = lists.map((l) => [
  `todo.${l.name.toLowerCase().replace("ø", "o").replace("å", "a")}`,
  { entity_id: "", state: "0", attributes: { friendly_name: l.name, list_id: l.id } },
]);
const states = Object.fromEntries(
  [
    ["zone.home", "Hjem"],
    ["zone.work", "Arbejde"],
    ["person.anna", "Anna"],
    ["person.bo", "Bo"],
  ].map(([entity_id, name]) => [entity_id, { entity_id, state: "0", attributes: { friendly_name: name } }]),
);
for (const [id, value] of todoStates) states[id as string] = { ...(value as any), entity_id: id };

const lang = params.get("lang") ?? "da";
const hass = {
  language: lang,
  locale: { language: lang },
  themes: { darkMode: params.get("dark") === "1" },
  config: { time_zone: TZ },
  states,
  connection: {
    async subscribeMessage(cb: (s: Snapshot) => void) {
      listeners.add(cb);
      setTimeout(emit);
      return async () => void listeners.delete(cb);
    },
  },
  async callWS(msg: { type: string }) {
    const result = api[msg.type.replace("ha_reminders/", "")](msg);
    setTimeout(emit);
    return structuredClone(result);
  },
};

const card = document.createElement("ha-reminders-card") as any;
card.setConfig({
  type: "custom:ha-reminders-card",
  ...(params.get("start") ? { start: params.get("start") } : {}),
  ...(params.get("layout") ? { layout: params.get("layout") } : {}),
});
card.hass = hass;
const host = document.getElementById("host")!;
host.style.width = `${params.get("width") ?? 390}px`;
host.style.height = `${params.get("height") ?? 760}px`;
document.body.style.background = params.get("dark") === "1" ? "#111" : "#ddd";
host.appendChild(card);
(window as any).card = card;

// ?panel=1 shows the sidebar panel element instead of the card.
if (params.get("panel") === "1") {
  host.innerHTML = "";
  customElements.define("ha-menu-button", class extends HTMLElement {
    connectedCallback() { this.textContent = "☰"; this.style.padding = "12px"; }
  });
  const panel = document.createElement("ha-reminders-panel") as any;
  panel.hass = hass;
  panel.narrow = params.get("narrow") === "1";
  host.appendChild(panel);
}

// ?widgets=1 shows the small cards as on a daily dashboard.
if (params.get("widgets") === "1") {
  host.innerHTML = "";
  host.style.height = "auto";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  host.style.gap = "12px";
  host.style.padding = "12px";
  host.style.boxSizing = "border-box";
  const configs = [
    { type: "custom:ha-reminders-add-card", entity: "todo.indkob" },
    { type: "custom:ha-reminders-list-card", entity: "todo.indkob", max_items: 4 },
    { type: "custom:ha-reminders-list-card", list: "today" },
  ];
  for (const config of configs) {
    const el = document.createElement(config.type.replace("custom:", "")) as any;
    el.setConfig(config);
    el.hass = hass;
    host.appendChild(el);
  }
}
