"""Calendar platform: one calendar per list with its dated reminders.

Open reminders with a due value appear as events: all-day reminders as
all-day events, timed reminders as short events at their due time.
Recurring reminders are expanded into their future occurrences, so a daily
reminder shows up every day in the calendar, while only the current
occurrence exists as a reminder.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import dt as dt_util

from . import HaRemindersConfigEntry
from .const import DOMAIN
from .models import Due, Reminder
from .recurrence import next_occurrence
from .store import ReminderStore

PARALLEL_UPDATES = 0

# Length of the event shown for a timed reminder.
EVENT_DURATION = timedelta(minutes=30)
# Safety limit for expanding a recurring reminder in one query.
MAX_OCCURRENCES = 400


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HaRemindersConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Create a calendar per list and keep them in sync with the store."""
    store = entry.runtime_data
    known: set[str] = set()

    @callback
    def _sync_lists() -> None:
        current = {item.id for item in store.lists()}
        if added := current - known:
            known.update(added)
            async_add_entities(
                ReminderCalendarEntity(entry, store, list_id) for list_id in added
            )
        if removed := known - current:
            known.difference_update(removed)
            registry = er.async_get(hass)
            for list_id in removed:
                if entity_id := registry.async_get_entity_id(
                    "calendar", DOMAIN, _unique_id(entry, list_id)
                ):
                    registry.async_remove(entity_id)

    _sync_lists()
    entry.async_on_unload(store.async_add_listener(_sync_lists))


def _unique_id(entry: HaRemindersConfigEntry, list_id: str) -> str:
    return f"{entry.entry_id}_{list_id}_calendar"


def _event(reminder: Reminder, due: Due, uid: str) -> CalendarEvent:
    if isinstance(due, datetime):
        start: date | datetime = dt_util.as_local(due)
        end: date | datetime = start + EVENT_DURATION
    else:
        start, end = due, due + timedelta(days=1)
    return CalendarEvent(
        start=start,
        end=end,
        summary=reminder.title,
        description=reminder.notes or None,
        uid=uid,
        location=reminder.location_trigger.zone if reminder.location_trigger else None,
    )


def occurrences(
    reminder: Reminder, start: datetime, end: datetime, limit: int = MAX_OCCURRENCES
) -> list[CalendarEvent]:
    """Events of a reminder (and its future repeats) overlapping [start, end)."""
    if reminder.completed or reminder.due is None:
        return []
    events: list[CalendarEvent] = []
    due: Due | None = reminder.due
    rule = reminder.recurrence
    index = 0
    while due is not None and index < MAX_OCCURRENCES:
        uid = reminder.id if index == 0 else f"{reminder.id}-{due.isoformat()}"
        event = _event(reminder, due, uid)
        if event.start_datetime_local >= end:
            break
        if event.end_datetime_local > start:
            events.append(event)
            if len(events) >= limit:
                break
        if not rule:
            break
        following = next_occurrence(rule, due)
        if following is None:
            break
        due, rule = following
        index += 1
    return events


class ReminderCalendarEntity(CalendarEntity):
    """The dated reminders of one list."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(
        self, entry: HaRemindersConfigEntry, store: ReminderStore, list_id: str
    ) -> None:
        """Initialize the entity."""
        self._store = store
        self._list_id = list_id
        self._attr_unique_id = _unique_id(entry, list_id)
        self._attr_name = store.get_list(list_id).name

    @property
    def event(self) -> CalendarEvent | None:
        """Return the current or next upcoming event."""
        now = dt_util.now()
        upcoming = [
            event
            for reminder in self._reminders()
            for event in occurrences(reminder, now, now + timedelta(days=366), limit=1)
        ]
        return min(upcoming, key=lambda e: e.start_datetime_local, default=None)

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        """Return events in a time range."""
        events = [
            event
            for reminder in self._reminders()
            for event in occurrences(reminder, start_date, end_date)
        ]
        return sorted(events, key=lambda e: e.start_datetime_local)

    def _reminders(self) -> list[Reminder]:
        return self._store.reminders(self._list_id)

    async def async_added_to_hass(self) -> None:
        """Follow store changes."""
        await super().async_added_to_hass()
        self.async_on_remove(self._store.async_add_listener(self._handle_change))

    @callback
    def _handle_change(self) -> None:
        if self._list_id not in {item.id for item in self._store.lists()}:
            return  # The list was deleted; the platform removes this entity.
        self._attr_name = self._store.get_list(self._list_id).name
        self.async_write_ha_state()
