from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from custom_components.ha_reminders.recurrence import (
    InvalidRecurrenceError,
    next_occurrence,
    normalize_rule,
    validate_rule,
)

CPH = ZoneInfo("Europe/Copenhagen")


@pytest.mark.parametrize(
    ("rule", "due", "expected"),
    [
        ("FREQ=DAILY", date(2027, 1, 31), date(2027, 2, 1)),
        ("FREQ=WEEKLY;INTERVAL=2", date(2027, 1, 4), date(2027, 1, 18)),
        ("FREQ=WEEKLY;BYDAY=MO,TH", date(2027, 1, 4), date(2027, 1, 7)),
        ("FREQ=MONTHLY;BYMONTHDAY=-1", date(2027, 1, 31), date(2027, 2, 28)),
        ("FREQ=YEARLY", date(2028, 2, 29), date(2032, 2, 29)),
        ("FREQ=DAILY;UNTIL=20270102", date(2027, 1, 1), date(2027, 1, 2)),
    ],
)
def test_next_occurrence_dates(rule: str, due: date, expected: date) -> None:
    result = next_occurrence(rule, due, CPH)
    assert result is not None
    assert result[0] == expected
    assert not isinstance(result[0], datetime)


def test_keeps_wall_clock_time_across_dst() -> None:
    # Denmark switches to summer time on 28 March 2027.
    due = datetime(2027, 3, 27, 8, 0, tzinfo=CPH)
    result = next_occurrence("FREQ=DAILY", due, CPH)
    assert result is not None
    next_due = result[0]
    assert isinstance(next_due, datetime)
    assert next_due == datetime(2027, 3, 28, 8, 0, tzinfo=CPH)
    assert next_due.utcoffset() != due.utcoffset()


def test_due_in_other_timezone_uses_local_wall_clock() -> None:
    due = datetime(2027, 1, 4, 7, 0, tzinfo=ZoneInfo("UTC"))  # 08:00 in Copenhagen
    result = next_occurrence("FREQ=DAILY", due, CPH)
    assert result is not None
    assert result[0] == datetime(2027, 1, 5, 8, 0, tzinfo=CPH)


def test_until_ends_series() -> None:
    assert next_occurrence("FREQ=DAILY;UNTIL=20270101", date(2027, 1, 1), CPH) is None
    due = datetime(2027, 1, 1, 8, 0, tzinfo=CPH)
    # UNTIL in UTC, 07:30Z = 08:30 local: next day is past UNTIL.
    assert next_occurrence("FREQ=DAILY;UNTIL=20270101T073000Z", due, CPH) is None
    assert next_occurrence("FREQ=DAILY;UNTIL=20270102T073000Z", due, CPH) is not None


def test_count_is_decremented() -> None:
    assert next_occurrence("FREQ=DAILY;COUNT=2", date(2027, 1, 1), CPH) == (
        date(2027, 1, 2),
        "FREQ=DAILY;COUNT=1",
    )
    assert next_occurrence("FREQ=DAILY;COUNT=1", date(2027, 1, 1), CPH) is None


def test_normalize_rule() -> None:
    assert normalize_rule(" rrule:freq=weekly;byday=mo ") == "FREQ=WEEKLY;BYDAY=MO"


@pytest.mark.parametrize(
    "rule",
    ["", "BYDAY=MO", "FREQ=DAILY;COUNT=0", "FREQ=NEVER", "EXDATE:20270101"],
)
def test_invalid_rules(rule: str) -> None:
    with pytest.raises(InvalidRecurrenceError):
        validate_rule(rule, date(2027, 1, 1))
