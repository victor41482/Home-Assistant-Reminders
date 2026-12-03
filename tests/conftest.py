"""Shared fixtures for HA Reminders tests."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_reminders.const import DOMAIN
from custom_components.ha_reminders.store import ReminderStore


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: None) -> None:
    """Allow loading custom integrations in every test."""


@pytest.fixture
async def entry(hass: HomeAssistant, hass_storage: dict[str, Any]) -> MockConfigEntry:
    """Set up the integration (Danish default lists) and return its entry."""
    hass.config.language = "da"
    await hass.config.async_set_time_zone("Europe/Copenhagen")
    entry = MockConfigEntry(domain=DOMAIN, title="HA Reminders")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


@pytest.fixture
def store(entry: MockConfigEntry) -> ReminderStore:
    """Return the store of the loaded entry."""
    return entry.runtime_data
