"""Services for HA Reminders: add, complete, snooze, flag, move and templates."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any, Final

from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
    callback,
)
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv, entity_registry as er
from homeassistant.util import dt as dt_util
import probatio

from .const import CONF_SNOOZE_MINUTES, DOMAIN
from .errors import ListNotFoundError, ReminderValidationError
from .models import Due, Priority
from .store import ReminderStore

SERVICE_ADD: Final = "add"
SERVICE_COMPLETE: Final = "complete"
SERVICE_SNOOZE: Final = "snooze"
SERVICE_FLAG: Final = "flag"
SERVICE_MOVE: Final = "move"
SERVICE_APPLY_TEMPLATE: Final = "apply_template"

ATTR_LIST: Final = "list"
ATTR_REMINDER_ID: Final = "reminder_id"
ATTR_TITLE: Final = "title"
ATTR_NOTES: Final = "notes"
ATTR_DUE_DATE: Final = "due_date"
ATTR_DUE_DATETIME: Final = "due_datetime"
ATTR_PRIORITY: Final = "priority"
ATTR_FLAGGED: Final = "flagged"
ATTR_TAGS: Final = "tags"
ATTR_URL: Final = "url"
ATTR_RECURRENCE: Final = "recurrence"
ATTR_PARENT_ID: Final = "parent_id"
ATTR_PREVIOUS_ID: Final = "previous_id"
ATTR_COMPLETED: Final = "completed"
ATTR_DURATION: Final = "duration"
ATTR_UNTIL: Final = "until"
ATTR_SECTION: Final = "section"
ATTR_EARLY_ALERT: Final = "early_alert"
ATTR_TEMPLATE: Final = "template"
ATTR_NAME: Final = "name"

DEFAULT_SNOOZE: Final = timedelta(hours=1)

ADD_SCHEMA = probatio.Schema(
    {
        probatio.Optional(ATTR_LIST): cv.string,
        probatio.Required(ATTR_TITLE): cv.string,
        probatio.Optional(ATTR_NOTES): cv.string,
        probatio.Exclusive(ATTR_DUE_DATE, "due"): cv.date,
        probatio.Exclusive(ATTR_DUE_DATETIME, "due"): cv.datetime,
        probatio.Optional(ATTR_PRIORITY): probatio.In([p.value for p in Priority]),
        probatio.Optional(ATTR_FLAGGED): cv.boolean,
        probatio.Optional(ATTR_TAGS): probatio.All(cv.ensure_list, [cv.string]),
        probatio.Optional(ATTR_URL): cv.string,
        probatio.Optional(ATTR_RECURRENCE): cv.string,
        probatio.Optional(ATTR_PARENT_ID): cv.string,
        probatio.Optional(ATTR_SECTION): cv.string,
        probatio.Optional(ATTR_EARLY_ALERT): cv.positive_time_period,
    }
)
COMPLETE_SCHEMA = probatio.Schema(
    {
        probatio.Required(ATTR_REMINDER_ID): cv.string,
        probatio.Optional(ATTR_COMPLETED, default=True): cv.boolean,
    }
)
SNOOZE_SCHEMA = probatio.Schema(
    {
        probatio.Required(ATTR_REMINDER_ID): cv.string,
        probatio.Exclusive(ATTR_DURATION, "snooze"): cv.positive_time_period,
        probatio.Exclusive(ATTR_UNTIL, "snooze"): cv.datetime,
    }
)
FLAG_SCHEMA = probatio.Schema(
    {
        probatio.Required(ATTR_REMINDER_ID): cv.string,
        probatio.Optional(ATTR_FLAGGED, default=True): cv.boolean,
    }
)
MOVE_SCHEMA = probatio.Schema(
    {
        probatio.Required(ATTR_REMINDER_ID): cv.string,
        probatio.Optional(ATTR_LIST): cv.string,
        probatio.Optional(ATTR_PARENT_ID): probatio.Any(None, cv.string),
        probatio.Optional(ATTR_PREVIOUS_ID): probatio.Any(None, cv.string),
    }
)
APPLY_TEMPLATE_SCHEMA = probatio.Schema(
    {
        probatio.Required(ATTR_TEMPLATE): cv.string,
        probatio.Optional(ATTR_NAME): cv.string,
    }
)


def get_store(hass: HomeAssistant) -> ReminderStore:
    """Return the store of the loaded config entry."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="not_loaded"
        )
    return entries[0].runtime_data


def resolve_list(hass: HomeAssistant, store: ReminderStore, value: str) -> str:
    """Resolve a list given as id, name (case-insensitive) or todo entity id."""
    lists = store.lists()
    for item in lists:
        if item.id == value:
            return item.id
    if value.startswith("todo."):
        entry = er.async_get(hass).async_get(value)
        if entry is not None and entry.platform == DOMAIN:
            list_id = entry.unique_id.removeprefix(f"{entry.config_entry_id}_")
            if any(item.id == list_id for item in lists):
                return list_id
    wanted = value.strip().casefold()
    for item in lists:
        if item.name.casefold() == wanted:
            return item.id
    raise ListNotFoundError(value)


def resolve_section(store: ReminderStore, list_id: str, value: str) -> str:
    """Resolve a section of a list given as id or name (case-insensitive)."""
    sections = store.get_list(list_id).sections
    for item in sections:
        if item.id == value:
            return item.id
    wanted = value.strip().casefold()
    for item in sections:
        if item.name.casefold() == wanted:
            return item.id
    raise ReminderValidationError(
        "section_not_found", f"Section {value} not found", section_id=value
    )


