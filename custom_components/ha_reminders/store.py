"""In-memory reminder store persisted with ``helpers.storage.Store``.

All mutating methods are ``@callback``s: they change state in memory,
schedule a debounced save and notify listeners. They never block the event
loop. Validation errors raise :class:`ReminderValidationError`; unknown ids
raise :class:`ListNotFoundError` / :class:`ReminderNotFoundError`.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import replace
from datetime import datetime, time
import logging
import re
from typing import Any, Final

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.ulid import ulid_now

from .const import DOMAIN
from .errors import (
    ListNotFoundError,
    ReminderError,
    ReminderNotFoundError,
    ReminderValidationError,
)
from .models import (
    DEFAULT_ALL_DAY_TIME,
    DEFAULT_COLOR,
    DEFAULT_ICON,
    LIST_COLORS,
    Due,
    FilterDue,
    FilterQuery,
    ListSection,
    ListTemplate,
    LocationTrigger,
    Priority,
    Reminder,
    ReminderList,
    SavedFilter,
    TemplateItem,
    alert_key,
    alert_time,
    early_alert_key,
    early_alert_time,
    needs_alert,
    needs_early_alert,
)
from .recurrence import InvalidRecurrenceError, next_occurrence, validate_rule

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY: Final = f"{DOMAIN}.data"
STORAGE_VERSION: Final = 1
STORAGE_MINOR_VERSION: Final = 4
SAVE_DELAY: Final = 1.0

# Fields that reset the alert state of a new or reopened reminder.
_FRESH_ALERT: Final[dict[str, Any]] = {
    "snoozed_until": None,
    "alerted": None,
    "location_alerted": False,
    "early_alerted": None,
}

_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")

# Default lists created on first setup, keyed by language.
DEFAULT_LISTS: Final[dict[str, list[tuple[str, str, str]]]] = {
    "da": [
        ("Påmindelser", LIST_COLORS["blue"], DEFAULT_ICON),
        ("Indkøb", LIST_COLORS["orange"], "mdi:cart"),
    ],
    "en": [
        ("Reminders", LIST_COLORS["blue"], DEFAULT_ICON),
        ("Groceries", LIST_COLORS["orange"], "mdi:cart"),
    ],
}
DEFAULT_LANGUAGE: Final = "da"


class _Unset:
    """Sentinel for "argument not given" where None is a valid value."""

    def __repr__(self) -> str:
        return "UNSET"


UNSET: Final = _Unset()


class _RemindersStorage(Store[dict[str, Any]]):
    """Store with schema migrations."""

    async def _async_migrate_func(
        self,
        old_major_version: int,
        old_minor_version: int,
        old_data: dict[str, Any],
    ) -> dict[str, Any]:
        """Migrate stored data to the current schema version.

        Minor versions are backwards compatible (new optional fields get
        defaults in ``from_dict``). Add a branch here for every major bump.
        Data from a newer major version is refused by ``Store`` itself.
        """
        data = dict(old_data)
        data.setdefault("lists", [])
        data.setdefault("reminders", [])
        if old_major_version == 1 and old_minor_version < 2:
            # 1.2 adds alert state. Mark reminders whose alert time has
            # already passed as alerted, so upgrading does not send a burst
            # of old notifications.
            now = dt_util.utcnow()
            migrated = []
            for item in data["reminders"]:
                reminder = Reminder.from_dict(item)
                fire_at = alert_time(reminder)
                if fire_at is not None and fire_at <= now:
                    migrated.append({**item, "alerted": alert_key(reminder)})
                else:
                    migrated.append(item)
            data["reminders"] = migrated
        # 1.3 adds list sections and early alerts; the new fields default in
        # ``from_dict``, so no data changes are needed.
        # 1.4 adds list templates and saved filters (both default to empty).
        data.setdefault("templates", [])
        data.setdefault("filters", [])
        return data


class ReminderStore:
    """Holds all lists and reminders and persists them."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize the store."""
        self.hass = hass
        self._storage = _RemindersStorage(
            hass,
            STORAGE_VERSION,
            STORAGE_KEY,
            minor_version=STORAGE_MINOR_VERSION,
        )
        self._lists: dict[str, ReminderList] = {}
        self._reminders: dict[str, Reminder] = {}
        self._templates: dict[str, ListTemplate] = {}
        self._filters: dict[str, SavedFilter] = {}
        self._listeners: list[Callable[[], None]] = []
        # Alert time for all-day reminders; set by the alerts from options.
        self.all_day_time: time = DEFAULT_ALL_DAY_TIME

    # ------------------------------------------------------------------
    # Persistence
    # ------------------------------------------------------------------

    async def async_load(self) -> None:
        """Load data from disk, creating default lists on first run."""
        data = await self._storage.async_load()
        if data is None:
            self._seed_defaults()
            await self._storage.async_save(self._to_storage())
            return
        self._lists = {
            item["id"]: ReminderList.from_dict(item) for item in data["lists"]
        }
        self._reminders = {}
        for item in data["reminders"]:
            reminder = Reminder.from_dict(item)
            if reminder.list_id not in self._lists:
                _LOGGER.warning(
                    "Dropping reminder %s: list %s does not exist",
                    reminder.id,
                    reminder.list_id,
                )
                continue
            self._reminders[reminder.id] = reminder
        self._templates = {
            item["id"]: ListTemplate.from_dict(item)
            for item in data.get("templates") or ()
        }
        self._filters = {
            item["id"]: SavedFilter.from_dict(item)
            for item in data.get("filters") or ()
        }

    async def async_flush(self) -> None:
        """Write pending changes to disk immediately."""
        await self._storage.async_save(self._to_storage())

    async def async_remove(self) -> None:
        """Delete the stored data (used when the config entry is removed)."""
        await self._storage.async_remove()

    def _seed_defaults(self) -> None:
        language = (self.hass.config.language or DEFAULT_LANGUAGE).split("-")[0]
        defaults = DEFAULT_LISTS.get(language, DEFAULT_LISTS[DEFAULT_LANGUAGE])
        now = dt_util.utcnow()
        for order, (name, color, icon) in enumerate(defaults):
            list_id = ulid_now()
            self._lists[list_id] = ReminderList(
                id=list_id,
                name=name,
                color=color,
                icon=icon,
                order=order,
                created=now,
                updated=now,
            )

    def _to_storage(self) -> dict[str, Any]:
        return {
            "lists": [item.to_dict() for item in self.lists()],
            "reminders": [
                item.to_dict()
                for item in sorted(
                    self._reminders.values(),
                    key=lambda r: (r.list_id, r.parent_id or "", r.order),
                )
            ],
            "templates": [item.to_dict() for item in self.templates()],
            "filters": [item.to_dict() for item in self.filters()],
        }

    @callback
    def _changed(self) -> None:
        self._storage.async_delay_save(self._to_storage, SAVE_DELAY)
        for listener in list(self._listeners):
            listener()

    @callback
    def async_add_listener(self, listener: Callable[[], None]) -> CALLBACK_TYPE:
        """Call ``listener`` after every change. Returns an unsubscribe callback."""
        self._listeners.append(listener)

        @callback
        def _remove() -> None:
            self._listeners.remove(listener)

        return _remove

    # ------------------------------------------------------------------
    # Queries
    # ------------------------------------------------------------------

    def lists(self) -> list[ReminderList]:
        """Return all lists in display order."""
        return sorted(self._lists.values(), key=lambda item: item.order)

    def get_list(self, list_id: str) -> ReminderList:
        """Return a list by id."""
        try:
            return self._lists[list_id]
        except KeyError:
            raise ListNotFoundError(list_id) from None

    def get_reminder(self, reminder_id: str) -> Reminder:
        """Return a reminder by id."""
        try:
            return self._reminders[reminder_id]
        except KeyError:
            raise ReminderNotFoundError(reminder_id) from None

    def reminders(
        self,
        list_id: str | None = None,
        *,
        parent_id: str | _Unset | None = UNSET,
        include_completed: bool = True,
    ) -> list[Reminder]:
        """Return reminders, optionally filtered, in display order.

        ``parent_id=None`` returns top-level reminders only; leaving it unset
        returns reminders at every level.
        """
        if list_id is not None:
            self.get_list(list_id)
        items = [
            item
            for item in self._reminders.values()
            if (list_id is None or item.list_id == list_id)
            and (isinstance(parent_id, _Unset) or item.parent_id == parent_id)
            and (include_completed or not item.completed)
        ]
        list_order = {item.id: item.order for item in self._lists.values()}
        return sorted(
            items,
            key=lambda r: (
                list_order.get(r.list_id, 0),
                r.list_id,
                r.parent_id is not None,
                r.order,
            ),
        )

    def subtasks(self, reminder_id: str) -> list[Reminder]:
        """Return the subtasks of a reminder in display order."""
        reminder = self.get_reminder(reminder_id)
        return self._siblings(reminder.list_id, reminder.id)

    def _siblings(self, list_id: str, parent_id: str | None) -> list[Reminder]:
        return sorted(
            (
                item
                for item in self._reminders.values()
                if item.list_id == list_id and item.parent_id == parent_id
            ),
            key=lambda item: item.order,
        )

    # ------------------------------------------------------------------
    # Lists
    # ------------------------------------------------------------------

    @callback
    def async_create_list(
        self,
        name: str,
        *,
        color: str = DEFAULT_COLOR,
        icon: str = DEFAULT_ICON,
    ) -> ReminderList:
        """Create a list at the end."""
        now = dt_util.utcnow()
        item = ReminderList(
            id=ulid_now(),
            name=_clean_name(name),
            color=_clean_color(color),
            icon=_clean_icon(icon),
            order=len(self._lists),
            created=now,
            updated=now,
        )
        self._lists[item.id] = item
        self._changed()
        return item

    @callback
    def async_update_list(
        self,
        list_id: str,
        *,
        name: str | None = None,
        color: str | None = None,
        icon: str | None = None,
    ) -> ReminderList:
        """Rename or restyle a list."""
        item = self.get_list(list_id)
        changes: dict[str, Any] = {}
        if name is not None:
            changes["name"] = _clean_name(name)
        if color is not None:
            changes["color"] = _clean_color(color)
        if icon is not None:
            changes["icon"] = _clean_icon(icon)
        if not changes:
            return item
        item = replace(item, **changes, updated=dt_util.utcnow())
        self._lists[list_id] = item
        self._changed()
        return item

    @callback
    def async_delete_list(self, list_id: str) -> None:
        """Delete a list and all of its reminders."""
        self.get_list(list_id)
        del self._lists[list_id]
        for reminder_id in [
            r.id for r in self._reminders.values() if r.list_id == list_id
        ]:
            del self._reminders[reminder_id]
        for item in list(self._filters.values()):
            if list_id in item.query.list_ids:
                remaining = tuple(i for i in item.query.list_ids if i != list_id)
                self._filters[item.id] = replace(
                    item, query=replace(item.query, list_ids=remaining)
                )
        self._renumber_lists(self.lists())
        self._changed()

    @callback
    def async_move_list(self, list_id: str, previous_id: str | None) -> None:
        """Move a list to just after ``previous_id`` (None = first)."""
        item = self.get_list(list_id)
        others = [other for other in self.lists() if other.id != list_id]
        index = _index_after(others, previous_id, list_id, ListNotFoundError)
        others.insert(index, item)
        self._renumber_lists(others)
        self._changed()

    def _renumber_lists(self, ordered: Iterable[ReminderList]) -> None:
        for order, item in enumerate(ordered):
            if item.order != order:
                self._lists[item.id] = replace(item, order=order)

    # ------------------------------------------------------------------
    # Sections
    # ------------------------------------------------------------------

    def _get_section(self, list_id: str, section_id: str) -> ListSection:
        section = self.get_list(list_id).get_section(section_id)
        if section is None:
            raise ReminderValidationError(
                "section_not_found",
                f"Section {section_id} not found",
                section_id=section_id,
            )
        return section

    def _set_sections(self, list_id: str, sections: Iterable[ListSection]) -> None:
        self._lists[list_id] = replace(
            self.get_list(list_id),
            sections=tuple(sections),
            updated=dt_util.utcnow(),
        )

    @callback
    def async_create_section(
        self, list_id: str, name: str, *, previous_id: str | _Unset | None = UNSET
    ) -> ListSection:
        """Add a section to a list (at the end unless ``previous_id`` is given)."""
        sections = list(self.get_list(list_id).sections)
        section = ListSection(id=ulid_now(), name=_clean_name(name))
        if isinstance(previous_id, _Unset):
            index = len(sections)
        else:
            index = _index_after(sections, previous_id, section.id)
        sections.insert(index, section)
        self._set_sections(list_id, sections)
        self._changed()
        return section

    @callback
    def async_update_section(
        self, list_id: str, section_id: str, *, name: str
    ) -> ListSection:
        """Rename a section."""
        self._get_section(list_id, section_id)
        renamed = ListSection(id=section_id, name=_clean_name(name))
        self._set_sections(
            list_id,
            (
                renamed if item.id == section_id else item
                for item in self.get_list(list_id).sections
            ),
        )
        self._changed()
        return renamed

    @callback
    def async_delete_section(self, list_id: str, section_id: str) -> None:
        """Delete a section; its reminders stay in the list without a section."""
        self._get_section(list_id, section_id)
        self._set_sections(
            list_id,
            (item for item in self.get_list(list_id).sections if item.id != section_id),
        )
        for reminder in list(self._reminders.values()):
            if reminder.section_id == section_id:
                self._reminders[reminder.id] = replace(reminder, section_id=None)
        self._changed()

    @callback
    def async_move_section(
        self, list_id: str, section_id: str, previous_id: str | None
    ) -> None:
        """Move a section to just after ``previous_id`` (None = first)."""
        section = self._get_section(list_id, section_id)
        others = [
            item for item in self.get_list(list_id).sections if item.id != section_id
        ]
        others.insert(_index_after(others, previous_id, section_id), section)
        self._set_sections(list_id, others)
        self._changed()

    def _clean_section(
        self, section_id: str | None, list_id: str, parent_id: str | None
    ) -> str | None:
        if section_id is None:
            return None
        if parent_id is not None:
            raise ReminderValidationError(
                "subtask_section", "Subtasks follow their parent's section"
            )
        self._get_section(list_id, section_id)
        return section_id

    # ------------------------------------------------------------------
    # Templates
    # ------------------------------------------------------------------

    def templates(self) -> list[ListTemplate]:
        """Return all templates, sorted by name."""
        return sorted(self._templates.values(), key=lambda t: t.name.casefold())

    def get_template(self, template_id: str) -> ListTemplate:
        """Return a template by id."""
        try:
            return self._templates[template_id]
        except KeyError:
            raise ReminderValidationError(
                "template_not_found",
                f"Template {template_id} not found",
                template_id=template_id,
            ) from None

    @callback
    def async_create_template(
        self,
        name: str,
        *,
        color: str = DEFAULT_COLOR,
        icon: str = DEFAULT_ICON,
        sections: Iterable[str] = (),
        items: Iterable[TemplateItem] = (),
    ) -> ListTemplate:
        """Create a template from explicit content."""
        item_list = tuple(items)
        section_names = [_clean_name(s) for s in sections]
        for entry in item_list:
            if entry.section is not None and entry.section not in section_names:
                section_names.append(entry.section)
        template = ListTemplate(
            id=ulid_now(),
            name=_clean_name(name),
            color=_clean_color(color),
            icon=_clean_icon(icon),
            sections=tuple(section_names),
            items=tuple(
                replace(entry, title=_clean_title(entry.title)) for entry in item_list
            ),
        )
        self._templates[template.id] = template
        self._changed()
        return template

    @callback
    def async_create_template_from_list(
        self, list_id: str, name: str | None = None, *, include_completed: bool = False
    ) -> ListTemplate:
        """Save a list's structure as a template.

        Dates, completion and alert state are left out; subtasks keep their
        titles.
        """
        source = self.get_list(list_id)
        names = {section.id: section.name for section in source.sections}
        items: list[TemplateItem] = []
        for reminder in self._siblings(list_id, None):
            if reminder.completed and not include_completed:
                continue
            items.append(
                TemplateItem(
                    title=reminder.title,
                    notes=reminder.notes,
                    priority=reminder.priority,
                    flagged=reminder.flagged,
                    tags=reminder.tags,
                    section=names.get(reminder.section_id or ""),
                    subtasks=tuple(
                        sub.title
                        for sub in self.subtasks(reminder.id)
                        if include_completed or not sub.completed
                    ),
                )
            )
        return self.async_create_template(
            name or source.name,
            color=source.color,
            icon=source.icon,
            sections=[section.name for section in source.sections],
            items=items,
        )

    @callback
    def async_delete_template(self, template_id: str) -> None:
        """Delete a template."""
        self.get_template(template_id)
        del self._templates[template_id]
        self._changed()

    @callback
    def async_apply_template(
        self, template_id: str, name: str | None = None
    ) -> ReminderList:
        """Create a new list with the template's sections and reminders."""
        template = self.get_template(template_id)
        created = self.async_create_list(
            name or template.name, color=template.color, icon=template.icon
        )
        section_ids = {
            title: self.async_create_section(created.id, title).id
            for title in template.sections
        }
        for entry in template.items:
            reminder = self.async_create_reminder(
                created.id,
                entry.title,
                notes=entry.notes,
                priority=entry.priority,
                flagged=entry.flagged,
                tags=entry.tags,
                section_id=section_ids.get(entry.section or ""),
            )
            for subtask in entry.subtasks:
                self.async_create_reminder(created.id, subtask, parent_id=reminder.id)
        return self.get_list(created.id)

    # ------------------------------------------------------------------
    # Saved filters
    # ------------------------------------------------------------------

    def filters(self) -> list[SavedFilter]:
        """Return all saved filters in display order."""
        return sorted(self._filters.values(), key=lambda f: f.order)

    def get_filter(self, filter_id: str) -> SavedFilter:
        """Return a saved filter by id."""
        try:
            return self._filters[filter_id]
        except KeyError:
            raise ReminderValidationError(
                "filter_not_found",
                f"Filter {filter_id} not found",
                filter_id=filter_id,
            ) from None

    def _clean_query(self, query: FilterQuery) -> FilterQuery:
        for list_id in query.list_ids:
            self.get_list(list_id)
        return replace(
            query,
            tags=_clean_tags(query.tags),
            min_priority=_clean_priority(query.min_priority),
            due=FilterDue(query.due),
        )

    @callback
    def async_create_filter(
        self,
        name: str,
        query: FilterQuery,
        *,
        color: str = DEFAULT_COLOR,
        icon: str = DEFAULT_ICON,
    ) -> SavedFilter:
        """Create a saved filter at the end."""
        item = SavedFilter(
            id=ulid_now(),
            name=_clean_name(name),
            color=_clean_color(color),
            icon=_clean_icon(icon),
            query=self._clean_query(query),
            order=len(self._filters),
        )
        self._filters[item.id] = item
        self._changed()
        return item

    @callback
    def async_update_filter(
        self,
        filter_id: str,
        *,
        name: str | None = None,
        color: str | None = None,
        icon: str | None = None,
        query: FilterQuery | None = None,
    ) -> SavedFilter:
        """Change a saved filter."""
        item = self.get_filter(filter_id)
        changes: dict[str, Any] = {}
        if name is not None:
            changes["name"] = _clean_name(name)
        if color is not None:
            changes["color"] = _clean_color(color)
        if icon is not None:
            changes["icon"] = _clean_icon(icon)
        if query is not None:
            changes["query"] = self._clean_query(query)
        if not changes:
            return item
        item = replace(item, **changes)
        self._filters[filter_id] = item
        self._changed()
        return item

    @callback
    def async_delete_filter(self, filter_id: str) -> None:
        """Delete a saved filter."""
        self.get_filter(filter_id)
        del self._filters[filter_id]
        for order, item in enumerate(self.filters()):
            self._filters[item.id] = replace(item, order=order)
        self._changed()

    # ------------------------------------------------------------------
    # Reminders
    # ------------------------------------------------------------------

    @callback
    def async_create_reminder(
        self,
        list_id: str,
        title: str,
        *,
        parent_id: str | None = None,
        previous_id: str | _Unset | None = UNSET,
        notes: str = "",
        due: Due | None = None,
        priority: Priority | str = Priority.NONE,
        flagged: bool = False,
        tags: Iterable[str] = (),
        url: str | None = None,
        recurrence: str | None = None,
        location_trigger: LocationTrigger | None = None,
        section_id: str | None = None,
        early_alert: int | None = None,
    ) -> Reminder:
        """Create a reminder.

        It is placed after ``previous_id``, at the top when ``previous_id`` is
        None, and at the bottom when it is not given.
        """
        self.get_list(list_id)
        if parent_id is not None:
            self._validate_parent(parent_id, list_id, child_id=None)
        now = dt_util.utcnow()
        reminder = Reminder(
            id=ulid_now(),
            list_id=list_id,
            title=_clean_title(title),
            notes=notes or "",
            due=due,
            priority=_clean_priority(priority),
            flagged=flagged,
            tags=_clean_tags(tags),
            url=_clean_url(url),
            parent_id=parent_id,
            recurrence=_clean_recurrence(recurrence, due),
            location_trigger=location_trigger,
            section_id=self._clean_section(section_id, list_id, parent_id),
            early_alert=_clean_early_alert(early_alert),
            created=now,
            updated=now,
        )
        self._insert(self._skip_past_alert(reminder), previous_id)
        self._changed()
        return self._reminders[reminder.id]

    @callback
    def async_update_reminder(
        self,
        reminder_id: str,
        *,
        title: str | _Unset = UNSET,
        notes: str | _Unset = UNSET,
        due: Due | _Unset | None = UNSET,
        priority: Priority | str | _Unset = UNSET,
        flagged: bool | _Unset = UNSET,
        tags: Iterable[str] | _Unset = UNSET,
        url: str | _Unset | None = UNSET,
        recurrence: str | _Unset | None = UNSET,
        location_trigger: LocationTrigger | _Unset | None = UNSET,
        section_id: str | _Unset | None = UNSET,
        early_alert: int | _Unset | None = UNSET,
    ) -> Reminder:
        """Update reminder fields.

        Use :meth:`async_move_reminder` to change list, parent or position, and
        :meth:`async_set_completed` to complete a reminder.
        """
        reminder = self.get_reminder(reminder_id)
        changes: dict[str, Any] = {}
        if not isinstance(title, _Unset):
            changes["title"] = _clean_title(title)
        if not isinstance(notes, _Unset):
            changes["notes"] = notes or ""
        if not isinstance(due, _Unset):
            changes["due"] = due
        if not isinstance(priority, _Unset):
            changes["priority"] = _clean_priority(priority)
        if not isinstance(flagged, _Unset):
            changes["flagged"] = bool(flagged)
        if not isinstance(tags, _Unset):
            changes["tags"] = _clean_tags(tags)
        if not isinstance(url, _Unset):
            changes["url"] = _clean_url(url)
        if not isinstance(location_trigger, _Unset):
            changes["location_trigger"] = location_trigger
            if location_trigger != reminder.location_trigger:
                changes["location_alerted"] = False
        if not isinstance(section_id, _Unset):
            changes["section_id"] = self._clean_section(
                section_id, reminder.list_id, reminder.parent_id
            )
        if not isinstance(early_alert, _Unset):
            changes["early_alert"] = _clean_early_alert(early_alert)
        if "due" in changes and changes["due"] != reminder.due:
            # A new due value replaces any snooze.
            changes["snoozed_until"] = None

        new_due = changes.get("due", reminder.due)
        new_rule = reminder.recurrence if isinstance(recurrence, _Unset) else recurrence
        if not isinstance(recurrence, _Unset) or "due" in changes:
            changes["recurrence"] = _clean_recurrence(new_rule, new_due)

        if not changes:
            return reminder
        reminder = replace(reminder, **changes, updated=dt_util.utcnow())
        if "due" in changes or "early_alert" in changes:
            reminder = self._skip_past_alert(reminder)
        self._reminders[reminder_id] = reminder
        self._changed()
        return reminder

    @callback
    def async_delete_reminder(self, reminder_id: str) -> None:
        """Delete a reminder and its subtasks."""
        reminder = self.get_reminder(reminder_id)
        for child in self._siblings(reminder.list_id, reminder.id):
            del self._reminders[child.id]
        del self._reminders[reminder_id]
        self._renumber(reminder.list_id, reminder.parent_id)
        self._changed()

    @callback
    def async_move_reminder(
        self,
        reminder_id: str,
        *,
        list_id: str | None = None,
        parent_id: str | _Unset | None = UNSET,
        previous_id: str | None = None,
        section_id: str | _Unset | None = UNSET,
    ) -> Reminder:
        """Move a reminder to a new position, list, parent and/or section.

        - ``previous_id``: place just after this sibling; None places it first.
        - ``list_id``: move to another list. Subtasks follow their parent. A
          subtask moved to another list becomes top-level unless a new
          ``parent_id`` is given.
        - ``parent_id``: make it a subtask of another reminder (None makes it
          top-level). Unset keeps the current parent when the list is
          unchanged.
        - ``section_id``: section in the target list (None = no section).
          Unset keeps the section when the list is unchanged.
        """
        reminder = self.get_reminder(reminder_id)
        target_list = list_id if list_id is not None else reminder.list_id
        self.get_list(target_list)

        if isinstance(parent_id, _Unset):
            target_parent = (
                reminder.parent_id if target_list == reminder.list_id else None
            )
        else:
            target_parent = parent_id
        if target_parent is not None:
            self._validate_parent(target_parent, target_list, child_id=reminder_id)
        if isinstance(section_id, _Unset):
            target_section = (
                reminder.section_id
                if target_list == reminder.list_id and target_parent is None
                else None
            )
        else:
            target_section = self._clean_section(section_id, target_list, target_parent)

        # Validate the target position before mutating anything.
        if previous_id is not None:
            _index_after(
                [
                    item
                    for item in self._siblings(target_list, target_parent)
                    if item.id != reminder_id
                ],
                previous_id,
                reminder_id,
            )

        old_list, old_parent = reminder.list_id, reminder.parent_id
        now = dt_util.utcnow()
        if target_list != old_list:
            for child in self._siblings(old_list, reminder_id):
                self._reminders[child.id] = replace(
                    child, list_id=target_list, updated=now
                )

        # Remove from the old scope before computing the new position.
        del self._reminders[reminder_id]
        self._renumber(old_list, old_parent)
        moved = replace(
            reminder,
            list_id=target_list,
            parent_id=target_parent,
            section_id=target_section,
        )
        if (target_list, target_parent, target_section) != (
            old_list,
            old_parent,
            reminder.section_id,
        ):
            moved = replace(moved, updated=now)
        self._insert(moved, previous_id)
        self._changed()
        return self._reminders[reminder_id]

    @callback
    def async_set_completed(
        self, reminder_id: str, completed: bool = True
    ) -> Reminder | None:
        """Complete or un-complete a reminder.

        Completing a reminder also completes its open subtasks. Completing a
        recurring reminder creates the next occurrence (with fresh copies of
        its subtasks) and returns it; the recurrence moves to the new
        reminder. Returns None when no new occurrence was created.
        """
        reminder = self.get_reminder(reminder_id)
        if reminder.completed == completed:
            return None
        now = dt_util.utcnow()

        if not completed:
            self._reminders[reminder_id] = replace(
                reminder,
                completed=False,
                completed_at=None,
                snoozed_until=None,
                updated=now,
            )
            self._changed()
            return None

        subtasks = self._siblings(reminder.list_id, reminder.id)
        next_reminder: Reminder | None = None
        if reminder.recurrence and reminder.due is not None:
            occurrence = next_occurrence(reminder.recurrence, reminder.due)
            if occurrence is not None:
                next_due, next_rule = occurrence
                next_reminder = replace(
                    reminder,
                    id=ulid_now(),
                    due=next_due,
                    recurrence=next_rule,
                    completed=False,
                    completed_at=None,
                    created=now,
                    updated=now,
                    **_FRESH_ALERT,
                )

        self._reminders[reminder_id] = replace(
            reminder,
            completed=True,
            completed_at=now,
            snoozed_until=None,
            recurrence=None if next_reminder else reminder.recurrence,
            updated=now,
        )
        for child in subtasks:
            if not child.completed:
                self._reminders[child.id] = replace(
                    child, completed=True, completed_at=now, updated=now
                )

        if next_reminder is not None:
            next_reminder = self._skip_past_alert(next_reminder)
            self._insert(next_reminder, reminder_id)
            for child in subtasks:
                copy = replace(
                    child,
                    id=ulid_now(),
                    parent_id=next_reminder.id,
                    completed=False,
                    completed_at=None,
                    created=now,
                    updated=now,
                    **_FRESH_ALERT,
                )
                self._reminders[copy.id] = copy

        self._changed()
        return next_reminder

    # ------------------------------------------------------------------
    # Alerts
    # ------------------------------------------------------------------

    @callback
    def async_snooze(self, reminder_id: str, until: datetime) -> Reminder:
        """Alert again at ``until`` without moving the due date.

        A reminder without a due date gets ``until`` as its due date.
        """
        reminder = self.get_reminder(reminder_id)
        if until.tzinfo is None:
            raise ReminderValidationError(
                "naive_datetime", "Snooze time must include a time zone"
            )
        if reminder.due is None:
            reminder = replace(reminder, due=until, updated=dt_util.utcnow())
        else:
            reminder = replace(reminder, snoozed_until=until, updated=dt_util.utcnow())
        reminder = self._skip_past_alert(reminder)
        self._reminders[reminder_id] = reminder
        self._changed()
        return reminder

    def _skip_past_alert(self, reminder: Reminder) -> Reminder:
        """Treat an alert time that is already past when set as alerted.

        Adding "Milk" for today at 10:00 should not ping the phone at once.
        Alerts missed while Home Assistant was stopped still fire, because
        their time was in the future when it was set.
        """
        now = dt_util.utcnow()
        if needs_early_alert(reminder):
            early_at = early_alert_time(reminder, self.all_day_time)
            if early_at is not None and early_at <= now:
                reminder = replace(reminder, early_alerted=early_alert_key(reminder))
        if not needs_alert(reminder):
            return reminder
        fire_at = alert_time(reminder, self.all_day_time)
        if fire_at is not None and fire_at <= now:
            return replace(reminder, alerted=alert_key(reminder))
        return reminder

    @callback
    def async_mark_alerted(self, reminder_ids: Iterable[str]) -> None:
        """Record that the time alerts of these reminders were sent."""
        changed = False
        for reminder_id in reminder_ids:
            if (reminder := self._reminders.get(reminder_id)) is None:
                continue
            key = alert_key(reminder)
            if key != reminder.alerted:
                self._reminders[reminder_id] = replace(reminder, alerted=key)
                changed = True
        if changed:
            self._changed()

    @callback
    def async_mark_early_alerted(self, reminder_ids: Iterable[str]) -> None:
        """Record that the early alerts of these reminders were sent."""
        changed = False
        for reminder_id in reminder_ids:
            if (reminder := self._reminders.get(reminder_id)) is None:
                continue
            key = early_alert_key(reminder)
            if key != reminder.early_alerted:
                self._reminders[reminder_id] = replace(reminder, early_alerted=key)
                changed = True
        if changed:
            self._changed()

    @callback
    def async_mark_location_alerted(self, reminder_ids: Iterable[str]) -> None:
        """Record that the location alerts of these reminders were sent."""
        changed = False
        for reminder_id in reminder_ids:
            reminder = self._reminders.get(reminder_id)
            if reminder is not None and not reminder.location_alerted:
                self._reminders[reminder_id] = replace(reminder, location_alerted=True)
                changed = True
        if changed:
            self._changed()

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _validate_parent(
        self, parent_id: str, list_id: str, *, child_id: str | None
    ) -> None:
        """Subtasks are one level deep and live in their parent's list."""
        parent = self.get_reminder(parent_id)
        if child_id is not None and parent_id == child_id:
            raise ReminderValidationError(
                "own_parent", "A reminder cannot be its own parent"
            )
        if parent.parent_id is not None:
            raise ReminderValidationError(
                "nested_subtask", "Subtasks cannot have subtasks"
            )
        if parent.list_id != list_id:
            raise ReminderValidationError(
                "subtask_other_list", "A subtask must be in its parent's list"
            )
        if child_id is not None and self._siblings(
            self._reminders[child_id].list_id, child_id
        ):
            raise ReminderValidationError(
                "parent_has_subtasks",
                "A reminder with subtasks cannot become a subtask",
            )

    def _insert(self, reminder: Reminder, previous_id: str | _Unset | None) -> None:
        """Insert ``reminder`` among its siblings and renumber them."""
        siblings = [
            item
            for item in self._siblings(reminder.list_id, reminder.parent_id)
            if item.id != reminder.id
        ]
        if isinstance(previous_id, _Unset):
            index = len(siblings)
        else:
            index = _index_after(siblings, previous_id, reminder.id)
        siblings.insert(index, reminder)
        self._reminders[reminder.id] = reminder
        for order, item in enumerate(siblings):
            if item.order != order or item.id == reminder.id:
                self._reminders[item.id] = replace(item, order=order)

    def _renumber(self, list_id: str, parent_id: str | None) -> None:
        for order, item in enumerate(self._siblings(list_id, parent_id)):
            if item.order != order:
                self._reminders[item.id] = replace(item, order=order)


