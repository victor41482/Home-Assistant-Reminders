from __future__ import annotations

from datetime import date, datetime
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import CoreState, HomeAssistant
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_capture_events,
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.ha_reminders.const import (
    CONF_ALL_DAY_TIME,
    CONF_NOTIFY_SERVICES,
    CONF_SNOOZE_MINUTES,
    DOMAIN,
    EVENT_REMINDER_DUE,
)
from custom_components.ha_reminders.models import LocationEvent, LocationTrigger
from custom_components.ha_reminders.store import (
    STORAGE_KEY,
    STORAGE_MINOR_VERSION,
    STORAGE_VERSION,
    ReminderStore,
)

TZ_NAME = "Europe/Copenhagen"
START = datetime(2027, 1, 4, 7, 0)  # Monday 07:00 local


def local(*args: int) -> datetime:
    return datetime(*args, tzinfo=dt_util.get_default_time_zone())


@pytest.fixture
async def setup(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    freezer: FrozenDateTimeFactory,
) -> Any:
    """Return a factory that sets up the integration with options."""
    hass.config.language = "da"
    await hass.config.async_set_time_zone(TZ_NAME)
    freezer.move_to(local(*START.timetuple()[:5]))

    async def _setup(**options: Any) -> MockConfigEntry:
        entry = MockConfigEntry(domain=DOMAIN, title="HA Reminders", options=options)
        entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        return entry

    return _setup


async def _advance(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, to: datetime
) -> None:
    freezer.move_to(to)
    async_fire_time_changed(hass, to)
    await hass.async_block_till_done()


def _inbox(store: ReminderStore) -> str:
    return store.lists()[0].id


# ---------------------------------------------------------------------------
# Time alerts
# ---------------------------------------------------------------------------


async def test_fires_once_at_due_time(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    reminder = store.async_create_reminder(
        _inbox(store), "Tag medicin", due=local(2027, 1, 4, 8, 0)
    )
    await hass.async_block_till_done()

    await _advance(hass, freezer, local(2027, 1, 4, 7, 59))
    assert events == []

    await _advance(hass, freezer, local(2027, 1, 4, 8, 0, 1))
    assert len(events) == 1
    data = events[0].data
    assert data["id"] == reminder.id
    assert data["title"] == "Tag medicin"
    assert data["list_name"] == "Påmindelser"
    assert data["trigger"] == "time"
    assert store.get_reminder(reminder.id).alerted is not None

    await _advance(hass, freezer, local(2027, 1, 4, 9, 0))
    assert len(events) == 1


async def test_all_day_uses_configured_time(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup(**{CONF_ALL_DAY_TIME: "07:30:00"})
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    store.async_create_reminder(_inbox(store), "Skraldespand", due=date(2027, 1, 4))
    await hass.async_block_till_done()

    await _advance(hass, freezer, local(2027, 1, 4, 7, 29))
    assert events == []
    await _advance(hass, freezer, local(2027, 1, 4, 7, 30, 1))
    assert len(events) == 1


async def test_all_day_default_time(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    store.async_create_reminder(_inbox(store), "Skraldespand", due=date(2027, 1, 4))
    await hass.async_block_till_done()

    await _advance(hass, freezer, local(2027, 1, 4, 8, 59))
    assert events == []
    await _advance(hass, freezer, local(2027, 1, 4, 9, 0, 1))
    assert len(events) == 1


async def test_completed_and_deleted_do_not_fire(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    done = store.async_create_reminder(_inbox(store), "A", due=local(2027, 1, 4, 8, 0))
    gone = store.async_create_reminder(_inbox(store), "B", due=local(2027, 1, 4, 8, 0))
    store.async_set_completed(done.id)
    store.async_delete_reminder(gone.id)
    await hass.async_block_till_done()

    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))
    assert events == []


async def test_changing_due_rearms(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    reminder = store.async_create_reminder(
        _inbox(store), "A", due=local(2027, 1, 4, 8, 0)
    )
    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))
    assert len(events) == 1

    store.async_update_reminder(reminder.id, due=local(2027, 1, 4, 10, 0))
    await _advance(hass, freezer, local(2027, 1, 4, 10, 1))
    assert len(events) == 2


async def test_snooze_realerts_without_moving_series(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    reminder = store.async_create_reminder(
        _inbox(store),
        "Medicin",
        due=local(2027, 1, 4, 8, 0),
        recurrence="FREQ=DAILY",
    )
    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))
    assert len(events) == 1

    store.async_snooze(reminder.id, local(2027, 1, 4, 9, 0))
    await _advance(hass, freezer, local(2027, 1, 4, 8, 30))
    assert len(events) == 1
    await _advance(hass, freezer, local(2027, 1, 4, 9, 0, 1))
    assert len(events) == 2

    next_one = store.async_set_completed(reminder.id)
    assert next_one is not None
    # The series keeps its 08:00 rhythm and the new occurrence starts fresh.
    assert next_one.due == local(2027, 1, 5, 8, 0)
    assert next_one.snoozed_until is None
    assert next_one.alerted is None
    assert store.get_reminder(reminder.id).snoozed_until is None

    await _advance(hass, freezer, local(2027, 1, 5, 8, 0, 1))
    assert len(events) == 3