def resolve_template(store: ReminderStore, value: str) -> str:
    """Resolve a template given as id or name (case-insensitive)."""
    templates = store.templates()
    for item in templates:
        if item.id == value:
            return item.id
    wanted = value.strip().casefold()
    for item in templates:
        if item.name.casefold() == wanted:
            return item.id
    raise ReminderValidationError(
        "template_not_found", f"Template {value} not found", template_id=value
    )


def _snooze_default(hass: HomeAssistant) -> timedelta:
    """Return the configured snooze duration (same as the Snooze button)."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    minutes = entries[0].options.get(CONF_SNOOZE_MINUTES) if entries else None
    return timedelta(minutes=int(minutes)) if minutes else DEFAULT_SNOOZE


def _localize(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=dt_util.get_default_time_zone())
    return value


def _due_from_call(data: Mapping[str, Any]) -> Due | None:
    if (due_date := data.get(ATTR_DUE_DATE)) is not None:
        return due_date
    if (due_datetime := data.get(ATTR_DUE_DATETIME)) is not None:
        return _localize(due_datetime)
    return None


@callback
def async_setup_services(hass: HomeAssistant) -> None:
    """Register the integration's services."""

    async def add(call: ServiceCall) -> ServiceResponse:
        store = get_store(hass)
        data = call.data
        if ATTR_LIST in data:
            list_id = resolve_list(hass, store, data[ATTR_LIST])
        elif data.get(ATTR_PARENT_ID):
            list_id = store.get_reminder(data[ATTR_PARENT_ID]).list_id
        else:
            lists = store.lists()
            if not lists:
                raise ServiceValidationError(
                    translation_domain=DOMAIN, translation_key="no_lists"
                )
            list_id = lists[0].id
        reminder = store.async_create_reminder(
            list_id,
            data[ATTR_TITLE],
            parent_id=data.get(ATTR_PARENT_ID),
            notes=data.get(ATTR_NOTES, ""),
            due=_due_from_call(data),
            priority=data.get(ATTR_PRIORITY, Priority.NONE),
            flagged=data.get(ATTR_FLAGGED, False),
            tags=data.get(ATTR_TAGS, ()),
            url=data.get(ATTR_URL),
            recurrence=data.get(ATTR_RECURRENCE),
            section_id=(
                resolve_section(store, list_id, data[ATTR_SECTION])
                if ATTR_SECTION in data
                else None
            ),
            early_alert=(
                int(data[ATTR_EARLY_ALERT].total_seconds() // 60)
                if ATTR_EARLY_ALERT in data
                else None
            ),
        )
        return {"reminder": reminder.to_dict()}

    async def complete(call: ServiceCall) -> ServiceResponse:
        store = get_store(hass)
        next_reminder = store.async_set_completed(
            call.data[ATTR_REMINDER_ID], call.data[ATTR_COMPLETED]
        )
        return {
            "reminder": store.get_reminder(call.data[ATTR_REMINDER_ID]).to_dict(),
            "next": next_reminder.to_dict() if next_reminder else None,
        }

    async def snooze(call: ServiceCall) -> ServiceResponse:
        store = get_store(hass)
        if ATTR_UNTIL in call.data:
            until = _localize(call.data[ATTR_UNTIL])
        else:
            until = dt_util.now() + call.data.get(ATTR_DURATION, _snooze_default(hass))
        # The due date stays put, so a repeating series does not drift.
        reminder = store.async_snooze(
            call.data[ATTR_REMINDER_ID], until.replace(microsecond=0)
        )
        return {"reminder": reminder.to_dict()}

    async def flag(call: ServiceCall) -> ServiceResponse:
        store = get_store(hass)
        reminder = store.async_update_reminder(
            call.data[ATTR_REMINDER_ID], flagged=call.data[ATTR_FLAGGED]
        )
        return {"reminder": reminder.to_dict()}

    async def move(call: ServiceCall) -> ServiceResponse:
        store = get_store(hass)
        data = call.data
        kwargs: dict[str, Any] = {"previous_id": data.get(ATTR_PREVIOUS_ID)}
        if ATTR_LIST in data:
            kwargs["list_id"] = resolve_list(hass, store, data[ATTR_LIST])
        if ATTR_PARENT_ID in data:
            kwargs["parent_id"] = data[ATTR_PARENT_ID]
        reminder = store.async_move_reminder(data[ATTR_REMINDER_ID], **kwargs)
        return {"reminder": reminder.to_dict()}

    async def apply_template(call: ServiceCall) -> ServiceResponse:
        store = get_store(hass)
        template_id = resolve_template(store, call.data[ATTR_TEMPLATE])
        created = store.async_apply_template(template_id, call.data.get(ATTR_NAME))
        return {"list": created.to_dict()}

    for name, handler, schema in (
        (SERVICE_ADD, add, ADD_SCHEMA),
        (SERVICE_COMPLETE, complete, COMPLETE_SCHEMA),
        (SERVICE_SNOOZE, snooze, SNOOZE_SCHEMA),
        (SERVICE_FLAG, flag, FLAG_SCHEMA),
        (SERVICE_MOVE, move, MOVE_SCHEMA),
        (SERVICE_APPLY_TEMPLATE, apply_template, APPLY_TEMPLATE_SCHEMA),
    ):
        hass.services.async_register(
            DOMAIN,
            name,
            handler,
            schema=schema,
            supports_response=SupportsResponse.OPTIONAL,
        )
