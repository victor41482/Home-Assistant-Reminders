from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
import pytest

from custom_components.ha_reminders.store import ReminderStore


@pytest.fixture
async def client(hass: HomeAssistant, store: ReminderStore, hass_ws_client: Any) -> Any:
    return await hass_ws_client(hass)


async def _cmd(client: Any, type_: str, **data: Any) -> dict[str, Any]:
    await client.send_json_auto_id({"type": f"ha_reminders/{type_}", **data})
    return await client.receive_json()


async def test_data(client: Any, store: ReminderStore) -> None:
    store.async_create_reminder(store.lists()[0].id, "A")
    msg = await _cmd(client, "data")
    assert msg["success"]
    assert [item["name"] for item in msg["result"]["lists"]] == [
        "Påmindelser",
        "Indkøb",
    ]
    assert [item["title"] for item in msg["result"]["reminders"]] == ["A"]


async def test_subscribe_pushes_changes(
    hass: HomeAssistant, client: Any, store: ReminderStore
) -> None:
    msg = await _cmd(client, "subscribe")
    assert msg["success"]
    first = await client.receive_json()
    assert first["type"] == "event"
    assert first["event"]["reminders"] == []

    store.async_create_reminder(store.lists()[0].id, "Ny")
    event = await client.receive_json()
    assert [item["title"] for item in event["event"]["reminders"]] == ["Ny"]

    # Unsubscribing stops the updates.
    await client.send_json_auto_id(
        {"type": "unsubscribe_events", "subscription": msg["id"]}
    )
    assert (await client.receive_json())["success"]
    store.async_create_reminder(store.lists()[0].id, "Stille")
    assert (await _cmd(client, "data"))["type"] == "result"


async def test_list_commands(client: Any, store: ReminderStore) -> None:
    msg = await _cmd(client, "list/create", name="Arbejde", color="green")
    assert msg["success"]
    list_id = msg["result"]["id"]
    assert msg["result"]["color"] == "#34C759"

    msg = await _cmd(
        client, "list/update", list_id=list_id, name="Job", icon="mdi:briefcase"
    )
    assert msg["result"]["name"] == "Job"

    msg = await _cmd(client, "list/move", list_id=list_id, previous_id=None)
    assert msg["success"]
    assert store.lists()[0].id == list_id

    msg = await _cmd(client, "list/delete", list_id=list_id)
    assert msg["success"]
    assert len(store.lists()) == 2


async def test_reminder_commands(client: Any, store: ReminderStore) -> None:
    inbox, groceries = (item.id for item in store.lists())
    msg = await _cmd(
        client,
        "reminder/create",
        list_id=inbox,
        title="Tandlæge",
        due="2027-02-01T09:30:00",
        priority="medium",
        tags=["sundhed"],
        location_trigger={"zone": "zone.home", "event": "leave"},
    )
    assert msg["success"], msg
    reminder = msg["result"]
    assert reminder["due"] == "2027-02-01T09:30:00+01:00"
    assert reminder["location_trigger"] == {
        "zone": "zone.home",
        "event": "leave",
        "person": None,
    }

    sub = await _cmd(
        client, "reminder/create", list_id=inbox, title="Kort", parent_id=reminder["id"]
    )
    assert sub["result"]["parent_id"] == reminder["id"]

    msg = await _cmd(
        client,
        "reminder/update",
        reminder_id=reminder["id"],
        due="2027-02-02",
        recurrence="FREQ=MONTHLY",
        notes=None,
        flagged=True,
    )
    assert msg["success"], msg
    assert msg["result"]["all_day"] is True
    assert msg["result"]["recurrence"] == "FREQ=MONTHLY"
    assert msg["result"]["flagged"] is True

    msg = await _cmd(
        client, "reminder/update", reminder_id=reminder["id"], location_trigger=None
    )
    assert msg["result"]["location_trigger"] is None

    msg = await _cmd(client, "reminder/complete", reminder_id=reminder["id"])
    assert msg["result"]["reminder"]["completed"] is True
    assert msg["result"]["next"]["due"] == "2027-03-02"

    msg = await _cmd(
        client,
        "reminder/move",
        reminder_id=msg["result"]["next"]["id"],
        list_id=groceries,
    )
    assert msg["result"]["list_id"] == groceries

    msg = await _cmd(client, "reminder/delete", reminder_id=reminder["id"])
    assert msg["success"]
    assert [r.title for r in store.reminders(inbox)] == []