async def test_missed_alerts_fire_on_startup_once(
    hass: HomeAssistant,
    setup: Any,
    freezer: FrozenDateTimeFactory,
    hass_storage: dict[str, Any],
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    store.async_create_reminder(_inbox(store), "A", due=local(2027, 1, 4, 8, 0))
    store.async_create_reminder(_inbox(store), "B", due=local(2027, 1, 4, 12, 0))
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()

    # Home Assistant is "down" while A becomes due.
    freezer.move_to(local(2027, 1, 4, 10, 0))
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert [event.data["title"] for event in events] == ["A"]

    # A reload does not repeat it.
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert len(events) == 1

    await _advance(hass, freezer, local(2027, 1, 4, 12, 0, 1))
    assert [event.data["title"] for event in events] == ["A", "B"]


async def test_unload_stops_alerts(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    store.async_create_reminder(_inbox(store), "A", due=local(2027, 1, 4, 8, 0))
    await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(entry.entry_id)
    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))
    assert events == []


async def test_upgrade_from_schema_1_1_does_not_flood(
    hass: HomeAssistant, setup: Any, hass_storage: dict[str, Any]
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": 1,
        "key": STORAGE_KEY,
        "data": {
            "lists": [{"id": "l1", "name": "Liste"}],
            "reminders": [
                {"id": "old", "list_id": "l1", "title": "Gammel", "due": "2026-12-01"},
                {
                    "id": "soon",
                    "list_id": "l1",
                    "title": "Snart",
                    "due": "2027-01-04T08:00:00+01:00",
                },
            ],
        },
    }
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    assert events == []
    assert store.get_reminder("old").alerted == "2026-12-01"
    assert store.get_reminder("soon").alerted is None


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------


async def test_notification_with_actions(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    calls = async_mock_service(hass, "notify", "mobile_app_telefon")
    entry = await setup(**{CONF_NOTIFY_SERVICES: ["mobile_app_telefon"]})
    store: ReminderStore = entry.runtime_data
    reminder = store.async_create_reminder(
        _inbox(store), "Ring til mor", due=local(2027, 1, 4, 8, 0)
    )
    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))

    assert len(calls) == 1
    data = calls[0].data
    assert data["title"] == "Ring til mor"
    assert data["message"] == "Påmindelser"
    assert data["data"]["tag"] == reminder.id
    assert data["data"]["actions"] == [
        {"action": f"HA_REMINDERS_COMPLETE_{reminder.id}", "title": "Fuldfør"},
        {"action": f"HA_REMINDERS_SNOOZE_{reminder.id}", "title": "Udsæt"},
    ]


async def test_missing_notify_service_is_logged(
    hass: HomeAssistant,
    setup: Any,
    freezer: FrozenDateTimeFactory,
    caplog: pytest.LogCaptureFixture,
) -> None:
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    entry = await setup(**{CONF_NOTIFY_SERVICES: ["mobile_app_gammel"]})
    store: ReminderStore = entry.runtime_data
    store.async_create_reminder(_inbox(store), "A", due=local(2027, 1, 4, 8, 0))
    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))
    assert len(events) == 1
    assert "notify.mobile_app_gammel" in caplog.text


