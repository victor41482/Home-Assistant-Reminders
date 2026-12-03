"""The HA Reminders integration."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .alerts import ReminderAlerts
from .const import DOMAIN
from .frontend import async_register_frontend
from .services import async_setup_services
from .store import ReminderStore
from .websocket_api import async_setup_websocket_api

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS: list[Platform] = [Platform.TODO]

type HaRemindersConfigEntry = ConfigEntry[ReminderStore]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register services and WebSocket commands (once, independent of entries)."""
    async_setup_services(hass)
    async_setup_websocket_api(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: HaRemindersConfigEntry) -> bool:
    """Set up HA Reminders from a config entry."""
    store = ReminderStore(hass)
    await store.async_load()
    entry.runtime_data = store
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    alerts = ReminderAlerts(hass, store, dict(entry.options))
    entry.async_on_unload(alerts.async_start())
    await async_register_frontend(hass)
    return True


async def async_unload_entry(
    hass: HomeAssistant, entry: HaRemindersConfigEntry
) -> bool:
    """Unload a config entry and write pending changes."""
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    await entry.runtime_data.async_flush()
    return True


async def async_remove_entry(
    hass: HomeAssistant, entry: HaRemindersConfigEntry
) -> None:
    """Delete all stored reminders when the integration is removed."""
    await ReminderStore(hass).async_remove()
