"""Exceptions for HA Reminders.

Every error carries an English message plus a translation key (see the
``exceptions`` section in strings.json), so the frontend can show it in the
user's language.
"""

from __future__ import annotations

from homeassistant.exceptions import HomeAssistantError, ServiceValidationError

from .const import DOMAIN


class ReminderError(HomeAssistantError):
    """Base error for HA Reminders."""

    def __init__(
        self, translation_key: str, message: str, **placeholders: object
    ) -> None:
        """Initialize with a translation key, an English message and placeholders."""
        super().__init__(
            message,
            translation_domain=DOMAIN,
            translation_key=translation_key,
            translation_placeholders={k: str(v) for k, v in placeholders.items()},
        )


class ListNotFoundError(ReminderError, ServiceValidationError):
    """Raised when a list id does not exist."""

    def __init__(self, list_id: str) -> None:
        """Initialize."""
        super().__init__("list_not_found", f"List {list_id} not found", list_id=list_id)


class ReminderNotFoundError(ReminderError, ServiceValidationError):
    """Raised when a reminder id does not exist."""

    def __init__(self, reminder_id: str) -> None:
        """Initialize."""
        super().__init__(
            "reminder_not_found",
            f"Reminder {reminder_id} not found",
            reminder_id=reminder_id,
        )


class ReminderValidationError(ReminderError, ServiceValidationError):
    """Raised when input is invalid."""
