from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import UnsupportedStorageVersionError
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.ha_reminders.models import (
    LocationEvent,
    LocationTrigger,
    Priority,
)
from custom_components.ha_reminders.store import (
    SAVE_DELAY,
    STORAGE_KEY,
    STORAGE_MINOR_VERSION,
    STORAGE_VERSION,
    ListNotFoundError,
    ReminderNotFoundError,
    ReminderStore,
    ReminderValidationError,
)


@pytest.fixture
async def store(hass: HomeAssistant, hass_storage: dict[str, Any]) -> ReminderStore:
    hass.config.language = "da"
    store = ReminderStore(hass)
    await store.async_load()
    return store


@pytest.fixture
def inbox(store: ReminderStore) -> str:
    return store.lists()[0].id


def titles(items: list[Any]) -> list[str]:
    return [getattr(item, "title", None) or item.name for item in items]


# ---------------------------------------------------------------------------
# Loading, defaults and persistence
# ---------------------------------------------------------------------------


async def test_first_load_creates_danish_default_lists(
    store: ReminderStore, hass_storage: dict[str, Any]
) -> None:
    lists = store.lists()
    assert [item.name for item in lists] == ["Påmindelser", "Indkøb"]
    assert [item.order for item in lists] == [0, 1]
    assert lists[1].icon == "mdi:cart"
    # Defaults are written immediately with the schema version.
    saved = hass_storage[STORAGE_KEY]
    assert saved["version"] == STORAGE_VERSION
    assert saved["minor_version"] == STORAGE_MINOR_VERSION
    assert len(saved["data"]["lists"]) == 2


async def test_default_lists_follow_language(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass.config.language = "en-GB"
    store = ReminderStore(hass)
    await store.async_load()
    assert [item.name for item in store.lists()] == ["Reminders", "Groceries"]


async def test_unknown_language_falls_back_to_danish(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass.config.language = "fr"
    store = ReminderStore(hass)
    await store.async_load()
    assert store.lists()[0].name == "Påmindelser"


async def test_round_trip_persistence(
    hass: HomeAssistant, hass_storage: dict[str, Any], store: ReminderStore, inbox: str
) -> None:
    due = datetime(2026, 12, 24, 18, 0, tzinfo=dt_util.get_default_time_zone())
    parent = store.async_create_reminder(
        inbox,
        "Juleaften",
        notes="Husk gaverne",
        due=due,
        priority="high",
        flagged=True,
        tags=["#jul", "Familie"],
        url="https://example.com",
        recurrence="FREQ=YEARLY",
        location_trigger=LocationTrigger(
            zone="zone.home", event=LocationEvent.LEAVE, person="person.victor"
        ),
    )
    store.async_create_reminder(inbox, "Køb and", parent_id=parent.id, due=due.date())
    await store.async_flush()

    reloaded = ReminderStore(hass)
    await reloaded.async_load()
    assert reloaded.lists() == store.lists()
    assert reloaded.reminders() == store.reminders()
    loaded = reloaded.get_reminder(parent.id)
    assert loaded.due == due
    assert not loaded.all_day
    assert loaded.tags == ("jul", "Familie")
    assert loaded.location_trigger is not None
    assert loaded.location_trigger.event is LocationEvent.LEAVE
    (child,) = reloaded.subtasks(parent.id)
    assert child.all_day
    assert child.due == date(2026, 12, 24)


async def test_changes_are_saved_with_delay(
    hass: HomeAssistant, hass_storage: dict[str, Any], store: ReminderStore, inbox: str
) -> None:
    store.async_create_reminder(inbox, "Mælk")
    assert hass_storage[STORAGE_KEY]["data"]["reminders"] == []
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=SAVE_DELAY + 1))
    await hass.async_block_till_done()
    (saved,) = hass_storage[STORAGE_KEY]["data"]["reminders"]
    assert saved["title"] == "Mælk"
    assert saved["all_day"] is False


async def test_listeners_are_notified(store: ReminderStore, inbox: str) -> None:
    calls: list[None] = []
    unsub = store.async_add_listener(lambda: calls.append(None))
    store.async_create_reminder(inbox, "A")
    assert len(calls) == 1
    unsub()
    store.async_create_reminder(inbox, "B")
    assert len(calls) == 1


