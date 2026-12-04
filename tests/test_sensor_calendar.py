from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
)

from custom_components.ha_reminders.const import DOMAIN
from custom_components.ha_reminders.store import ReminderStore


def local(*args: int) -> datetime:
    return datetime(*args, tzinfo=dt_util.get_default_time_zone())


@pytest.fixture
async def store(
    hass: HomeAssistant, hass_storage: dict[str, Any], freezer: FrozenDateTimeFactory
) -> ReminderStore:
    hass.config.language = "da"
    await hass.config.async_set_time_zone("Europe/Copenhagen")
    freezer.move_to(local(2027, 1, 4, 10, 0))
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


async def _advance(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, to: datetime
) -> None:
    freezer.move_to(to)
    async_fire_time_changed(hass, to)
    await hass.async_block_till_done()


def _count(hass: HomeAssistant, key: str) -> int:
    entity_id = {
        "today": "sensor.i_dag",
        "overdue": "sensor.forfaldne",
        "flagged": "sensor.markeret",
    }[key]
    return int(hass.states.get(entity_id).state)


async def test_count_sensors(
    hass: HomeAssistant, store: ReminderStore, freezer: FrozenDateTimeFactory
) -> None:
    inbox = store.lists()[0].id
    assert [_count(hass, k) for k in ("today", "overdue", "flagged")] == [0, 0, 0]

    store.async_create_reminder(inbox, "Gammel", due=date(2027, 1, 3))
    store.async_create_reminder(inbox, "Kl 12", due=local(2027, 1, 4, 12, 0))
    store.async_create_reminder(inbox, "I morgen", due=date(2027, 1, 5), flagged=True)
    await hass.async_block_till_done()
    assert [_count(hass, k) for k in ("today", "overdue", "flagged")] == [2, 1, 1]
    state = hass.states.get("sensor.i_dag")
    assert [r["title"] for r in state.attributes["reminders"]] == ["Gammel", "Kl 12"]

    # The timed reminder becomes overdue at 12:00 without any store change.
    await _advance(hass, freezer, local(2027, 1, 4, 12, 0, 1))
    assert _count(hass, "overdue") == 2

    # At midnight "I morgen" becomes today.
    await _advance(hass, freezer, local(2027, 1, 5, 0, 0, 1))
    assert _count(hass, "today") == 3
    assert _count(hass, "overdue") == 2


async def test_calendar_events(hass: HomeAssistant, store: ReminderStore) -> None:
    inbox, groceries = (item.id for item in store.lists())
    store.async_create_reminder(
        inbox, "Medicin", due=local(2027, 1, 4, 8, 0), recurrence="FREQ=DAILY;COUNT=3"
    )
    store.async_create_reminder(inbox, "Fødselsdag", due=date(2027, 1, 6), notes="Gave")
    store.async_create_reminder(inbox, "Uden dato")
    done = store.async_create_reminder(inbox, "Færdig", due=date(2027, 1, 5))
    store.async_set_completed(done.id)
    store.async_create_reminder(groceries, "Mælk", due=date(2027, 1, 5))
    await hass.async_block_till_done()

    entity = hass.data["entity_components"]["calendar"].get_entity(
        "calendar.pamindelser"
    )
    events = await entity.async_get_events(
        hass, local(2027, 1, 1, 0, 0), local(2027, 1, 31, 0, 0)
    )
    assert [(e.summary, e.start) for e in events] == [
        ("Medicin", local(2027, 1, 4, 8, 0)),
        ("Medicin", local(2027, 1, 5, 8, 0)),
        ("Fødselsdag", date(2027, 1, 6)),
        ("Medicin", local(2027, 1, 6, 8, 0)),
    ]
    assert events[0].end - events[0].start == timedelta(minutes=30)
    assert events[2].description == "Gave"

    # Next event: today's Medicin at 08:00 already passed (10:00), so tomorrow's.
    state = hass.states.get("calendar.pamindelser")
    assert state.attributes["message"] == "Medicin"
    assert state.attributes["start_time"] == "2027-01-05 08:00:00"
    assert hass.states.get("calendar.indkob").attributes["all_day"]


async def test_calendar_follows_lists(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    new = store.async_create_list("Arbejde")
    await hass.async_block_till_done()
    assert hass.states.get("calendar.arbejde") is not None
    store.async_delete_list(new.id)
    await hass.async_block_till_done()
    assert hass.states.get("calendar.arbejde") is None


async def test_add_text_entities(
    hass: HomeAssistant, store: ReminderStore, freezer: FrozenDateTimeFactory
) -> None:
    """Typing into "Tilføj til Indkøb" adds a reminder and clears the field."""
    groceries = store.lists()[1].id
    state = hass.states.get("text.tilfoj_til_indkob")
    assert state is not None
    assert state.state == ""
    assert state.attributes["friendly_name"] == "Tilføj til Indkøb"

    await hass.services.async_call(
        "text",
        "set_value",
        {"entity_id": "text.tilfoj_til_indkob", "value": "  Mælk i morgen kl 8 "},
        blocking=True,
    )
    added = store.reminders(groceries)[-1]
    assert added.title == "Mælk"
    assert added.due == local(2027, 1, 5, 8, 0)
    # The added title is shown for a moment, then the field is empty again.
    assert hass.states.get("text.tilfoj_til_indkob").state == "Mælk"
    await _advance(hass, freezer, dt_util.now() + timedelta(seconds=2))
    assert hass.states.get("text.tilfoj_til_indkob").state == ""

    # Empty text does nothing.
    count = len(store.reminders(groceries))
    await hass.services.async_call(
        "text",
        "set_value",
        {"entity_id": "text.tilfoj_til_indkob", "value": "   "},
        blocking=True,
    )
    assert len(store.reminders(groceries)) == count

    # Renaming the list renames the field; deleting the list removes it.
    store.async_update_list(groceries, name="Supermarked")
    await hass.async_block_till_done()
    state = hass.states.get("text.tilfoj_til_indkob")
    assert state.attributes["friendly_name"] == "Tilføj til Supermarked"
    store.async_delete_list(groceries)
    await hass.async_block_till_done()
    assert hass.states.get("text.tilfoj_til_indkob") is None
