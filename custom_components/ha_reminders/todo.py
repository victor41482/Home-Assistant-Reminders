"""To-do platform: one ``todo`` entity per reminder list.

Only top-level reminders are exposed as to-do items, because the ``todo``
domain has no notion of subtasks. Subtasks are available through the
WebSocket API and the card.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.components.todo import (
    TodoItem,
    TodoItemStatus,
    TodoListEntity,
    TodoListEntityFeature,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import HaRemindersConfigEntry
from .const import DOMAIN
from .models import Reminder
from .store import ReminderStore

PARALLEL_UPDATES = 0


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HaRemindersConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Create a to-do entity per list and keep them in sync with the store."""
    store = entry.runtime_data
    known: set[str] = set()

    @callback
    def _sync_lists() -> None:
        current = {item.id for item in store.lists()}
        if added := current - known:
            known.update(added)
            async_add_entities(
                ReminderTodoListEntity(entry, store, list_id) for list_id in added
            )
        if removed := known - current:
            known.difference_update(removed)
            registry = er.async_get(hass)
            for list_id in removed:
                if entity_id := registry.async_get_entity_id(
                    "todo", DOMAIN, _unique_id(entry, list_id)
                ):
                    registry.async_remove(entity_id)

    _sync_lists()
    entry.async_on_unload(store.async_add_listener(_sync_lists))


def _unique_id(entry: HaRemindersConfigEntry, list_id: str) -> str:
    return f"{entry.entry_id}_{list_id}"


def _to_todo_item(reminder: Reminder) -> TodoItem:
    return TodoItem(
        uid=reminder.id,
        summary=reminder.title,
        status=(
            TodoItemStatus.COMPLETED
            if reminder.completed
            else TodoItemStatus.NEEDS_ACTION
        ),
        due=reminder.due,
        description=reminder.notes or None,
        completed=reminder.completed_at,
    )


class ReminderTodoListEntity(TodoListEntity):
    """A reminder list exposed as a to-do list."""

    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
        | TodoListEntityFeature.MOVE_TODO_ITEM
        | TodoListEntityFeature.SET_DUE_DATE_ON_ITEM
        | TodoListEntityFeature.SET_DUE_DATETIME_ON_ITEM
        | TodoListEntityFeature.SET_DESCRIPTION_ON_ITEM
    )

    def __init__(
        self, entry: HaRemindersConfigEntry, store: ReminderStore, list_id: str
    ) -> None:
        """Initialize the entity."""
        self._store = store
        self._list_id = list_id
        self._attr_unique_id = _unique_id(entry, list_id)
        self._refresh()

    @callback
    def _refresh(self) -> None:
        reminder_list = self._store.get_list(self._list_id)
        self._attr_name = reminder_list.name
        self._attr_icon = reminder_list.icon
        self._attr_extra_state_attributes = {
            "list_id": reminder_list.id,
            "color": reminder_list.color,
        }
        self._attr_todo_items = [
            _to_todo_item(reminder)
            for reminder in self._store.reminders(self._list_id, parent_id=None)
        ]

    async def async_added_to_hass(self) -> None:
        """Follow store changes."""
        await super().async_added_to_hass()
        self.async_on_remove(self._store.async_add_listener(self._handle_change))

    @callback
    def _handle_change(self) -> None:
        if self._list_id not in {item.id for item in self._store.lists()}:
            return  # The list was deleted; the platform removes this entity.
        self._refresh()
        self.async_write_ha_state()

    async def async_create_todo_item(self, item: TodoItem) -> None:
        """Add a reminder to the list."""
        reminder = self._store.async_create_reminder(
            self._list_id,
            item.summary or "",
            notes=item.description or "",
            due=item.due,
        )
        if item.status == TodoItemStatus.COMPLETED:
            self._store.async_set_completed(reminder.id)

    async def async_update_todo_item(self, item: TodoItem) -> None:
        """Update a reminder. ``item`` holds every field, not only changes."""
        assert item.uid is not None
        reminder = self._store.get_reminder(item.uid)
        changes: dict[str, Any] = {}
        if item.summary is not None and item.summary != reminder.title:
            changes["title"] = item.summary
        if (item.description or "") != reminder.notes:
            changes["notes"] = item.description or ""
        if not _same_due(item.due, reminder.due):
            changes["due"] = item.due
            if item.due is None and reminder.recurrence:
                # Without a due date there is nothing to repeat from.
                changes["recurrence"] = None
        if changes:
            self._store.async_update_reminder(item.uid, **changes)
        if item.status is not None:
            completed = item.status == TodoItemStatus.COMPLETED
            if completed != reminder.completed:
                self._store.async_set_completed(item.uid, completed)

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        """Delete reminders (and their subtasks)."""
        for uid in uids:  # Fail before deleting anything if an id is unknown.
            self._store.get_reminder(uid)
        for uid in uids:
            self._store.async_delete_reminder(uid)

    async def async_move_todo_item(
        self, uid: str, previous_uid: str | None = None
    ) -> None:
        """Re-order a reminder within the list."""
        self._store.async_move_reminder(
            uid, list_id=self._list_id, previous_id=previous_uid
        )


def _same_due(a: object, b: object) -> bool:
    """Compare due values; a date never equals a datetime."""
    if isinstance(a, datetime) != isinstance(b, datetime):
        return False
    return a == b
