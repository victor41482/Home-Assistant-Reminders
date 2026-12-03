from __future__ import annotations

from datetime import date, datetime
from typing import Any

from homeassistant.components.todo import DOMAIN as TODO_DOMAIN
from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_reminders.store import ReminderStore

INBOX = "todo.pamindelser"
GROCERIES = "todo.indkob"


async def _items(hass: HomeAssistant, entity_id: str) -> list[dict[str, Any]]:
    result = await hass.services.async_call(
        TODO_DOMAIN,
        "get_items",
        {"status": ["needs_action", "completed"]},
        target={ATTR_ENTITY_ID: entity_id},
        blocking=True,
        return_response=True,
    )
    return result[entity_id]["items"]


async def _call(hass: HomeAssistant, service: str, entity_id: str, **data: Any) -> None:
    await hass.services.async_call(
        TODO_DOMAIN, service, data, target={ATTR_ENTITY_ID: entity_id}, blocking=True
    )
    await hass.async_block_till_done()


@pytest.mark.usefixtures("entry")
async def test_entities_per_list(hass: HomeAssistant) -> None:
    inbox = hass.states.get(INBOX)
    assert inbox is not None
    assert inbox.state == "0"
    assert inbox.attributes["friendly_name"] == "Påmindelser"
    assert inbox.attributes["color"] == "#007AFF"
    assert hass.states.get(GROCERIES) is not None


async def test_lists_added_renamed_and_removed(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    work = store.async_create_list("Arbejde")
    await hass.async_block_till_done()
    assert hass.states.get("todo.arbejde") is not None

    store.async_update_list(work.id, name="Job", icon="mdi:briefcase")
    await hass.async_block_till_done()
    state = hass.states.get("todo.arbejde")
    assert state is not None
    assert state.attributes["friendly_name"] == "Job"
    assert state.attributes["icon"] == "mdi:briefcase"

    store.async_delete_list(work.id)
    await hass.async_block_till_done()
    assert hass.states.get("todo.arbejde") is None
    assert er.async_get(hass).async_get("todo.arbejde") is None


async def test_items_reflect_store(hass: HomeAssistant, store: ReminderStore) -> None:
    inbox = store.lists()[0].id
    tz = dt_util.get_default_time_zone()
    parent = store.async_create_reminder(
        inbox, "Pak", notes="Til ferien", due=datetime(2027, 7, 1, 8, 0, tzinfo=tz)
    )
    store.async_create_reminder(inbox, "Tandbørste", parent_id=parent.id)
    done = store.async_create_reminder(inbox, "Færdig", due=date(2027, 1, 1))
    store.async_set_completed(done.id)
    await hass.async_block_till_done()

    assert hass.states.get(INBOX).state == "1"
    items = await _items(hass, INBOX)
    # Subtasks are not exposed as to-do items.
    assert [item["summary"] for item in items] == ["Pak", "Færdig"]
    assert items[0]["description"] == "Til ferien"
    assert items[0]["due"] == "2027-07-01T08:00:00+02:00"
    assert items[0]["status"] == "needs_action"
    assert items[1]["due"] == "2027-01-01"
    assert items[1]["status"] == "completed"


async def test_add_update_delete_via_todo(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    await _call(
        hass,
        "add_item",
        GROCERIES,
        item="Mælk",
        due_date="2027-01-05",
        description="1 l",
    )
    (reminder,) = store.reminders(store.lists()[1].id)
    assert reminder.title == "Mælk"
    assert reminder.due == date(2027, 1, 5)
    assert reminder.notes == "1 l"

    await _call(
        hass,
        "update_item",
        GROCERIES,
        item="Mælk",
        rename="Letmælk",
        due_datetime="2027-01-05 17:30:00",
    )
    updated = store.get_reminder(reminder.id)
    assert updated.title == "Letmælk"
    assert updated.due == datetime(
        2027, 1, 5, 17, 30, tzinfo=dt_util.get_default_time_zone()
    )
    assert updated.notes == "1 l"

    await _call(hass, "update_item", GROCERIES, item="Letmælk", description=None)
    assert store.get_reminder(reminder.id).notes == ""

    await _call(hass, "update_item", GROCERIES, item="Letmælk", status="completed")
    assert store.get_reminder(reminder.id).completed
    await _call(hass, "update_item", GROCERIES, item="Letmælk", status="needs_action")
    assert not store.get_reminder(reminder.id).completed

    await _call(hass, "remove_item", GROCERIES, item=["Letmælk"])
    assert store.reminders(store.lists()[1].id) == []


async def test_completing_recurring_via_todo(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    inbox = store.lists()[0].id
    reminder = store.async_create_reminder(
        inbox, "Vand planter", due=date(2027, 1, 4), recurrence="FREQ=WEEKLY"
    )
    await hass.async_block_till_done()
    await _call(hass, "update_item", INBOX, item=reminder.id, status="completed")

    items = await _items(hass, INBOX)
    assert [(i["summary"], i["status"], i["due"]) for i in items] == [
        ("Vand planter", "completed", "2027-01-04"),
        ("Vand planter", "needs_action", "2027-01-11"),
    ]


async def test_clearing_due_on_recurring_clears_recurrence(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    inbox = store.lists()[0].id
    reminder = store.async_create_reminder(
        inbox, "Vand planter", due=date(2027, 1, 4), recurrence="FREQ=WEEKLY"
    )
    await hass.async_block_till_done()
    await _call(hass, "update_item", INBOX, item=reminder.id, due_date=None)
    updated = store.get_reminder(reminder.id)
    assert updated.due is None
    assert updated.recurrence is None


async def test_move_via_websocket(
    hass: HomeAssistant, store: ReminderStore, hass_ws_client: Any
) -> None:
    inbox = store.lists()[0].id
    a, b, c = (store.async_create_reminder(inbox, t) for t in "ABC")
    await hass.async_block_till_done()

    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {
            "type": "todo/item/move",
            "entity_id": INBOX,
            "uid": c.id,
            "previous_uid": a.id,
        }
    )
    assert (await client.receive_json())["success"]
    assert [r.title for r in store.reminders(inbox)] == ["A", "C", "B"]

    await client.send_json_auto_id(
        {"type": "todo/item/move", "entity_id": INBOX, "uid": b.id}
    )
    assert (await client.receive_json())["success"]
    assert [r.title for r in store.reminders(inbox)] == ["B", "A", "C"]


@pytest.mark.usefixtures("store")
async def test_unknown_item_is_rejected(hass: HomeAssistant) -> None:
    with pytest.raises(ServiceValidationError):
        await _call(hass, "update_item", INBOX, item="findes ikke", rename="x")


async def test_entities_unload_with_entry(
    hass: HomeAssistant, entry: MockConfigEntry
) -> None:
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get(INBOX).state == "unavailable"