async def test_errors_are_translated(client: Any, store: ReminderStore) -> None:
    msg = await _cmd(client, "reminder/update", reminder_id="missing", title="X")
    assert not msg["success"]
    assert msg["error"]["code"] == "reminder_not_found"
    assert msg["error"]["translation_key"] == "reminder_not_found"
    assert msg["error"]["translation_domain"] == "ha_reminders"

    msg = await _cmd(client, "reminder/create", list_id=store.lists()[0].id, title=" ")
    assert msg["error"]["code"] == "empty_title"

    msg = await _cmd(
        client,
        "reminder/create",
        list_id=store.lists()[0].id,
        title="X",
        due="i morgen",
    )
    assert msg["error"]["code"] == "invalid_format"


async def test_card_payloads(client: Any, store: ReminderStore) -> None:
    """The exact messages the card sends are accepted (card/backend contract)."""
    inbox = store.lists()[0].id
    first = await _cmd(client, "reminder/create", list_id=inbox, title="A")
    assert first["success"], first
    # Enter on a row: the next row is inserted right after it.
    after = await _cmd(
        client,
        "reminder/create",
        list_id=inbox,
        title="B",
        previous_id=first["result"]["id"],
    )
    assert after["success"], after
    # Detail sheet: naive local time, tags, location without person.
    detail = await _cmd(
        client,
        "reminder/create",
        list_id=inbox,
        title="C",
        due="2027-03-01T08:30:00",
        recurrence="FREQ=WEEKLY",
        tags=["privat"],
        flagged=True,
        priority="low",
        location_trigger={"zone": "zone.home", "event": "enter", "person": None},
    )
    assert detail["success"], detail
    assert detail["result"]["due"] == "2027-03-01T08:30:00+01:00"
    # Drag: only reminder_id and previous_id.
    moved = await _cmd(
        client, "reminder/move", reminder_id=detail["result"]["id"], previous_id=None
    )
    assert moved["success"], moved
    assert [r.title for r in store.reminders(inbox)] == ["C", "A", "B"]
    # Un-check.
    await _cmd(client, "reminder/complete", reminder_id=first["result"]["id"])
    reopened = await _cmd(
        client, "reminder/complete", reminder_id=first["result"]["id"], completed=False
    )
    assert reopened["result"]["reminder"]["completed"] is False
    # Detail sheet update: clear fields with None.
    cleared = await _cmd(
        client,
        "reminder/update",
        reminder_id=detail["result"]["id"],
        due=None,
        recurrence=None,
        url=None,
        location_trigger=None,
    )
    assert cleared["success"], cleared
    # List editor.
    new_list = await _cmd(
        client, "list/create", name="Have", color="#00C8B3", icon="mdi:leaf"
    )
    assert new_list["result"]["color"] == "#00C8B3"
    assert new_list["result"]["icon"] == "mdi:leaf"


