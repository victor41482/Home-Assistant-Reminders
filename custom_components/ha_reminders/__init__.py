"""The HA Reminders integration."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .frontend import async_register_frontend
from .store import ReminderStore

type HaRemindersConfigEntry = ConfigEntry[ReminderStore]


async def async_setup_entry(hass: HomeAssistant, entry: HaRemindersConfigEntry) -> bool:
    """Set up HA Reminders from a config entry."""
    store = ReminderStore(hass)
    await store.async_load()
    entry.runtime_data = store
    await async_register_frontend(hass)
    return True


async def async_unload_entry(
    hass: HomeAssistant, entry: HaRemindersConfigEntry
) -> bool:
    """Unload a config entry and write pending changes."""
    await entry.runtime_data.async_flush()
    return True


async def async_remove_entry(
    hass: HomeAssistant, entry: HaRemindersConfigEntry
) -> None:
    """Delete all stored reminders when the integration is removed."""
    await ReminderStore(hass).async_remove()