async def test_orphan_reminders_are_dropped_on_load(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": STORAGE_MINOR_VERSION,
        "key": STORAGE_KEY,
        "data": {
            "lists": [{"id": "l1", "name": "Liste"}],
            "reminders": [
                {"id": "r1", "list_id": "l1", "title": "OK"},
                {"id": "r2", "list_id": "missing", "title": "Orphan"},
            ],
        },
    }
    store = ReminderStore(hass)
    await store.async_load()
    assert titles(store.reminders()) == ["OK"]
    # Missing optional fields get defaults.
    reminder = store.get_reminder("r1")
    assert reminder.priority is Priority.NONE
    assert reminder.tags == ()
    assert store.get_list("l1").color == "#007AFF"


async def test_older_minor_version_is_migrated(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": 0,
        "key": STORAGE_KEY,
        "data": {"lists": [{"id": "l1", "name": "Liste"}]},
    }
    store = ReminderStore(hass)
    await store.async_load()
    assert titles(store.lists()) == ["Liste"]
    assert store.reminders() == []


async def test_newer_major_version_is_rejected(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION + 1,
        "minor_version": 0,
        "key": STORAGE_KEY,
        "data": {"lists": [], "reminders": []},
    }
    with pytest.raises(UnsupportedStorageVersionError):
        await ReminderStore(hass).async_load()


# ---------------------------------------------------------------------------
# Lists
# ---------------------------------------------------------------------------


async def test_list_crud(store: ReminderStore) -> None:
    created = store.async_create_list("Arbejde", color="green", icon="mdi:briefcase")
    assert created.color == "#34C759"
    assert created.order == 2

    updated = store.async_update_list(created.id, name="Job", color="#ff0000")
    assert updated.name == "Job"
    assert updated.color == "#FF0000"
    assert updated.updated >= created.updated
    assert store.get_list(created.id) == updated

    store.async_create_reminder(created.id, "Møde")
    store.async_delete_list(created.id)
    with pytest.raises(ListNotFoundError):
        store.get_list(created.id)
    assert all(r.list_id != created.id for r in store.reminders())


@pytest.mark.parametrize(
    ("kwargs", "match"),
    [
        ({"name": "  "}, "List name"),
        ({"name": "X", "color": "blå"}, "Invalid color"),
        ({"name": "X", "icon": "cart"}, "Invalid icon"),
    ],
)
async def test_list_validation(
    store: ReminderStore, kwargs: dict[str, Any], match: str
) -> None:
    with pytest.raises(ReminderValidationError, match=match):
        store.async_create_list(**kwargs)


async def test_list_order(store: ReminderStore) -> None:
    first, second = store.lists()
    third = store.async_create_list("Tredje")

    store.async_move_list(third.id, None)
    assert titles(store.lists()) == ["Tredje", "Påmindelser", "Indkøb"]

    store.async_move_list(third.id, second.id)
    assert titles(store.lists()) == ["Påmindelser", "Indkøb", "Tredje"]

    store.async_move_list(first.id, second.id)
    assert titles(store.lists()) == ["Indkøb", "Påmindelser", "Tredje"]
    assert [item.order for item in store.lists()] == [0, 1, 2]

    store.async_delete_list(second.id)
    assert [item.order for item in store.lists()] == [0, 1]

    with pytest.raises(ListNotFoundError):
        store.async_move_list(first.id, "missing")


# ---------------------------------------------------------------------------
# Reminders: CRUD
# ---------------------------------------------------------------------------


async def test_reminder_crud(store: ReminderStore, inbox: str) -> None:
    reminder = store.async_create_reminder(inbox, "  Ring til tandlægen  ")
    assert reminder.title == "Ring til tandlægen"
    assert reminder.priority is Priority.NONE
    assert not reminder.completed
    assert reminder.due is None
    assert not reminder.all_day

    updated = store.async_update_reminder(
        reminder.id,
        notes="Tlf. 12 34 56 78",
        due=date(2027, 1, 5),
        priority=Priority.MEDIUM,
        flagged=True,
        tags=["#sundhed", "Sundhed", " ", "#ring"],
        url="  ",
    )
    assert updated.notes == "Tlf. 12 34 56 78"
    assert updated.all_day
    assert updated.priority is Priority.MEDIUM
    assert updated.flagged
    assert updated.tags == ("sundhed", "ring")
    assert updated.url is None
    assert updated.updated >= reminder.updated

    # Only given fields change; None clears an optional field.
    cleared = store.async_update_reminder(reminder.id, due=None)
    assert cleared.due is None
    assert cleared.flagged

    store.async_delete_reminder(reminder.id)
    with pytest.raises(ReminderNotFoundError):
        store.get_reminder(reminder.id)