async def test_action_buttons(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup(**{CONF_SNOOZE_MINUTES: 15})
    store: ReminderStore = entry.runtime_data
    reminder = store.async_create_reminder(
        _inbox(store), "A", due=local(2027, 1, 4, 8, 0)
    )
    await _advance(hass, freezer, local(2027, 1, 4, 8, 1))

    hass.bus.async_fire(
        "mobile_app_notification_action",
        {"action": f"HA_REMINDERS_SNOOZE_{reminder.id}"},
    )
    await hass.async_block_till_done()
    assert store.get_reminder(reminder.id).snoozed_until == local(2027, 1, 4, 8, 16)

    hass.bus.async_fire(
        "mobile_app_notification_action",
        {"action": f"HA_REMINDERS_COMPLETE_{reminder.id}"},
    )
    await hass.async_block_till_done()
    assert store.get_reminder(reminder.id).completed

    # Unknown ids and foreign actions are ignored.
    for action in ("HA_REMINDERS_COMPLETE_missing", "SOMETHING_ELSE"):
        hass.bus.async_fire("mobile_app_notification_action", {"action": action})
    await hass.async_block_till_done()


# ---------------------------------------------------------------------------
# Location alerts
# ---------------------------------------------------------------------------


def _zone(hass: HomeAssistant, *persons: str) -> None:
    hass.states.async_set("zone.home", str(len(persons)), {"persons": sorted(persons)})


async def test_enter_and_leave_zone(hass: HomeAssistant, setup: Any) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    _zone(hass)  # Initial state: not a transition.
    await hass.async_block_till_done()

    arrive = store.async_create_reminder(
        _inbox(store),
        "Tænd ovnen",
        location_trigger=LocationTrigger(zone="zone.home", event=LocationEvent.ENTER),
    )
    leave = store.async_create_reminder(
        _inbox(store),
        "Tag nøgler",
        location_trigger=LocationTrigger(
            zone="zone.home", event=LocationEvent.LEAVE, person="person.anna"
        ),
    )

    _zone(hass, "person.bo")
    await hass.async_block_till_done()
    assert [(e.data["id"], e.data["person"]) for e in events] == [
        (arrive.id, "person.bo")
    ]
    assert events[0].data["trigger"] == "location"
    assert events[0].data["zone"] == "zone.home"

    _zone(hass, "person.anna", "person.bo")
    _zone(hass, "person.anna")  # Bo leaves: not the person on the trigger.
    await hass.async_block_till_done()
    assert len(events) == 1

    _zone(hass)  # Anna leaves.
    await hass.async_block_till_done()
    assert [e.data["id"] for e in events] == [arrive.id, leave.id]

    # Each trigger fires once until it is edited.
    _zone(hass, "person.bo")
    await hass.async_block_till_done()
    assert len(events) == 2

    store.async_update_reminder(
        arrive.id,
        location_trigger=LocationTrigger(
            zone="zone.home", event=LocationEvent.ENTER, person="person.anna"
        ),
    )
    _zone(hass, "person.anna", "person.bo")
    await hass.async_block_till_done()
    assert [e.data["id"] for e in events] == [arrive.id, leave.id, arrive.id]


async def test_zone_startup_is_not_an_enter(hass: HomeAssistant, setup: Any) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    store.async_create_reminder(
        _inbox(store),
        "A",
        location_trigger=LocationTrigger(zone="zone.home", event=LocationEvent.ENTER),
    )
    hass.states.async_set("zone.home", "unavailable", {})
    await hass.async_block_till_done()
    _zone(hass, "person.anna")  # First state after unavailable/new.
    await hass.async_block_till_done()
    assert events == []


async def test_options_flow(hass: HomeAssistant, setup: Any) -> None:
    async_mock_service(hass, "notify", "mobile_app_telefon")
    async_mock_service(hass, "notify", "persistent_notification")
    entry = await setup()

    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["step_id"] == "init"
    schema = result["data_schema"].schema
    notify_selector = next(v for k, v in schema.items() if k == CONF_NOTIFY_SERVICES)
    assert notify_selector.config["options"] == ["mobile_app_telefon"]

    result = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {
            CONF_NOTIFY_SERVICES: ["mobile_app_telefon"],
            CONF_ALL_DAY_TIME: "08:00:00",
            CONF_SNOOZE_MINUTES: 30,
        },
    )
    await hass.async_block_till_done()
    assert entry.options[CONF_ALL_DAY_TIME] == "08:00:00"
    assert entry.options[CONF_SNOOZE_MINUTES] == 30


async def test_snooze_without_timezone_is_rejected(
    hass: HomeAssistant, setup: Any
) -> None:
    from custom_components.ha_reminders.errors import ReminderValidationError

    entry = await setup()
    store: ReminderStore = entry.runtime_data
    reminder = store.async_create_reminder(_inbox(store), "A")
    with pytest.raises(ReminderValidationError):
        store.async_snooze(reminder.id, datetime(2027, 1, 4, 9, 0))


# ---------------------------------------------------------------------------
# Startup and past alert times
# ---------------------------------------------------------------------------


