from __future__ import annotations

from datetime import date, datetime

from freezegun.api import FrozenDateTimeFactory
from homeassistant.components import conversation
from homeassistant.core import Context, HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_reminders.const import DOMAIN
from custom_components.ha_reminders.store import ReminderStore


@pytest.fixture
async def store(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> ReminderStore:
    hass.config.language = "da"
    await hass.config.async_set_time_zone("Europe/Copenhagen")
    freezer.move_to(datetime(2027, 1, 4, 10, 0, tzinfo=dt_util.get_default_time_zone()))
    assert await async_setup_component(hass, "homeassistant", {})
    assert await async_setup_component(hass, "conversation", {})
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


async def _say(hass: HomeAssistant, text: str, language: str = "da") -> str:
    result = await conversation.async_converse(
        hass, text, None, Context(), language=language
    )
    return result.response.speech["plain"]["speech"]


async def test_add_with_time(hass: HomeAssistant, store: ReminderStore) -> None:
    speech = await _say(hass, "Mind mig om at ringe til mor i morgen kl 8")
    assert speech == "OK, jeg minder dig om at ringe til mor i morgen kl. 08.00."
    (reminder,) = store.reminders()
    assert reminder.title == "Ringe til mor"
    assert reminder.due == datetime(
        2027, 1, 5, 8, 0, tzinfo=dt_util.get_default_time_zone()
    )
    assert reminder.list_id == store.lists()[0].id


async def test_add_to_named_list(hass: HomeAssistant, store: ReminderStore) -> None:
    speech = await _say(hass, "påmind mig om mælk på indkøbslisten")
    groceries = store.lists()[1]
    assert speech == "OK, Mælk er tilføjet til Indkøb."
    (reminder,) = store.reminders()
    assert reminder.list_id == groceries.id
    assert reminder.due is None


async def test_add_all_day(hass: HomeAssistant, store: ReminderStore) -> None:
    speech = await _say(hass, "husk mig på affald på fredag")
    assert speech == "OK, jeg minder dig om affald fredag."
    assert store.reminders()[0].due == date(2027, 1, 8)


async def test_english(hass: HomeAssistant, store: ReminderStore) -> None:
    speech = await _say(hass, "remind me to call mom tomorrow at 8", "en")
    assert speech == "OK, I'll remind you to call mom tomorrow at 08:00."


async def test_today(hass: HomeAssistant, store: ReminderStore) -> None:
    assert await _say(hass, "hvad skal jeg huske i dag") == (
        "Du har ingen påmindelser i dag."
    )
    inbox = store.lists()[0].id
    tz = dt_util.get_default_time_zone()
    store.async_create_reminder(
        inbox, "Medicin", due=datetime(2027, 1, 4, 8, 0, tzinfo=tz)
    )
    store.async_create_reminder(inbox, "Regning", due=date(2027, 1, 3))
    store.async_create_reminder(inbox, "Senere", due=date(2027, 1, 9))
    assert await _say(hass, "hvilke påmindelser har jeg i dag") == (
        "Du har 2 påmindelser i dag: Regning og Medicin."
    )


async def test_removed_on_unload(hass: HomeAssistant, store: ReminderStore) -> None:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    assert await hass.config_entries.async_unload(entry.entry_id)
    await _say(hass, "mind mig om noget")
    assert store.reminders() == []