async def test_update_without_changes_is_noop(store: ReminderStore, inbox: str) -> None:
    reminder = store.async_create_reminder(inbox, "A")
    calls: list[None] = []
    store.async_add_listener(lambda: calls.append(None))
    assert store.async_update_reminder(reminder.id) is reminder
    assert calls == []


@pytest.mark.parametrize(
    ("kwargs", "match"),
    [
        ({"title": ""}, "Title"),
        ({"title": "X", "priority": "urgent"}, "priority"),
        ({"title": "X", "recurrence": "FREQ=DAILY"}, "needs a due date"),
        (
            {"title": "X", "due": date(2027, 1, 1), "recurrence": "BYDAY=MO"},
            "FREQ",
        ),
        (
            {
                "title": "X",
                "due": date(2027, 1, 1),
                "recurrence": "DTSTART:20270101\nRRULE:FREQ=DAILY",
            },
            "single RRULE",
        ),
        (
            {"title": "X", "due": date(2027, 1, 1), "recurrence": "FREQ=SOMETIMES"},
            "Invalid recurrence",
        ),
    ],
)
async def test_reminder_validation(
    store: ReminderStore, inbox: str, kwargs: dict[str, Any], match: str
) -> None:
    with pytest.raises(ReminderValidationError, match=match):
        store.async_create_reminder(inbox, **kwargs)


async def test_unknown_ids(store: ReminderStore, inbox: str) -> None:
    with pytest.raises(ListNotFoundError):
        store.async_create_reminder("missing", "X")
    with pytest.raises(ReminderNotFoundError):
        store.async_update_reminder("missing", title="X")
    with pytest.raises(ReminderNotFoundError):
        store.async_create_reminder(inbox, "X", parent_id="missing")


async def test_removing_due_from_recurring_reminder_fails(
    store: ReminderStore, inbox: str
) -> None:
    reminder = store.async_create_reminder(
        inbox, "Tag medicin", due=date(2027, 1, 1), recurrence="rrule:freq=daily"
    )
    assert reminder.recurrence == "FREQ=DAILY"
    with pytest.raises(ReminderValidationError):
        store.async_update_reminder(reminder.id, due=None)
    cleared = store.async_update_reminder(reminder.id, due=None, recurrence=None)
    assert cleared.recurrence is None


async def test_query_filters(store: ReminderStore, inbox: str) -> None:
    groceries = store.lists()[1].id
    a = store.async_create_reminder(inbox, "A")
    store.async_create_reminder(inbox, "A1", parent_id=a.id)
    store.async_create_reminder(groceries, "Mælk")
    done = store.async_create_reminder(inbox, "B")
    store.async_set_completed(done.id)

    assert titles(store.reminders()) == ["A", "B", "A1", "Mælk"]
    assert titles(store.reminders(inbox, parent_id=None)) == ["A", "B"]
    assert titles(store.reminders(inbox, include_completed=False)) == ["A", "A1"]
    assert titles(store.reminders(groceries)) == ["Mælk"]
    with pytest.raises(ListNotFoundError):
        store.reminders("missing")


# ---------------------------------------------------------------------------
# Reminders: order
# ---------------------------------------------------------------------------


async def test_new_reminders_are_appended(store: ReminderStore, inbox: str) -> None:
    for title in ("A", "B", "C"):
        store.async_create_reminder(inbox, title)
    items = store.reminders(inbox)
    assert titles(items) == ["A", "B", "C"]
    assert [item.order for item in items] == [0, 1, 2]


async def test_create_at_position(store: ReminderStore, inbox: str) -> None:
    a = store.async_create_reminder(inbox, "A")
    store.async_create_reminder(inbox, "C")
    store.async_create_reminder(inbox, "B", previous_id=a.id)
    store.async_create_reminder(inbox, "Top", previous_id=None)
    assert titles(store.reminders(inbox)) == ["Top", "A", "B", "C"]
    assert [item.order for item in store.reminders(inbox)] == [0, 1, 2, 3]


async def test_move_within_list(store: ReminderStore, inbox: str) -> None:
    a, b, c = (store.async_create_reminder(inbox, t) for t in "ABC")

    store.async_move_reminder(c.id, previous_id=None)
    assert titles(store.reminders(inbox)) == ["C", "A", "B"]

    store.async_move_reminder(c.id, previous_id=b.id)
    assert titles(store.reminders(inbox)) == ["A", "B", "C"]

    store.async_move_reminder(a.id, previous_id=b.id)
    assert titles(store.reminders(inbox)) == ["B", "A", "C"]
    assert [item.order for item in store.reminders(inbox)] == [0, 1, 2]

    with pytest.raises(ReminderValidationError, match="after itself"):
        store.async_move_reminder(a.id, previous_id=a.id)


