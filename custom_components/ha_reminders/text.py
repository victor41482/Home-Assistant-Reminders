"""Text platform: an "Add to <list>" field per list.

Writing a value creates a reminder in that list and clears the field again,
so the entity works as a quick-add shortcut in any dashboard card, in the
companion app's widgets and in automations (``text.set_value``).

Date and time words are understood as in Assist: "Mælk i morgen kl 8"
becomes "Mælk", due tomorrow at 08:00.
"""

from __future__ import annotations

from contextlib import suppress

from homeassistant.components.text import TextEntity, TextMode
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from . import HaRemindersConfigEntry
from .const import DOMAIN
from .parse_da import parse_reminder
from .store import ReminderStore

PARALLEL_UPDATES = 0

MAX_LENGTH = 255
# The added text is shown briefly, then the field empties. The state must
# change, or Home Assistant's text field keeps the typed text.
CLEAR_AFTER = 1.0


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HaRemindersConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Create an add field per list and keep them in sync with the store."""
    store = entry.runtime_data
    known: set[str] = set()

    @callback
    def _sync_lists() -> None:
        current = {item.id for item in store.lists()}
        if added := current - known:
            known.update(added)
            async_add_entities(
                ReminderAddTextEntity(entry, store, list_id) for list_id in added
            )
        if removed := known - current:
            known.difference_update(removed)
            registry = er.async_get(hass)
            for list_id in removed:
                if entity_id := registry.async_get_entity_id(
                    "text", DOMAIN, _unique_id(entry, list_id)
                ):
                    registry.async_remove(entity_id)

    _sync_lists()
    entry.async_on_unload(store.async_add_listener(_sync_lists))


def _unique_id(entry: HaRemindersConfigEntry, list_id: str) -> str:
    return f"{entry.entry_id}_{list_id}_add"


class ReminderAddTextEntity(TextEntity):
    """Type a reminder; it is added to the list and the field clears."""

    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_translation_key = "add"
    _attr_mode = TextMode.TEXT
    _attr_native_min = 0
    _attr_native_max = MAX_LENGTH
    _attr_native_value = ""

    def __init__(
        self, entry: HaRemindersConfigEntry, store: ReminderStore, list_id: str
    ) -> None:
        """Initialize the entity."""
        self._store = store
        self._list_id = list_id
        self._clear: CALLBACK_TYPE | None = None
        self._attr_unique_id = _unique_id(entry, list_id)
        self._refresh()

    @callback
    def _refresh(self) -> None:
        reminder_list = self._store.get_list(self._list_id)
        self._attr_translation_placeholders = {"list": reminder_list.name}
        self._attr_extra_state_attributes = {"list_id": reminder_list.id}

    async def async_added_to_hass(self) -> None:
        """Follow renames of the list."""
        await super().async_added_to_hass()

        @callback
        def _changed() -> None:
            if self._list_id not in {item.id for item in self._store.lists()}:
                return
            name = self._store.get_list(self._list_id).name
            if name != (self._attr_translation_placeholders or {}).get("list"):
                self._refresh()
                # The translated name is cached; recompute it with the new
                # list name.
                with suppress(AttributeError):
                    del self.name
                self.async_write_ha_state()

        self.async_on_remove(self._store.async_add_listener(_changed))

    async def async_set_value(self, value: str) -> None:
        """Add a reminder with the typed text; the field stays empty."""
        text = value.strip()
        if not text:
            return
        parsed = parse_reminder(text, dt_util.now())
        title = parsed.title or text
        self._store.async_create_reminder(self._list_id, title, due=parsed.due)
        self._attr_native_value = title
        self.async_write_ha_state()
        if self._clear:
            self._clear()
        self._clear = async_call_later(self.hass, CLEAR_AFTER, self._async_clear)

    @callback
    def _async_clear(self, _now: object) -> None:
        self._clear = None
        self._attr_native_value = ""
        self.async_write_ha_state()

    async def async_will_remove_from_hass(self) -> None:
        """Cancel a pending clear."""
        if self._clear:
            self._clear()
            self._clear = None
