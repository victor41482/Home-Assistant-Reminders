"""Shared definitions of "today", "overdue" and "flagged".

They match the smart lists of the card, so a sensor and the card's tile
always show the same number. Subtasks count like other reminders.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta

from homeassistant.util import dt as dt_util

from .models import Reminder
from .store import ReminderStore


def due_day(reminder: Reminder) -> date | None:
    """Return the local day a reminder is due, or None."""
    due = reminder.due
    if due is None:
        return None
    return dt_util.as_local(due).date() if isinstance(due, datetime) else due


def is_overdue(reminder: Reminder, now: datetime) -> bool:
    """All-day: due before today. Timed: due time has passed."""
    if reminder.completed or reminder.due is None:
        return False
    if isinstance(reminder.due, datetime):
        return reminder.due < now
    return reminder.due < now.date()


def is_today(reminder: Reminder, now: datetime) -> bool:
    """Open and due today or earlier (overdue included), as the card's "I dag"."""
    day = due_day(reminder)
    return not reminder.completed and day is not None and day <= now.date()


def is_flagged(reminder: Reminder, now: datetime) -> bool:
    """Open and flagged."""
    return not reminder.completed and reminder.flagged


def sort_key(reminder: Reminder) -> datetime:
    """Order by due moment; all-day reminders first on their day."""
    due = reminder.due
    if isinstance(due, datetime):
        return dt_util.as_local(due)
    day = due or date.max
    return datetime.combine(day, time.min, dt_util.get_default_time_zone())


def next_change(store: ReminderStore, now: datetime) -> datetime:
    """Return when the counts can change without a store change.

    That is the next local midnight or the next timed due value, whichever
    comes first.
    """
    midnight = dt_util.start_of_local_day(now.date() + timedelta(days=1))
    upcoming = [
        r.due
        for r in store.reminders()
        if not r.completed and isinstance(r.due, datetime) and r.due > now
    ]
    return min([midnight, *upcoming])