async def test_move_to_other_list(store: ReminderStore, inbox: str) -> None:
    groceries = store.lists()[1].id
    a, b, c = (store.async_create_reminder(inbox, t) for t in "ABC")
    milk = store.async_create_reminder(groceries, "Mælk")

    moved = store.async_move_reminder(b.id, list_id=groceries, previous_id=milk.id)
    assert moved.list_id == groceries
    assert titles(store.reminders(inbox)) == ["A", "C"]
    assert [item.order for item in store.reminders(inbox)] == [0, 1]
    assert titles(store.reminders(groceries)) == ["Mælk", "B"]

    with pytest.raises(ReminderValidationError, match="not a sibling"):
        store.async_move_reminder(a.id, list_id=groceries, previous_id=c.id)
    # A rejected move leaves everything untouched.
    assert titles(store.reminders(inbox)) == ["A", "C"]
    assert store.get_reminder(a.id).list_id == inbox


# ---------------------------------------------------------------------------
# Subtasks
# ---------------------------------------------------------------------------


async def test_subtasks(store: ReminderStore, inbox: str) -> None:
    parent = store.async_create_reminder(inbox, "Pak kuffert")
    one = store.async_create_reminder(inbox, "Tandbørste", parent_id=parent.id)
    two = store.async_create_reminder(inbox, "Oplader", parent_id=parent.id)
    other = store.async_create_reminder(inbox, "Andet")

    assert titles(store.subtasks(parent.id)) == ["Tandbørste", "Oplader"]
    assert [item.order for item in store.subtasks(parent.id)] == [0, 1]
    # Subtasks are ordered independently from top-level reminders.
    assert titles(store.reminders(inbox, parent_id=None)) == ["Pak kuffert", "Andet"]
    assert [item.order for item in store.reminders(inbox, parent_id=None)] == [0, 1]

    store.async_move_reminder(two.id, previous_id=None)
    assert titles(store.subtasks(parent.id)) == ["Oplader", "Tandbørste"]

    # Promote a subtask to top-level, then demote another reminder.
    store.async_move_reminder(one.id, parent_id=None, previous_id=parent.id)
    assert titles(store.reminders(inbox, parent_id=None)) == [
        "Pak kuffert",
        "Tandbørste",
        "Andet",
    ]
    store.async_move_reminder(other.id, parent_id=parent.id, previous_id=two.id)
    assert titles(store.subtasks(parent.id)) == ["Oplader", "Andet"]


async def test_subtask_rules(store: ReminderStore, inbox: str) -> None:
    groceries = store.lists()[1].id
    parent = store.async_create_reminder(inbox, "Parent")
    child = store.async_create_reminder(inbox, "Child", parent_id=parent.id)
    other = store.async_create_reminder(inbox, "Other")

    with pytest.raises(ReminderValidationError, match="cannot have subtasks"):
        store.async_create_reminder(inbox, "Grandchild", parent_id=child.id)
    with pytest.raises(ReminderValidationError, match="parent's list"):
        store.async_create_reminder(groceries, "X", parent_id=parent.id)
    with pytest.raises(ReminderValidationError, match="own parent"):
        store.async_move_reminder(other.id, parent_id=other.id)
    with pytest.raises(ReminderValidationError, match="with subtasks"):
        store.async_move_reminder(parent.id, parent_id=other.id)


async def test_subtasks_follow_parent_to_other_list(
    store: ReminderStore, inbox: str
) -> None:
    groceries = store.lists()[1].id
    parent = store.async_create_reminder(inbox, "Fest")
    store.async_create_reminder(inbox, "Chips", parent_id=parent.id)
    store.async_create_reminder(inbox, "Sodavand", parent_id=parent.id)

    store.async_move_reminder(parent.id, list_id=groceries)
    assert store.reminders(inbox) == []
    assert titles(store.subtasks(parent.id)) == ["Chips", "Sodavand"]
    assert all(item.list_id == groceries for item in store.subtasks(parent.id))


