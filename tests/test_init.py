from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_reminders.const import DOMAIN
from custom_components.ha_reminders.store import STORAGE_KEY, ReminderStore


async def test_setup_unload_and_remove(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass.config.language = "da"
    entry = MockConfigEntry(domain=DOMAIN, title="HA Reminders")
    entry.add_to_hass(hass)

    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED

    store: ReminderStore = entry.runtime_data
    assert [item.name for item in store.lists()] == ["Påmindelser", "Indkøb"]
    store.async_create_reminder(store.lists()[0].id, "Køb mælk")

    # Unloading writes pending changes immediately.
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.NOT_LOADED
    assert hass_storage[STORAGE_KEY]["data"]["reminders"][0]["title"] == "Køb mælk"

    # Data survives a reload.
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert [r.title for r in entry.runtime_data.reminders()] == ["Køb mælk"]

    # Removing the integration deletes the stored data.
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert STORAGE_KEY not in hass_storage
