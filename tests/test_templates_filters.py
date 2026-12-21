"""Schema 1.4: list templates and saved filters."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
import pytest

from custom_components.ha_reminders.const import DOMAIN
from custom_components.ha_reminders.errors import ListNotFoundError
from custom_components.ha_reminders.models import (
    FilterDue,
    FilterQuery,
    Priority,
    TemplateItem,
)
from custom_components.ha_reminders.store import (
    ReminderStore,
    ReminderValidationError,
)


@pytest.fixture
async def client(hass: HomeAssistant, store: ReminderStore, hass_ws_client: Any) -> Any:
    return await hass_ws_client(hass)


async def _cmd(client: Any, type_: str, **data: Any) -> dict[str, Any]:
    await client.send_json_auto_id({"type": f"ha_reminders/{type_}", **data})
    return await client.receive_json()


def _packing_list(store: ReminderStore) -> str:
    """Create a list with a section, a subtask and a completed reminder."""
    packing = store.async_create_list("Pakning")
    clothes = store.async_create_section(packing.id, "Tøj")
    shirts = store.async_create_reminder(
        packing.id, "T-shirts", section_id=clothes.id, tags=["ferie"]
    )
    store.async_create_reminder(packing.id, "Vask", parent_id=shirts.id)
    store.async_create_reminder(packing.id, "Pas", priority=Priority.HIGH)
    done = store.async_create_reminder(packing.id, "Allerede pakket")
    store.async_set_completed(done.id, True)
    return packing.id


async def test_template_from_list_and_apply(store: ReminderStore) -> None:
    list_id = _packing_list(store)
    template = store.async_create_template_from_list(list_id, "Rejse")

    assert template.name == "Rejse"
    assert template.sections == ("Tøj",)
    # Completed reminders are left out; subtasks keep their titles.
    assert [item.title for item in template.items] == ["T-shirts", "Pas"]
    assert template.items[0].section == "Tøj"
    assert template.items[0].subtasks == ("Vask",)
    assert template.items[1].priority is Priority.HIGH

    created = store.async_apply_template(template.id, "Ferie i juli")
    assert created.id != list_id
    assert created.name == "Ferie i juli"
    assert [section.name for section in created.sections] == ["Tøj"]
    reminders = store.reminders(created.id)
    top = [r for r in reminders if r.parent_id is None]
    assert [r.title for r in top] == ["T-shirts", "Pas"]
    assert top[0].section_id == created.sections[0].id
    assert top[0].tags == ("ferie",)
    assert [r.title for r in reminders if r.parent_id == top[0].id] == ["Vask"]
    # Applying again makes an independent list.
    assert store.async_apply_template(template.id).id != created.id


async def test_template_keeps_dates_out(store: ReminderStore) -> None:
    from datetime import date

    inbox = store.lists()[0].id
    store.async_create_reminder(inbox, "Med dato", due=date(2027, 1, 5))
    template = store.async_create_template_from_list(inbox)
    created = store.async_apply_template(template.id)
    assert all(r.due is None for r in store.reminders(created.id))


async def test_template_errors(store: ReminderStore) -> None:
    with pytest.raises(ReminderValidationError):
        store.get_template("nope")
    with pytest.raises(ReminderValidationError):
        store.async_create_template(" ")
    template = store.async_create_template(
        "Tom", items=[TemplateItem(title="A", section="Ny")]
    )
    # A section named by an item is added to the template.
    assert template.sections == ("Ny",)
    store.async_delete_template(template.id)
    with pytest.raises(ReminderValidationError):
        store.async_apply_template(template.id)


async def test_filter_crud(store: ReminderStore) -> None:
    inbox, shop = (item.id for item in store.lists())
    item = store.async_create_filter(
        "Køkken",
        FilterQuery(
            list_ids=(inbox, shop), tags=("#køkken", "køkken"), due=FilterDue.WEEK
        ),
        color="green",
    )
    assert item.color == "#34C759"
    assert item.query.tags == ("køkken",)
    other = store.async_create_filter("Alt", FilterQuery())
    assert [f.id for f in store.filters()] == [item.id, other.id]

    updated = store.async_update_filter(item.id, name="Hverdag")
    assert updated.name == "Hverdag"
    assert updated.query == item.query

    # Deleting a list drops it from the filters that name it.
    store.async_delete_list(shop)
    assert store.get_filter(item.id).query.list_ids == (inbox,)

    store.async_delete_filter(item.id)
    assert [f.order for f in store.filters()] == [0]
    with pytest.raises(ReminderValidationError):
        store.get_filter(item.id)
    with pytest.raises(ListNotFoundError):
        store.async_create_filter("Fejl", FilterQuery(list_ids=("nope",)))


async def test_persistence_round_trip(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    template = store.async_create_template_from_list(_packing_list(store), "Rejse")
    item = store.async_create_filter(
        "Vigtige", FilterQuery(min_priority=Priority.HIGH, flagged=True)
    )
    await store.async_flush()

    reloaded = ReminderStore(hass)
    await reloaded.async_load()
    assert reloaded.get_template(template.id) == template
    assert reloaded.get_filter(item.id) == item


async def test_ws_template_commands(client: Any, store: ReminderStore) -> None:
    list_id = _packing_list(store)
    msg = await _cmd(client, "template/create", list_id=list_id, name="Rejse")
    assert msg["success"]
    template_id = msg["result"]["id"]
    assert [i["title"] for i in msg["result"]["items"]] == ["T-shirts", "Pas"]

    msg = await _cmd(client, "data")
    assert [t["name"] for t in msg["result"]["templates"]] == ["Rejse"]

    msg = await _cmd(client, "template/apply", template_id=template_id, name="Tur")
    assert msg["success"]
    assert msg["result"]["name"] == "Tur"

    msg = await _cmd(
        client,
        "template/create",
        name="Fra indhold",
        sections=["A"],
        items=[{"title": "Ét", "section": "A", "subtasks": ["Del"]}],
    )
    assert msg["success"]
    assert msg["result"]["items"][0]["subtasks"] == ["Del"]

    msg = await _cmd(client, "template/delete", template_id=template_id)
    assert msg["success"]
    msg = await _cmd(client, "template/delete", template_id=template_id)
    assert not msg["success"]
    assert msg["error"]["code"] == "template_not_found"


async def test_ws_filter_commands(client: Any, store: ReminderStore) -> None:
    msg = await _cmd(
        client,
        "filter/create",
        name="Denne uge",
        query={"due": "week", "tags": ["hjem"], "flagged": None},
        icon="mdi:calendar-week",
    )
    assert msg["success"]
    filter_id = msg["result"]["id"]
    assert msg["result"]["query"]["due"] == "week"

    msg = await _cmd(
        client, "filter/update", filter_id=filter_id, query={"min_priority": "high"}
    )
    assert msg["success"]
    assert msg["result"]["query"]["min_priority"] == "high"
    assert msg["result"]["query"]["due"] == "any"

    msg = await _cmd(client, "data")
    assert [f["id"] for f in msg["result"]["filters"]] == [filter_id]

    msg = await _cmd(client, "filter/create", name="X", query={"due": "never"})
    assert not msg["success"]

    msg = await _cmd(client, "filter/delete", filter_id=filter_id)
    assert msg["success"]
    msg = await _cmd(client, "filter/delete", filter_id=filter_id)
    assert msg["error"]["code"] == "filter_not_found"


async def test_apply_template_service(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    template = store.async_create_template_from_list(_packing_list(store), "Rejse")
    # By name, case-insensitively.
    response = await hass.services.async_call(
        DOMAIN,
        "apply_template",
        {"template": "rejse", "name": "Weekend"},
        blocking=True,
        return_response=True,
    )
    assert response["list"]["name"] == "Weekend"
    assert len(store.lists()) == 4
    # By id, default name.
    response = await hass.services.async_call(
        DOMAIN,
        "apply_template",
        {"template": template.id},
        blocking=True,
        return_response=True,
    )
    assert response["list"]["name"] == "Rejse"
    with pytest.raises(ReminderValidationError):
        await hass.services.async_call(
            DOMAIN, "apply_template", {"template": "findes ikke"}, blocking=True
        )