async def test_section_commands(client: Any, store: ReminderStore) -> None:
    async def cmd(type_: str, **data: Any) -> dict[str, Any]:
        return await _cmd(client, type_, **data)

    inbox = store.lists()[0].id

    msg = await cmd("section/create", list_id=inbox, name="Frugt")
    assert msg["success"], msg
    section_id = msg["result"]["id"]
    msg = await cmd(
        "section/update", list_id=inbox, section_id=section_id, name="Grønt"
    )
    assert msg["result"]["name"] == "Grønt"
    second = (await cmd("section/create", list_id=inbox, name="Mejeri"))["result"]
    msg = await cmd(
        "section/move", list_id=inbox, section_id=second["id"], previous_id=None
    )
    assert msg["success"]
    assert [s.name for s in store.get_list(inbox).sections] == ["Mejeri", "Grønt"]

    msg = await cmd(
        "reminder/create",
        list_id=inbox,
        title="Æbler",
        section_id=section_id,
        due="2027-03-01T08:30:00",
        early_alert=60,
    )
    assert msg["success"], msg
    assert msg["result"]["section_id"] == section_id
    assert msg["result"]["early_alert"] == 60
    reminder_id = msg["result"]["id"]
    msg = await cmd(
        "reminder/move",
        reminder_id=reminder_id,
        section_id=second["id"],
        previous_id=None,
    )
    assert msg["result"]["section_id"] == second["id"]
    msg = await cmd(
        "reminder/update", reminder_id=reminder_id, section_id=None, early_alert=None
    )
    assert msg["result"]["section_id"] is None
    assert msg["result"]["early_alert"] is None

    msg = await cmd("section/delete", list_id=inbox, section_id=section_id)
    assert msg["success"]
    msg = await cmd("section/delete", list_id=inbox, section_id=section_id)
    assert msg["error"]["code"] == "section_not_found"
    lists = (await cmd("data"))["result"]["lists"]
    assert lists[0]["sections"] == [{"id": second["id"], "name": "Mejeri"}]


async def test_card_custom_repeat(client: Any, store: ReminderStore) -> None:
    """Rules written by the card's custom repeat editor (contract)."""
    inbox = store.lists()[0].id
    # Every 2nd week on Monday and Wednesday, ending 2027-01-20 (local day end
    # written as UTC by the card).
    created = await _cmd(
        client,
        "reminder/create",
        list_id=inbox,
        title="Træning",
        due="2027-01-04T08:00:00",
        recurrence="FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
    )
    assert created["success"], created
    rid = created["result"]["id"]
    updated = await _cmd(
        client,
        "reminder/update",
        reminder_id=rid,
        recurrence="FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270120T225959Z",
    )
    assert updated["success"], updated

    dues = []
    current = rid
    while True:
        done = await _cmd(client, "reminder/complete", reminder_id=current)
        assert done["success"], done
        nxt = done["result"]["next"]
        if nxt is None:
            break
        dues.append(nxt["due"])
        current = nxt["id"]
    assert dues == [
        "2027-01-06T08:00:00+01:00",
        "2027-01-18T08:00:00+01:00",
        "2027-01-20T08:00:00+01:00",
    ]

    # All-day with an occurrence count.
    counted = await _cmd(
        client,
        "reminder/create",
        list_id=inbox,
        title="Vand planter",
        due="2027-01-04",
        recurrence="FREQ=DAILY;INTERVAL=3;COUNT=2",
    )
    assert counted["success"], counted
    first = await _cmd(client, "reminder/complete", reminder_id=counted["result"]["id"])
    assert first["result"]["next"]["due"] == "2027-01-07"
    last = await _cmd(
        client, "reminder/complete", reminder_id=first["result"]["next"]["id"]
    )
    assert last["result"]["next"] is None


async def test_card_list_move(client: Any, store: ReminderStore) -> None:
    """Edit mode on the home screen moves lists (card/backend contract)."""
    first, second = (item.id for item in store.lists())
    work = (await _cmd(client, "list/create", name="Arbejde"))["result"]["id"]
    # Drag to the top.
    moved = await _cmd(client, "list/move", list_id=work, previous_id=None)
    assert moved["success"], moved
    assert [item.id for item in store.lists()] == [work, first, second]
    # Arrow down: after the next list.
    moved = await _cmd(client, "list/move", list_id=work, previous_id=first)
    assert moved["success"], moved
    assert [item.id for item in store.lists()] == [first, work, second]
