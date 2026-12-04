"""Sensors: number of reminders today, overdue and flagged.

The counts follow the card's smart lists. They are refreshed on every store
change and at the moments they can change on their own: midnight and the
due time of each timed reminder.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from homeassistant.components.sensor import SensorEntity, SensorEntityDescription
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.util import dt as dt_util

from . import HaRemindersConfigEntry
from .models import Reminder
from .overview import is_flagged, is_overdue, is_today, next_change, sort_key
from .store import ReminderStore

PARALLEL_UPDATES = 0

# Title lists can be long and change often; keep them out of the recorder.
ATTR_REMINDERS = "reminders"


@dataclass(frozen=True, kw_only=True)
class ReminderSensorDescription(SensorEntityDescription):
    """Describes a count sensor."""

    matches: Callable[[Reminder, datetime], bool]


SENSORS: tuple[ReminderSensorDescription, ...] = (
    ReminderSensorDescription(key="today", translation_key="today", matches=is_today),
    ReminderSensorDescription(
        key="overdue", translation_key="overdue", matches=is_overdue
    ),
    ReminderSensorDescription(
        key="flagged", translation_key="flagged", matches=is_flagged
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HaRemindersConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Create the count sensors."""
    async_add_entities(
        ReminderCountSensor(entry, entry.runtime_data, description)
        for description in SENSORS
    )


class ReminderCountSensor(SensorEntity):
    """Number of open reminders matching a smart list."""

    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_native_unit_of_measurement = None
    _unrecorded_attributes = frozenset({ATTR_REMINDERS})
    entity_description: ReminderSensorDescription

    def __init__(
        self,
        entry: HaRemindersConfigEntry,
        store: ReminderStore,
        description: ReminderSensorDescription,
    ) -> None:
        """Initialize the sensor."""
        self.entity_description = description
        self._store = store
        self._attr_unique_id = f"{entry.entry_id}_{description.key}"
        self._cancel_timer: CALLBACK_TYPE | None = None

    async def async_added_to_hass(self) -> None:
        """Follow store changes and time boundaries."""
        self.async_on_remove(self._store.async_add_listener(self._update))
        self.async_on_remove(self._cancel)
        self._update()

    @callback
    def _cancel(self) -> None:
        if self._cancel_timer:
            self._cancel_timer()
            self._cancel_timer = None

    @callback
    def _update(self, _now: datetime | None = None) -> None:
        now = dt_util.now()
        lists = {item.id: item.name for item in self._store.lists()}
        matching = sorted(
            (
                r
                for r in self._store.reminders()
                if self.entity_description.matches(r, now)
            ),
            key=sort_key,
        )
        self._attr_native_value = len(matching)
        self._attr_extra_state_attributes = {
            ATTR_REMINDERS: [_summary(r, lists) for r in matching]
        }
        self.async_write_ha_state()
        self._cancel()
        self._cancel_timer = async_track_point_in_utc_time(
            self.hass, self._update, dt_util.as_utc(next_change(self._store, now))
        )


def _summary(reminder: Reminder, lists: dict[str, str]) -> dict[str, Any]:
    return {
        "id": reminder.id,
        "title": reminder.title,
        "list": lists.get(reminder.list_id),
        "due": reminder.to_dict()["due"],
        "flagged": reminder.flagged,
    }