async def test_subtask_moved_to_other_list_becomes_top_level(
    store: ReminderStore, inbox: str
) -> None:
    groceries = store.lists()[1].id
    parent = store.async_create_reminder(inbox, "Fest")
    chips = store.async_create_reminder(inbox, "Chips", parent_id=parent.id)

    moved = store.async_move_reminder(chips.id, list_id=groceries)
    assert moved.parent_id is None
    assert store.subtasks(parent.id) == []


async def test_deleting_parent_deletes_subtasks(
    store: ReminderStore, inbox: str
) -> None:
    parent = store.async_create_reminder(inbox, "Parent")
    child = store.async_create_reminder(inbox, "Child", parent_id=parent.id)
    store.async_create_reminder(inbox, "Other")

    store.async_delete_reminder(parent.id)
    with pytest.raises(ReminderNotFoundError):
        store.get_reminder(child.id)
    assert titles(store.reminders(inbox)) == ["Other"]
    assert store.reminders(inbox)[0].order == 0


async def test_completing_parent_completes_subtasks(
    store: ReminderStore, inbox: str
) -> None:
    parent = store.async_create_reminder(inbox, "Parent")
    child = store.async_create_reminder(inbox, "Child", parent_id=parent.id)

    assert store.async_set_completed(parent.id) is None
    assert store.get_reminder(parent.id).completed
    assert store.get_reminder(child.id).completed
    assert store.get_reminder(child.id).completed_at is not None


# ---------------------------------------------------------------------------
# Completion and recurrence
# ---------------------------------------------------------------------------


async def test_complete_and_uncomplete(store: ReminderStore, inbox: str) -> None:
    reminder = store.async_create_reminder(inbox, "A")
    store.async_set_completed(reminder.id)
    done = store.get_reminder(reminder.id)
    assert done.completed
    assert done.completed_at is not None

    # Completing twice is a no-op.
    assert store.async_set_completed(reminder.id) is None
    assert store.get_reminder(reminder.id).completed_at == done.completed_at

    store.async_set_completed(reminder.id, completed=False)
    undone = store.get_reminder(reminder.id)
    assert not undone.completed
    assert undone.completed_at is None


async def test_completing_recurring_creates_next_occurrence(
    store: ReminderStore, inbox: str
) -> None:
    tz = dt_util.get_default_time_zone()
    first = store.async_create_reminder(inbox, "Først")
    reminder = store.async_create_reminder(
        inbox,
        "Tag skraldespanden ud",
        due=datetime(2027, 1, 4, 19, 0, tzinfo=tz),
        recurrence="FREQ=WEEKLY;BYDAY=MO",
        flagged=True,
        tags=["hjem"],
    )
    sub = store.async_create_reminder(inbox, "Papir", parent_id=reminder.id)
    store.async_create_reminder(inbox, "Sidst")

    next_one = store.async_set_completed(reminder.id)
    assert next_one is not None
    assert next_one.id != reminder.id
    assert next_one.due == datetime(2027, 1, 11, 19, 0, tzinfo=tz)
    assert next_one.recurrence == "FREQ=WEEKLY;BYDAY=MO"
    assert next_one.flagged
    assert next_one.tags == ("hjem",)
    assert not next_one.completed

    done = store.get_reminder(reminder.id)
    assert done.completed
    assert done.recurrence is None  # The series continues on the new reminder.
    assert store.get_reminder(sub.id).completed

    # The new occurrence sits right after the completed one.
    assert titles(store.reminders(inbox, parent_id=None)) == [
        "Først",
        "Tag skraldespanden ud",
        "Tag skraldespanden ud",
        "Sidst",
    ]
    assert store.reminders(inbox, parent_id=None)[0].id == first.id
    # Subtasks are copied fresh.
    (copied,) = store.subtasks(next_one.id)
    assert copied.title == "Papir"
    assert not copied.completed
    assert copied.id != sub.id


async def test_recurrence_with_count_ends(store: ReminderStore, inbox: str) -> None:
    reminder = store.async_create_reminder(
        inbox, "Kur", due=date(2027, 3, 1), recurrence="FREQ=DAILY;COUNT=3"
    )
    second = store.async_set_completed(reminder.id)
    assert second is not None
    assert second.due == date(2027, 3, 2)
    assert second.recurrence == "FREQ=DAILY;COUNT=2"
    third = store.async_set_completed(second.id)
    assert third is not None
    assert third.due == date(2027, 3, 3)
    assert store.async_set_completed(third.id) is None
    assert len(store.reminders(inbox)) == 3
    assert all(item.completed for item in store.reminders(inbox))
