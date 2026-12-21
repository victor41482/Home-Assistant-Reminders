"""Data model for HA Reminders.

All model objects are immutable; the store replaces them on change. Each
model serializes to a JSON-compatible dict for ``helpers.storage.Store``.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import date, datetime, time, timedelta, tzinfo
from enum import StrEnum
from typing import Any, Self

from homeassistant.util import dt as dt_util


class Priority(StrEnum):
    """Reminder priority, matching Apple Reminders."""

    NONE = "none"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class LocationEvent(StrEnum):
    """When a location trigger fires."""

    ENTER = "enter"
    LEAVE = "leave"


type Due = date | datetime


def due_to_str(due: Due | None) -> str | None:
    """Serialize a due value: ``YYYY-MM-DD`` for all-day, ISO 8601 otherwise."""
    if due is None:
        return None
    return due.isoformat()


def due_from_str(value: str | None) -> Due | None:
    """Parse a due value written by :func:`due_to_str`.

    A plain date means an all-day reminder. A datetime without a timezone is
    interpreted in Home Assistant's configured time zone.
    """
    if not value:
        return None
    if "T" not in value and " " not in value:
        return date.fromisoformat(value)
    parsed = dt_util.parse_datetime(value)
    if parsed is None:
        raise ValueError(f"Invalid due value: {value!r}")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt_util.get_default_time_zone())
    return parsed


def is_all_day(due: Due | None) -> bool:
    """Return True if ``due`` is a date without a time of day."""
    return due is not None and not isinstance(due, datetime)


def _dt_from_str(value: str | None) -> datetime | None:
    if not value:
        return None
    parsed = dt_util.parse_datetime(value)
    if parsed is None:
        raise ValueError(f"Invalid datetime: {value!r}")
    return parsed


def _dt_to_str(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


@dataclass(frozen=True, slots=True, kw_only=True)
class LocationTrigger:
    """Remind when a person enters or leaves a zone."""

    zone: str
    event: LocationEvent = LocationEvent.ENTER
    # None means any tracked person.
    person: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {"zone": self.zone, "event": self.event.value, "person": self.person}

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        return cls(
            zone=data["zone"],
            event=LocationEvent(data.get("event", LocationEvent.ENTER)),
            person=data.get("person"),
        )


@dataclass(frozen=True, slots=True, kw_only=True)
class ListSection:
    """A named group of reminders inside a list (schema 1.3)."""

    id: str
    name: str

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {"id": self.id, "name": self.name}

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        return cls(id=data["id"], name=data["name"])


@dataclass(frozen=True, slots=True, kw_only=True)
class ReminderList:
    """A user-defined list of reminders."""

    id: str
    name: str
    color: str
    icon: str
    order: int
    created: datetime
    updated: datetime
    # Sections in display order. Reminders without a section come first.
    sections: tuple[ListSection, ...] = ()

    def get_section(self, section_id: str) -> ListSection | None:
        """Return a section by id."""
        return next((item for item in self.sections if item.id == section_id), None)

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {
            "id": self.id,
            "name": self.name,
            "color": self.color,
            "icon": self.icon,
            "order": self.order,
            "sections": [item.to_dict() for item in self.sections],
            "created": _dt_to_str(self.created),
            "updated": _dt_to_str(self.updated),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        created = _dt_from_str(data.get("created")) or dt_util.utcnow()
        return cls(
            id=data["id"],
            name=data["name"],
            color=data.get("color", DEFAULT_COLOR),
            icon=data.get("icon", DEFAULT_ICON),
            order=int(data.get("order", 0)),
            created=created,
            updated=_dt_from_str(data.get("updated")) or created,
            sections=tuple(
                ListSection.from_dict(item) for item in data.get("sections") or ()
            ),
        )


@dataclass(frozen=True, slots=True, kw_only=True)
class Reminder:
    """A single reminder (or a subtask when ``parent_id`` is set)."""

    id: str
    list_id: str
    title: str
    notes: str = ""
    due: Due | None = None
    priority: Priority = Priority.NONE
    flagged: bool = False
    tags: tuple[str, ...] = ()
    url: str | None = None
    parent_id: str | None = None
    # RFC 5545 RRULE without DTSTART, e.g. "FREQ=WEEKLY;BYDAY=MO". The due
    # value is the start of the series.
    recurrence: str | None = None
    location_trigger: LocationTrigger | None = None
    # Section of the list (top-level reminders only, schema 1.3).
    section_id: str | None = None
    # Extra alert this many minutes before the due time (schema 1.3).
    early_alert: int | None = None
    completed: bool = False
    completed_at: datetime | None = None
    # Alert state (schema 1.2). ``snoozed_until`` overrides the alert time
    # without moving ``due`` (which anchors a recurring series). ``alerted``
    # holds the alert key that was last notified, see ``alert_key``.
    snoozed_until: datetime | None = None
    alerted: str | None = None
    location_alerted: bool = False
    early_alerted: str | None = None
    order: int = 0
    created: datetime = field(default_factory=dt_util.utcnow)
    updated: datetime = field(default_factory=dt_util.utcnow)

    @property
    def all_day(self) -> bool:
        """Return True if the reminder is due on a date without a time."""
        return is_all_day(self.due)

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {
            "id": self.id,
            "list_id": self.list_id,
            "title": self.title,
            "notes": self.notes,
            "due": due_to_str(self.due),
            "all_day": self.all_day,
            "priority": self.priority.value,
            "flagged": self.flagged,
            "tags": list(self.tags),
            "url": self.url,
            "parent_id": self.parent_id,
            "recurrence": self.recurrence,
            "location_trigger": (
                self.location_trigger.to_dict() if self.location_trigger else None
            ),
            "section_id": self.section_id,
            "early_alert": self.early_alert,
            "completed": self.completed,
            "completed_at": _dt_to_str(self.completed_at),
            "snoozed_until": _dt_to_str(self.snoozed_until),
            "alerted": self.alerted,
            "location_alerted": self.location_alerted,
            "early_alerted": self.early_alerted,
            "order": self.order,
            "created": _dt_to_str(self.created),
            "updated": _dt_to_str(self.updated),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict. ``all_day`` is derived from ``due``."""
        created = _dt_from_str(data.get("created")) or dt_util.utcnow()
        trigger = data.get("location_trigger")
        return cls(
            id=data["id"],
            list_id=data["list_id"],
            title=data["title"],
            notes=data.get("notes") or "",
            due=due_from_str(data.get("due")),
            priority=Priority(data.get("priority") or Priority.NONE),
            flagged=bool(data.get("flagged", False)),
            tags=tuple(data.get("tags") or ()),
            url=data.get("url"),
            parent_id=data.get("parent_id"),
            recurrence=data.get("recurrence"),
            location_trigger=LocationTrigger.from_dict(trigger) if trigger else None,
            section_id=data.get("section_id"),
            early_alert=data.get("early_alert"),
            completed=bool(data.get("completed", False)),
            completed_at=_dt_from_str(data.get("completed_at")),
            snoozed_until=_dt_from_str(data.get("snoozed_until")),
            alerted=data.get("alerted"),
            location_alerted=bool(data.get("location_alerted", False)),
            early_alerted=data.get("early_alerted"),
            order=int(data.get("order", 0)),
            created=created,
            updated=_dt_from_str(data.get("updated")) or created,
        )