async def test_missed_alerts_wait_until_started(
    hass: HomeAssistant, setup: Any, hass_storage: dict[str, Any]
) -> None:
    """On a real boot, missed alerts go out after automations have loaded."""
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": STORAGE_MINOR_VERSION,
        "key": STORAGE_KEY,
        "data": {
            "lists": [{"id": "l1", "name": "Liste"}],
            "reminders": [
                {
                    "id": "missed",
                    "list_id": "l1",
                    "title": "Glemt",
                    "due": "2027-01-04T06:00:00+01:00",
                }
            ],
        },
    }
    calls = async_mock_service(hass, "notify", "mobile_app_telefon")
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    hass.set_state(CoreState.not_running)

    entry = await setup(**{CONF_NOTIFY_SERVICES: ["mobile_app_telefon"]})
    assert events == []
    assert entry.runtime_data.get_reminder("missed").alerted is None

    await hass.async_start()
    await hass.async_block_till_done()
    assert [event.data["id"] for event in events] == ["missed"]
    assert len(calls) == 1


async def test_alert_time_already_past_when_set_does_not_fire(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    await _advance(hass, freezer, local(2027, 1, 4, 10, 0))

    # All-day for today after 09:00, and a time earlier today.
    milk = store.async_create_reminder(_inbox(store), "Mælk", due=date(2027, 1, 4))
    store.async_create_reminder(_inbox(store), "Før", due=local(2027, 1, 4, 6, 0))
    later = store.async_create_reminder(_inbox(store), "Senere")
    store.async_update_reminder(later.id, due=local(2027, 1, 4, 8, 0))
    await _advance(hass, freezer, local(2027, 1, 4, 10, 1))
    assert events == []

    # Moving it into the future alerts again.
    store.async_update_reminder(milk.id, due=date(2027, 1, 5))
    await _advance(hass, freezer, local(2027, 1, 5, 9, 0, 1))
    assert [event.data["title"] for event in events] == ["Mælk"]


async def test_snooze_service_uses_configured_duration(
    hass: HomeAssistant, setup: Any
) -> None:
    entry = await setup(**{CONF_SNOOZE_MINUTES: 20})
    store: ReminderStore = entry.runtime_data
    reminder = store.async_create_reminder(
        _inbox(store), "A", due=local(2027, 1, 4, 8, 0)
    )
    await hass.services.async_call(
        DOMAIN, "snooze", {"reminder_id": reminder.id}, blocking=True
    )
    assert store.get_reminder(reminder.id).snoozed_until == local(2027, 1, 4, 7, 20)


async def test_early_alert(
    hass: HomeAssistant, setup: Any, freezer: FrozenDateTimeFactory
) -> None:
    entry = await setup()
    store: ReminderStore = entry.runtime_data
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    store.async_create_reminder(
        _inbox(store), "Møde", due=local(2027, 1, 4, 10, 0), early_alert=60
    )
    await hass.async_block_till_done()

    await _advance(hass, freezer, local(2027, 1, 4, 8, 59))
    assert events == []
    await _advance(hass, freezer, local(2027, 1, 4, 9, 0))
    assert [e.data["trigger"] for e in events] == ["early"]
    await _advance(hass, freezer, local(2027, 1, 4, 10, 0))
    assert [e.data["trigger"] for e in events] == ["early", "time"]
    await _advance(hass, freezer, local(2027, 1, 4, 11, 0))
    assert len(events) == 2


async def test_early_alert_overtaken_on_startup(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    freezer: FrozenDateTimeFactory,
) -> None:
    """When both alerts were missed while stopped, only the real one fires."""
    hass.config.language = "da"
    await hass.config.async_set_time_zone(TZ_NAME)
    freezer.move_to(local(2027, 1, 4, 12, 0))
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": STORAGE_MINOR_VERSION,
        "key": STORAGE_KEY,
        "data": {
            "lists": [{"id": "l1", "name": "Liste"}],
            "reminders": [
                {
                    "id": "r1",
                    "list_id": "l1",
                    "title": "Møde",
                    "due": "2027-01-04T10:00:00+01:00",
                    "early_alert": 30,
                }
            ],
        },
    }
    events = async_capture_events(hass, EVENT_REMINDER_DUE)
    entry = MockConfigEntry(domain=DOMAIN, options={})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert [e.data["trigger"] for e in events] == ["time"]
    reminder = entry.runtime_data.get_reminder("r1")
    assert reminder.early_alerted is not None
    assert reminder.alerted is not None