def _index_after(
    items: list[Any],
    previous_id: str | None,
    own_id: str,
    not_found: type[ReminderError] | None = None,
) -> int:
    """Return the insert index just after ``previous_id`` (0 when None)."""
    if previous_id is None:
        return 0
    if previous_id == own_id:
        raise ReminderValidationError(
            "move_after_self", "Cannot move an item after itself"
        )
    for index, item in enumerate(items):
        if item.id == previous_id:
            return index + 1
    if not_found is not None:
        raise not_found(previous_id)
    raise ReminderValidationError(
        "not_a_sibling",
        f"{previous_id} is not a sibling of {own_id}",
        previous_id=previous_id,
    )


def _clean_title(title: str) -> str:
    title = (title or "").strip()
    if not title:
        raise ReminderValidationError("empty_title", "Title must not be empty")
    return title


def _clean_name(name: str) -> str:
    name = (name or "").strip()
    if not name:
        raise ReminderValidationError("empty_list_name", "List name must not be empty")
    return name


def _clean_color(color: str) -> str:
    color = LIST_COLORS.get(color, color)
    if not _HEX_COLOR_RE.match(color):
        raise ReminderValidationError(
            "invalid_color",
            f"Invalid color {color!r}: use #RRGGBB or one of {', '.join(LIST_COLORS)}",
            color=color,
        )
    return color.upper()


