"""Recurrence (RRULE) handling.

A reminder stores an RRULE without DTSTART; its ``due`` value is the start
of the series. When a recurring reminder is completed the next occurrence is
computed from the current due value. Rules are evaluated in local wall-clock
time, so "every day at 08:00" stays at 08:00 across DST changes.

``COUNT`` is carried forward by decrementing it on every new occurrence, so a
rule with ``COUNT=3`` produces the original reminder plus two more.
"""

from __future__ import annotations

from datetime import date, datetime, time, tzinfo
import re

from dateutil.rrule import rrule, rrulestr
from homeassistant.util import dt as dt_util

from .models import Due

_COUNT_RE = re.compile(r"(?<![A-Z])COUNT=(\d+)", re.IGNORECASE)
_UNTIL_RE = re.compile(r"(?<![A-Z])UNTIL=([0-9TZ]+)", re.IGNORECASE)
_FORBIDDEN_RE = re.compile(r"(DTSTART|RDATE|EXDATE|EXRULE)", re.IGNORECASE)


class InvalidRecurrenceError(ValueError):
    """Raised for an RRULE that cannot be used."""


def normalize_rule(rule: str) -> str:
    """Return a canonical RRULE string (no ``RRULE:`` prefix, upper-case)."""
    rule = rule.strip()
    if rule.upper().startswith("RRULE:"):
        rule = rule[len("RRULE:") :]
    return rule.strip().upper()


def validate_rule(rule: str, due: Due) -> str:
    """Validate ``rule`` against a due value and return it normalized."""
    rule = normalize_rule(rule)
    if not rule:
        raise InvalidRecurrenceError("Empty recurrence rule")
    if "\n" in rule or _FORBIDDEN_RE.search(rule):
        raise InvalidRecurrenceError("Only a single RRULE without DTSTART is allowed")
    if "FREQ=" not in rule:
        raise InvalidRecurrenceError("Recurrence rule must contain FREQ")
    if (match := _COUNT_RE.search(rule)) and int(match.group(1)) < 1:
        raise InvalidRecurrenceError("COUNT must be at least 1")
    try:
        tz = dt_util.get_default_time_zone()
        _build(rule, _local_naive_start(due, tz), tz)
    except (ValueError, TypeError) as err:
        raise InvalidRecurrenceError(f"Invalid recurrence rule: {err}") from err
    return rule


def next_occurrence(
    rule: str, due: Due, tz: tzinfo | None = None
) -> tuple[Due, str] | None:
    """Return ``(next_due, next_rule)`` after ``due``, or None if the series ended.

    ``next_rule`` equals ``rule`` except that ``COUNT`` is decremented.
    """
    tz = tz or dt_util.get_default_time_zone()
    rule = normalize_rule(rule)

    count_match = _COUNT_RE.search(rule)
    if count_match and int(count_match.group(1)) <= 1:
        return None

    start = _local_naive_start(due, tz)
    after = _build(rule, start, tz).after(start, inc=False)
    if after is None:
        return None

    next_due = after.replace(tzinfo=tz) if isinstance(due, datetime) else after.date()

    if count_match:
        remaining = int(count_match.group(1)) - 1
        rule = _COUNT_RE.sub(f"COUNT={remaining}", rule, count=1)
    return next_due, rule


def _local_naive_start(due: Due, tz: tzinfo) -> datetime:
    """Return the series start as naive local wall-clock time."""
    if isinstance(due, datetime):
        return due.astimezone(tz).replace(tzinfo=None)
    if isinstance(due, date):
        return datetime.combine(due, time())
    raise InvalidRecurrenceError("A recurring reminder needs a due date")


def _build(rule: str, start: datetime, tz: tzinfo) -> rrule:
    """Build a dateutil rrule with a naive start.

    A UTC ``UNTIL`` (``...Z``) is converted to naive local time, since
    dateutil refuses to mix aware and naive values.
    """

    def _localize_until(match: re.Match[str]) -> str:
        value = match.group(1)
        if not value.upper().endswith("Z"):
            return match.group(0)
        until = datetime.strptime(value.upper(), "%Y%m%dT%H%M%SZ").replace(
            tzinfo=dt_util.UTC
        )
        local = until.astimezone(tz).replace(tzinfo=None)
        return f"UNTIL={local:%Y%m%dT%H%M%S}"

    rule = _UNTIL_RE.sub(_localize_until, rule)
    result = rrulestr(rule, dtstart=start)
    if not isinstance(result, rrule):
        raise InvalidRecurrenceError("Only a single RRULE is supported")
    return result
