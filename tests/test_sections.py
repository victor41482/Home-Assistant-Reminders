"""Schema 1.3: list sections and early alerts in the store and WS API."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest

from custom_components.ha_reminders.models import early_alert_key, needs_early_alert
from custom_components.ha_reminders.store import (
    STORAGE_KEY,
    ReminderStore,
    ReminderValidationError,
)


@pytest.fixture
async def store(hass: HomeAssistant, hass_storage: dict[str, Any]) -> ReminderStore:
    hass.config.language = "da"
    store = ReminderStore(hass)
    await store.async_load()
    return store


async def test_section_crud(store: ReminderStore) -> None:
    inbox = store.lists()[0].id
    produce = store.async_create_section(inbox, "Frugt")
    dairy = store.async_create_section(inbox, "Mejeri")
    first = store.async_create_section(inbox, "Først", previous_id=None)
    assert [s.name for s in store.get_list(inbox).sections] == [
        "Først",
        "Frugt",
        "Mejeri",
    ]

    store.async_update_section(inbox, produce.id, name="Grønt")
    store.async_move_section(inbox, first.id, dairy.id)
    assert [s.name for s in store.get_list(inbox).sections] == [
        "Grønt",
        "Mejeri",
        "Først",
    ]

    apple = store.async_create_reminder(inbox, "Æbler", section_id=produce.id)
    milk = store.async_create_reminder(inbox, "Mælk")
    store.async_update_reminder(milk.id, section_id=dairy.id)
    assert store.get_reminder(milk.id).section_id == dairy.id

    store.async_delete_section(inbox, produce.id)
    assert store.get_reminder(apple.id).section_id is None
    assert [s.name for s in store.get_list(inbox).sections] == ["Mejeri", "Først"]


async def test_section_rules(store: ReminderStore) -> None:
    inbox, groceries = (item.id for item in store.lists())
    section = store.async_create_section(inbox, "A")
    parent = store.async_create_reminder(inbox, "P", section_id=section.id)

    with pytest.raises(ReminderValidationError) as err:
        store.async_create_reminder(inbox, "X", section_id="missing")
    assert err.value.translation_key == "section_not_found"
    with pytest.raises(ReminderValidationError) as err:
        store.async_create_reminder(groceries, "X", section_id=section.id)
    assert err.value.translation_key == "section_not_found"
    with pytest.raises(ReminderValidationError) as err:
        store.async_create_reminder(
            inbox, "X", parent_id=parent.id, section_id=section.id
        )
    assert err.value.translation_key == "subtask_section"

    # Moving within the list keeps the section, to another list drops it.
    store.async_move_reminder(parent.id, previous_id=None)
    assert store.get_reminder(parent.id).section_id == section.id
    store.async_move_reminder(parent.id, list_id=groceries)
    assert store.get_reminder(parent.id).section_id is None
    other = store.async_create_section(groceries, "B")
    store.async_move_reminder(parent.id, section_id=other.id)
    assert store.get_reminder(parent.id).section_id == other.id


async def test_sections_persist(
    hass: HomeAssistant, hass_storage: dict[str, Any], store: ReminderStore
) -> None:
    inbox = store.lists()[0].id
    section = store.async_create_section(inbox, "A")
    store.async_create_reminder(inbox, "R", section_id=section.id, early_alert=15)
    await store.async_flush()
    assert hass_storage[STORAGE_KEY]["minor_version"] == 3

    reloaded = ReminderStore(hass)
    await reloaded.async_load()
    assert reloaded.get_list(inbox).sections == (section,)
    (reminder,) = reloaded.reminders()
    assert reminder.section_id == section.id
    assert reminder.early_alert == 15


async def test_upgrade_from_1_2(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": 1,
        "minor_version": 2,
        "key": STORAGE_KEY,
        "data": {
            "lists": [{"id": "l1", "name": "Liste"}],
            "reminders": [{"id": "r1", "list_id": "l1", "title": "R"}],
        },
    }
    store = ReminderStore(hass)
    await store.async_load()
    assert store.get_list("l1").sections == ()
    reminder = store.get_reminder("r1")
    assert reminder.section_id is None
    assert reminder.early_alert is None


async def test_early_alert_validation_and_past(store: ReminderStore) -> None:
    inbox = store.lists()[0].id
    with pytest.raises(ReminderValidationError) as err:
        store.async_create_reminder(inbox, "X", early_alert=-5)
    assert err.value.translation_key == "invalid_early_alert"
    assert store.async_create_reminder(inbox, "Y", early_alert=0).early_alert is None

    # An early alert whose time already passed is treated as sent.
    soon = dt_util.now().replace(microsecond=0) + timedelta(minutes=10)
    reminder = store.async_create_reminder(inbox, "Z", due=soon, early_alert=30)
    assert reminder.early_alerted == early_alert_key(reminder)
    assert reminder.alerted is None
    later = store.async_update_reminder(reminder.id, due=soon + timedelta(hours=2))
    assert needs_early_alert(later)
