from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_reminders.const import DOMAIN
from custom_components.ha_reminders.models import Priority
from custom_components.ha_reminders.store import ReminderStore


async def _call(hass: HomeAssistant, service: str, **data: Any) -> dict[str, Any]:
    result = await hass.services.async_call(
        DOMAIN, service, data, blocking=True, return_response=True
    )
    await hass.async_block_till_done()
    assert isinstance(result, dict)
    return result


async def test_add_defaults_to_first_list(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    result = await _call(hass, "add", title="Ring til mor")
    reminder = store.get_reminder(result["reminder"]["id"])
    assert reminder.list_id == store.lists()[0].id
    assert reminder.due is None


@pytest.mark.parametrize("list_ref", ["Indkøb", "indkøb", "todo.indkob", "<id>"])
async def test_add_resolves_list(
    hass: HomeAssistant, store: ReminderStore, list_ref: str
) -> None:
    groceries = store.lists()[1]
    if list_ref == "<id>":
        list_ref = groceries.id
    result = await _call(hass, "add", title="Mælk", list=list_ref)
    assert result["reminder"]["list_id"] == groceries.id


async def test_add_with_all_fields(hass: HomeAssistant, store: ReminderStore) -> None:
    result = await _call(
        hass,
        "add",
        title="Tandlæge",
        notes="Husk kort",
        due_datetime="2027-02-01 09:30:00",
        priority="high",
        flagged=True,
        tags=["sundhed"],
        url="https://example.com",
        recurrence="FREQ=YEARLY",
    )
    reminder = store.get_reminder(result["reminder"]["id"])
    assert reminder.due == datetime(
        2027, 2, 1, 9, 30, tzinfo=dt_util.get_default_time_zone()
    )
    assert reminder.priority is Priority.HIGH
    assert reminder.flagged
    assert reminder.tags == ("sundhed",)
    assert reminder.recurrence == "FREQ=YEARLY"

    sub = await _call(hass, "add", title="Find kort", parent_id=reminder.id)
    assert sub["reminder"]["parent_id"] == reminder.id
    assert sub["reminder"]["list_id"] == reminder.list_id


async def test_add_all_day(hass: HomeAssistant, store: ReminderStore) -> None:
    result = await _call(hass, "add", title="Fødselsdag", due_date="2027-05-17")
    assert result["reminder"]["due"] == "2027-05-17"
    assert result["reminder"]["all_day"] is True


@pytest.mark.usefixtures("store")
async def test_add_errors(hass: HomeAssistant) -> None:
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "add", title="X", list="Findes ikke")
    assert err.value.translation_key == "list_not_found"

    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "add", title="X", recurrence="FREQ=DAILY")
    assert err.value.translation_key == "recurrence_needs_due"


async def test_complete(hass: HomeAssistant, store: ReminderStore) -> None:
    reminder = store.async_create_reminder(
        store.lists()[0].id, "Medicin", due=date(2027, 1, 1), recurrence="FREQ=DAILY"
    )
    result = await _call(hass, "complete", reminder_id=reminder.id)
    assert result["reminder"]["completed"] is True
    assert result["next"]["due"] == "2027-01-02"

    result = await _call(hass, "complete", reminder_id=reminder.id, completed=False)
    assert result["reminder"]["completed"] is False
    assert result["next"] is None


async def test_snooze(
    hass: HomeAssistant, store: ReminderStore, freezer: FrozenDateTimeFactory
) -> None:
    tz = dt_util.get_default_time_zone()
    freezer.move_to(datetime(2027, 1, 4, 8, 0, 30, tzinfo=tz))
    reminder = store.async_create_reminder(
        store.lists()[0].id, "Ring", due=date(2027, 1, 4)
    )

    await _call(hass, "snooze", reminder_id=reminder.id)
    snoozed = store.get_reminder(reminder.id)
    # The due date stays; only the alert time moves.
    assert snoozed.due == date(2027, 1, 4)
    assert snoozed.snoozed_until == datetime(2027, 1, 4, 9, 0, 30, tzinfo=tz)

    await _call(hass, "snooze", reminder_id=reminder.id, duration={"minutes": 15})
    assert store.get_reminder(reminder.id).snoozed_until == datetime(
        2027, 1, 4, 8, 15, 30, tzinfo=tz
    )

    await _call(hass, "snooze", reminder_id=reminder.id, until="2027-01-05 07:00:00")
    assert store.get_reminder(reminder.id).snoozed_until == datetime(
        2027, 1, 5, 7, 0, tzinfo=tz
    )

    # A reminder without a due date gets one.
    undated = store.async_create_reminder(store.lists()[0].id, "Uden dato")
    await _call(hass, "snooze", reminder_id=undated.id)
    assert store.get_reminder(undated.id).due == datetime(
        2027, 1, 4, 9, 0, 30, tzinfo=tz
    )

    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "snooze", reminder_id="missing")
    assert err.value.translation_key == "reminder_not_found"


async def test_flag(hass: HomeAssistant, store: ReminderStore) -> None:
    reminder = store.async_create_reminder(store.lists()[0].id, "Vigtigt")
    await _call(hass, "flag", reminder_id=reminder.id)
    assert store.get_reminder(reminder.id).flagged
    await _call(hass, "flag", reminder_id=reminder.id, flagged=False)
    assert not store.get_reminder(reminder.id).flagged


async def test_move(hass: HomeAssistant, store: ReminderStore) -> None:
    inbox, groceries = (item.id for item in store.lists())
    a, b = (store.async_create_reminder(inbox, t) for t in "AB")
    milk = store.async_create_reminder(groceries, "Mælk")

    await _call(hass, "move", reminder_id=b.id, previous_id=None)
    assert [r.title for r in store.reminders(inbox)] == ["B", "A"]

    await _call(hass, "move", reminder_id=a.id, list="Indkøb", previous_id=milk.id)
    assert [r.title for r in store.reminders(groceries)] == ["Mælk", "A"]

    await _call(hass, "move", reminder_id=a.id, parent_id=milk.id)
    assert store.get_reminder(a.id).parent_id == milk.id


async def test_services_need_loaded_entry(
    hass: HomeAssistant, entry: MockConfigEntry
) -> None:
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "add", title="X")
    assert err.value.translation_key == "not_loaded"


def test_snooze_default_is_one_hour() -> None:
    from custom_components.ha_reminders.services import DEFAULT_SNOOZE

    assert timedelta(hours=1) == DEFAULT_SNOOZE


async def test_add_with_section_and_early_alert(
    hass: HomeAssistant, store: ReminderStore
) -> None:
    groceries = store.lists()[1].id
    section = store.async_create_section(groceries, "Frugt og grønt")
    result = await _call(
        hass,
        "add",
        title="Bananer",
        list="Indkøb",
        section="frugt og grønt",
        due_datetime="2027-02-01 09:30:00",
        early_alert={"minutes": 15},
    )
    assert result["reminder"]["section_id"] == section.id
    assert result["reminder"]["early_alert"] == 15

    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "add", title="X", list="Indkøb", section="Mejeri")
    assert err.value.translation_key == "section_not_found"