# Apple Reminders list colors.
LIST_COLORS: dict[str, str] = {
    "red": "#FF383C",
    "orange": "#FF8D28",
    "yellow": "#FFCC00",
    "green": "#34C759",
    "mint": "#00C8B3",
    "teal": "#00C3D0",
    "cyan": "#00C0E8",
    "blue": "#0088FF",
    "indigo": "#6155F5",
    "purple": "#CB30E0",
    "pink": "#FF2D55",
    "brown": "#AC7F5E",
    "gray": "#8E8E93",
}
DEFAULT_COLOR = LIST_COLORS["blue"]
DEFAULT_ICON = "mdi:format-list-bulleted"


DEFAULT_ALL_DAY_TIME = time(9, 0)


def alert_key(reminder: Reminder) -> str | None:
    """Identify the alert a reminder is waiting for.

    The key changes when the due value or the snooze changes, which re-arms
    the alert. It does not depend on the all-day alert time setting, so
    changing that setting never re-sends alerts.
    """
    if reminder.due is None:
        return None
    key = due_to_str(reminder.due) or ""
    if reminder.snoozed_until is not None:
        key += f"|{reminder.snoozed_until.isoformat()}"
    return key


def alert_time(
    reminder: Reminder,
    all_day_time: time = DEFAULT_ALL_DAY_TIME,
    tz: tzinfo | None = None,
) -> datetime | None:
    """Return when a reminder should alert, or None if it has no due value."""
    if reminder.snoozed_until is not None:
        return reminder.snoozed_until
    due = reminder.due
    if due is None:
        return None
    if isinstance(due, datetime):
        return due
    return datetime.combine(
        due, all_day_time, tzinfo=tz or dt_util.get_default_time_zone()
    )


def needs_alert(reminder: Reminder) -> bool:
    """Return True if a time alert is pending (regardless of when)."""
    if reminder.completed:
        return False
    key = alert_key(reminder)
    return key is not None and key != reminder.alerted


def early_alert_key(reminder: Reminder) -> str | None:
    """Identify the early alert; changes with the due value or the offset."""
    if reminder.due is None or not reminder.early_alert:
        return None
    return f"{due_to_str(reminder.due)}|-{reminder.early_alert}"


