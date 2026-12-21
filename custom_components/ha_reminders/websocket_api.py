"""WebSocket API used by the card.

All commands are prefixed ``ha_reminders/``. ``ha_reminders/subscribe``
sends the full data set once and again after every change, which keeps the
card simple and is cheap at the size of a personal reminder collection.
"""

from __future__ import annotations

from collections.abc import Callable
from functools import wraps
from typing import Any, Final

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
import probatio

from .errors import ReminderError
from .models import (
    FilterDue,
    FilterQuery,
    LocationEvent,
    LocationTrigger,
    Priority,
    TemplateItem,
    due_from_str,
)
from .services import get_store
from .store import ReminderStore

PREFIX: Final = "ha_reminders"


def _due(value: Any) -> Any:
    """Validate a due value: ISO date, ISO datetime or None."""
    if value is None:
        return None
    try:
        return due_from_str(cv.string(value))
    except ValueError as err:
        raise probatio.Invalid(f"Invalid due value: {value}") from err


def _location_trigger(value: Any) -> LocationTrigger | None:
    if value is None:
        return None
    data = probatio.Schema(
        {
            probatio.Required("zone"): cv.entity_id,
            probatio.Optional("event", default=LocationEvent.ENTER.value): probatio.In(
                [event.value for event in LocationEvent]
            ),
            probatio.Optional("person"): probatio.Any(None, cv.entity_id),
        }
    )(value)
    return LocationTrigger.from_dict(data)


_OPTIONAL_ID = probatio.Any(None, cv.string)

# Reminder fields that can be set on create and update. On update, a key that
# is present with value None clears the field.
_REMINDER_FIELDS: dict[Any, Any] = {
    probatio.Optional("notes"): probatio.Any(None, str),
    probatio.Optional("due"): _due,
    probatio.Optional("priority"): probatio.In([p.value for p in Priority]),
    probatio.Optional("flagged"): bool,
    probatio.Optional("tags"): [cv.string],
    probatio.Optional("url"): probatio.Any(None, str),
    probatio.Optional("recurrence"): probatio.Any(None, cv.string),
    probatio.Optional("location_trigger"): _location_trigger,
    probatio.Optional("section_id"): _OPTIONAL_ID,
    probatio.Optional("early_alert"): probatio.Any(
        None, probatio.All(int, probatio.Range(min=0))
    ),
}


@callback
def async_setup_websocket_api(hass: HomeAssistant) -> None:
    """Register WebSocket commands."""
    for command in (
        ws_data,
        ws_subscribe,
        ws_list_create,
        ws_list_update,
        ws_list_delete,
        ws_list_move,
        ws_section_create,
        ws_section_update,
        ws_section_delete,
        ws_section_move,
        ws_reminder_create,
        ws_reminder_update,
        ws_reminder_delete,
        ws_reminder_move,
        ws_reminder_complete,
        ws_template_create,
        ws_template_delete,
        ws_template_apply,
        ws_filter_create,
        ws_filter_update,
        ws_filter_delete,
    ):
        websocket_api.async_register_command(hass, command)


def snapshot(store: ReminderStore) -> dict[str, Any]:
    """Return all lists and reminders as JSON-compatible data."""
    return {
        "lists": [item.to_dict() for item in store.lists()],
        "reminders": [item.to_dict() for item in store.reminders()],
        "templates": [item.to_dict() for item in store.templates()],
        "filters": [item.to_dict() for item in store.filters()],
    }


type _Handler = Callable[
    [HomeAssistant, websocket_api.ActiveConnection, dict[str, Any], ReminderStore],
    Any,
]


def _with_store(
    func: _Handler,
) -> Callable[[HomeAssistant, websocket_api.ActiveConnection, dict[str, Any]], None]:
    """Pass the store to the handler and turn our errors into WS errors."""

    @wraps(func)
    @callback
    def wrapper(
        hass: HomeAssistant,
        connection: websocket_api.ActiveConnection,
        msg: dict[str, Any],
    ) -> None:
        try:
            store = get_store(hass)
            result = func(hass, connection, msg, store)
        except ReminderError as err:
            connection.send_error(
                msg["id"],
                err.translation_key or "error",
                str(err),
                translation_key=err.translation_key,
                translation_domain=err.translation_domain,
                translation_placeholders=err.translation_placeholders,
            )
            return
        except HomeAssistantError as err:
            connection.send_error(msg["id"], "not_loaded", str(err))
            return
        if result is not _NO_RESULT:
            connection.send_result(msg["id"], result)

    return wrapper


_NO_RESULT: Final = object()


# ---------------------------------------------------------------------------
# Read
# ---------------------------------------------------------------------------