def _clean_icon(icon: str) -> str:
    if not icon or ":" not in icon:
        raise ReminderValidationError(
            "invalid_icon", f"Invalid icon {icon!r}: use e.g. mdi:cart", icon=icon
        )
    return icon


def _clean_priority(priority: Priority | str) -> Priority:
    try:
        return Priority(priority)
    except ValueError:
        raise ReminderValidationError(
            "invalid_priority", f"Invalid priority {priority!r}", priority=priority
        ) from None


def _clean_tags(tags: Iterable[str]) -> tuple[str, ...]:
    """Strip leading '#', drop empties and case-insensitive duplicates."""
    if isinstance(tags, str):
        tags = [tags]
    seen: set[str] = set()
    result: list[str] = []
    for tag in tags:
        cleaned = tag.strip().lstrip("#").strip()
        if cleaned and cleaned.casefold() not in seen:
            seen.add(cleaned.casefold())
            result.append(cleaned)
    return tuple(result)


def _clean_url(url: str | None) -> str | None:
    url = (url or "").strip()
    return url or None


def _clean_recurrence(rule: str | None, due: Due | None) -> str | None:
    if not rule:
        return None
    if due is None:
        raise ReminderValidationError(
            "recurrence_needs_due", "A recurring reminder needs a due date"
        )
    try:
        return validate_rule(rule, due)
    except InvalidRecurrenceError as err:
        raise ReminderValidationError(
            "invalid_recurrence", str(err), error=str(err)
        ) from err


__all__ = [
    "UNSET",
    "ListNotFoundError",
    "ReminderError",
    "ReminderNotFoundError",
    "ReminderStore",
    "ReminderValidationError",
]


# Longest early alert offered: four weeks.
MAX_EARLY_ALERT: Final = 4 * 7 * 24 * 60


def _clean_early_alert(minutes: int | None) -> int | None:
    if minutes is None or minutes == 0:
        return None
    if not 0 < minutes <= MAX_EARLY_ALERT:
        raise ReminderValidationError(
            "invalid_early_alert",
            f"Early alert must be between 1 and {MAX_EARLY_ALERT} minutes",
        )
    return int(minutes)