def early_alert_time(
    reminder: Reminder,
    all_day_time: time = DEFAULT_ALL_DAY_TIME,
    tz: tzinfo | None = None,
) -> datetime | None:
    """Return when the early alert fires (ignores snoozing)."""
    if reminder.due is None or not reminder.early_alert:
        return None
    base = alert_time(replace(reminder, snoozed_until=None), all_day_time, tz)
    assert base is not None
    return base - timedelta(minutes=reminder.early_alert)


def needs_early_alert(reminder: Reminder) -> bool:
    """Return True if an early alert is pending (regardless of when)."""
    if reminder.completed:
        return False
    key = early_alert_key(reminder)
    return key is not None and key != reminder.early_alerted


@dataclass(frozen=True, slots=True, kw_only=True)
class TemplateItem:
    """A reminder in a list template (schema 1.4)."""

    title: str
    notes: str = ""
    priority: Priority = Priority.NONE
    flagged: bool = False
    tags: tuple[str, ...] = ()
    # Name of the template section the item belongs to, if any.
    section: str | None = None
    subtasks: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {
            "title": self.title,
            "notes": self.notes,
            "priority": self.priority.value,
            "flagged": self.flagged,
            "tags": list(self.tags),
            "section": self.section,
            "subtasks": list(self.subtasks),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        return cls(
            title=data["title"],
            notes=data.get("notes") or "",
            priority=Priority(data.get("priority", Priority.NONE)),
            flagged=bool(data.get("flagged", False)),
            tags=tuple(data.get("tags") or ()),
            section=data.get("section"),
            subtasks=tuple(data.get("subtasks") or ()),
        )


@dataclass(frozen=True, slots=True, kw_only=True)
class ListTemplate:
    """A reusable list: sections and reminders without dates (schema 1.4)."""

    id: str
    name: str
    color: str = DEFAULT_COLOR
    icon: str = DEFAULT_ICON
    sections: tuple[str, ...] = ()
    items: tuple[TemplateItem, ...] = ()
    created: datetime = field(default_factory=dt_util.utcnow)

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {
            "id": self.id,
            "name": self.name,
            "color": self.color,
            "icon": self.icon,
            "sections": list(self.sections),
            "items": [item.to_dict() for item in self.items],
            "created": _dt_to_str(self.created),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        return cls(
            id=data["id"],
            name=data["name"],
            color=data.get("color", DEFAULT_COLOR),
            icon=data.get("icon", DEFAULT_ICON),
            sections=tuple(data.get("sections") or ()),
            items=tuple(TemplateItem.from_dict(i) for i in data.get("items") or ()),
            created=_dt_from_str(data.get("created")) or dt_util.utcnow(),
        )


class FilterDue(StrEnum):
    """Due-date condition of a saved filter."""

    ANY = "any"
    OVERDUE = "overdue"
    TODAY = "today"  # today and earlier, as the smart list
    WEEK = "week"  # within the next 7 days (and overdue)
    NONE = "none"  # no due date


@dataclass(frozen=True, slots=True, kw_only=True)
class FilterQuery:
    """Conditions of a saved filter; all given conditions must match."""

    # Any of these lists; empty means all lists.
    list_ids: tuple[str, ...] = ()
    # Reminders that have all of these tags.
    tags: tuple[str, ...] = ()
    due: FilterDue = FilterDue.ANY
    flagged: bool | None = None
    # At least this priority.
    min_priority: Priority = Priority.NONE

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {
            "list_ids": list(self.list_ids),
            "tags": list(self.tags),
            "due": self.due.value,
            "flagged": self.flagged,
            "min_priority": self.min_priority.value,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        return cls(
            list_ids=tuple(data.get("list_ids") or ()),
            tags=tuple(data.get("tags") or ()),
            due=FilterDue(data.get("due", FilterDue.ANY)),
            flagged=data.get("flagged"),
            min_priority=Priority(data.get("min_priority", Priority.NONE)),
        )


@dataclass(frozen=True, slots=True, kw_only=True)
class SavedFilter:
    """A user-defined smart list (schema 1.4). Evaluated by the card."""

    id: str
    name: str
    color: str = DEFAULT_COLOR
    icon: str = DEFAULT_ICON
    query: FilterQuery = field(default_factory=FilterQuery)
    order: int = 0

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a dict."""
        return {
            "id": self.id,
            "name": self.name,
            "color": self.color,
            "icon": self.icon,
            "query": self.query.to_dict(),
            "order": self.order,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Self:
        """Deserialize from a dict."""
        return cls(
            id=data["id"],
            name=data["name"],
            color=data.get("color", DEFAULT_COLOR),
            icon=data.get("icon", DEFAULT_ICON),
            query=FilterQuery.from_dict(data.get("query") or {}),
            order=int(data.get("order", 0)),
        )