@websocket_api.websocket_command({probatio.Required("type"): f"{PREFIX}/data"})
@_with_store
def ws_data(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Return all lists and reminders."""
    return snapshot(store)


@websocket_api.websocket_command({probatio.Required("type"): f"{PREFIX}/subscribe"})
@_with_store
def ws_subscribe(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> object:
    """Send all data now and after every change."""
    msg_id = msg["id"]

    @callback
    def _send() -> None:
        connection.send_message(websocket_api.event_message(msg_id, snapshot(store)))

    connection.subscriptions[msg_id] = store.async_add_listener(_send)
    connection.send_result(msg_id)
    _send()
    return _NO_RESULT


# ---------------------------------------------------------------------------
# Lists
# ---------------------------------------------------------------------------


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/list/create",
        probatio.Required("name"): cv.string,
        probatio.Optional("color"): cv.string,
        probatio.Optional("icon"): cv.icon,
    }
)
@_with_store
def ws_list_create(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Create a list."""
    kwargs = {key: msg[key] for key in ("color", "icon") if key in msg}
    return store.async_create_list(msg["name"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/list/update",
        probatio.Required("list_id"): cv.string,
        probatio.Optional("name"): cv.string,
        probatio.Optional("color"): cv.string,
        probatio.Optional("icon"): cv.icon,
    }
)
@_with_store
def ws_list_update(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Rename or restyle a list."""
    kwargs = {key: msg[key] for key in ("name", "color", "icon") if key in msg}
    return store.async_update_list(msg["list_id"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/list/delete",
        probatio.Required("list_id"): cv.string,
    }
)
@_with_store
def ws_list_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Delete a list and its reminders."""
    store.async_delete_list(msg["list_id"])


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/list/move",
        probatio.Required("list_id"): cv.string,
        probatio.Optional("previous_id"): _OPTIONAL_ID,
    }
)
@_with_store
def ws_list_move(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Move a list after ``previous_id`` (None = first)."""
    store.async_move_list(msg["list_id"], msg.get("previous_id"))


# ---------------------------------------------------------------------------
# Sections
# ---------------------------------------------------------------------------


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/section/create",
        probatio.Required("list_id"): cv.string,
        probatio.Required("name"): cv.string,
        probatio.Optional("previous_id"): _OPTIONAL_ID,
    }
)
@_with_store
def ws_section_create(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Add a section to a list."""
    kwargs = {"previous_id": msg["previous_id"]} if "previous_id" in msg else {}
    return store.async_create_section(msg["list_id"], msg["name"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/section/update",
        probatio.Required("list_id"): cv.string,
        probatio.Required("section_id"): cv.string,
        probatio.Required("name"): cv.string,
    }
)
@_with_store
def ws_section_update(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Rename a section."""
    return store.async_update_section(
        msg["list_id"], msg["section_id"], name=msg["name"]
    ).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/section/delete",
        probatio.Required("list_id"): cv.string,
        probatio.Required("section_id"): cv.string,
    }
)
@_with_store
def ws_section_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Delete a section; its reminders stay in the list."""
    store.async_delete_section(msg["list_id"], msg["section_id"])


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/section/move",
        probatio.Required("list_id"): cv.string,
        probatio.Required("section_id"): cv.string,
        probatio.Optional("previous_id"): _OPTIONAL_ID,
    }
)
@_with_store
def ws_section_move(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Move a section after ``previous_id`` (None = first)."""
    store.async_move_section(msg["list_id"], msg["section_id"], msg.get("previous_id"))


# ---------------------------------------------------------------------------
# Reminders
# ---------------------------------------------------------------------------


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/reminder/create",
        probatio.Required("list_id"): cv.string,
        probatio.Required("title"): cv.string,
        probatio.Optional("parent_id"): _OPTIONAL_ID,
        probatio.Optional("previous_id"): _OPTIONAL_ID,
        **_REMINDER_FIELDS,
    }
)
@_with_store
def ws_reminder_create(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Create a reminder (at the bottom unless ``previous_id`` is given)."""
    kwargs = {
        key: value
        for key, value in msg.items()
        if key not in ("id", "type", "list_id", "title") and value is not None
    }
    if "previous_id" in msg:
        kwargs["previous_id"] = msg["previous_id"]
    return store.async_create_reminder(msg["list_id"], msg["title"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/reminder/update",
        probatio.Required("reminder_id"): cv.string,
        probatio.Optional("title"): cv.string,
        **_REMINDER_FIELDS,
    }
)
@_with_store
def ws_reminder_update(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Update the given fields; a field set to None is cleared."""
    kwargs = {
        key: value
        for key, value in msg.items()
        if key not in ("id", "type", "reminder_id")
    }
    if "tags" in kwargs and kwargs["tags"] is None:
        kwargs["tags"] = ()
    return store.async_update_reminder(msg["reminder_id"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/reminder/delete",
        probatio.Required("reminder_id"): cv.string,
    }
)
@_with_store
def ws_reminder_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Delete a reminder and its subtasks."""
    store.async_delete_reminder(msg["reminder_id"])


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/reminder/move",
        probatio.Required("reminder_id"): cv.string,
        probatio.Optional("list_id"): cv.string,
        probatio.Optional("parent_id"): _OPTIONAL_ID,
        probatio.Optional("previous_id"): _OPTIONAL_ID,
        probatio.Optional("section_id"): _OPTIONAL_ID,
    }
)
@_with_store
def ws_reminder_move(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Move a reminder (position, list and/or parent)."""
    kwargs: dict[str, Any] = {"previous_id": msg.get("previous_id")}
    if "list_id" in msg:
        kwargs["list_id"] = msg["list_id"]
    for key in ("parent_id", "section_id"):
        if key in msg:
            kwargs[key] = msg[key]
    return store.async_move_reminder(msg["reminder_id"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/reminder/complete",
        probatio.Required("reminder_id"): cv.string,
        probatio.Optional("completed", default=True): bool,
    }
)
@_with_store
def ws_reminder_complete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Complete or reopen a reminder; returns the next occurrence, if any."""
    next_reminder = store.async_set_completed(msg["reminder_id"], msg["completed"])
    return {
        "reminder": store.get_reminder(msg["reminder_id"]).to_dict(),
        "next": next_reminder.to_dict() if next_reminder else None,
    }


# ---------------------------------------------------------------------------
# Templates
# ---------------------------------------------------------------------------


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/template/create",
        probatio.Required("name"): cv.string,
        # Save an existing list as a template ...
        probatio.Optional("list_id"): cv.string,
        # ... or give the content directly.
        probatio.Optional("color"): cv.string,
        probatio.Optional("icon"): cv.icon,
        probatio.Optional("sections"): [cv.string],
        probatio.Optional("items"): [
            {
                probatio.Required("title"): cv.string,
                probatio.Optional("notes"): probatio.Any(None, str),
                probatio.Optional("priority"): probatio.In([p.value for p in Priority]),
                probatio.Optional("flagged"): bool,
                probatio.Optional("tags"): [cv.string],
                probatio.Optional("section"): _OPTIONAL_ID,
                probatio.Optional("subtasks"): [cv.string],
            }
        ],
    }
)
@_with_store
def ws_template_create(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Save a list as a template, or create a template from content."""
    if "list_id" in msg:
        return store.async_create_template_from_list(
            msg["list_id"], msg["name"]
        ).to_dict()
    kwargs = {key: msg[key] for key in ("color", "icon", "sections") if key in msg}
    items = [TemplateItem.from_dict(item) for item in msg.get("items", [])]
    return store.async_create_template(msg["name"], items=items, **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/template/delete",
        probatio.Required("template_id"): cv.string,
    }
)
@_with_store
def ws_template_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Delete a template."""
    store.async_delete_template(msg["template_id"])


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/template/apply",
        probatio.Required("template_id"): cv.string,
        probatio.Optional("name"): cv.string,
    }
)
@_with_store
def ws_template_apply(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Create a new list from a template."""
    return store.async_apply_template(msg["template_id"], msg.get("name")).to_dict()


# ---------------------------------------------------------------------------
# Saved filters
# ---------------------------------------------------------------------------

_QUERY = {
    probatio.Optional("list_ids"): [cv.string],
    probatio.Optional("tags"): [cv.string],
    probatio.Optional("due"): probatio.In([d.value for d in FilterDue]),
    probatio.Optional("flagged"): probatio.Any(None, bool),
    probatio.Optional("min_priority"): probatio.In([p.value for p in Priority]),
}


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/filter/create",
        probatio.Required("name"): cv.string,
        probatio.Required("query"): _QUERY,
        probatio.Optional("color"): cv.string,
        probatio.Optional("icon"): cv.icon,
    }
)
@_with_store
def ws_filter_create(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Create a saved filter (a user-defined smart list)."""
    kwargs = {key: msg[key] for key in ("color", "icon") if key in msg}
    return store.async_create_filter(
        msg["name"], FilterQuery.from_dict(msg["query"]), **kwargs
    ).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/filter/update",
        probatio.Required("filter_id"): cv.string,
        probatio.Optional("name"): cv.string,
        probatio.Optional("color"): cv.string,
        probatio.Optional("icon"): cv.icon,
        probatio.Optional("query"): _QUERY,
    }
)
@_with_store
def ws_filter_update(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> dict[str, Any]:
    """Change a saved filter."""
    kwargs: dict[str, Any] = {
        key: msg[key] for key in ("name", "color", "icon") if key in msg
    }
    if "query" in msg:
        kwargs["query"] = FilterQuery.from_dict(msg["query"])
    return store.async_update_filter(msg["filter_id"], **kwargs).to_dict()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{PREFIX}/filter/delete",
        probatio.Required("filter_id"): cv.string,
    }
)
@_with_store
def ws_filter_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    store: ReminderStore,
) -> None:
    """Delete a saved filter."""
    store.async_delete_filter(msg["filter_id"])
