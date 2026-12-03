"""Parse Danish (and simple English) reminder phrases.

``parse_reminder("at ringe til mor i morgen kl 8", now)`` returns the title
"Ringe til mor" and the due value "tomorrow 08:00". Only the date and time
words are removed from the text; everything else becomes the title.

Supported (Danish):

- days: i dag, i morgen, i overmorgen, (på/næste) mandag ... søndag,
  om N dage/uger, (den) 5. maj, (den) 24/12
- times: kl 8, klokken 8.30, kl. 20:15, halv ni, kvart over 7, kvart i 8,
  i morgen tidlig, i formiddag, i eftermiddag, i aften, i nat
- relative: om 10 minutter, om en time, om en halv time, om et kvarter,
  om 2 timer

A time without a day that has already passed today means this evening when
that fits (``kl 3`` at 10:00 is 15:00), otherwise tomorrow.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
import re

_NUMBERS = {
    "en": 1,
    "et": 1,
    "én": 1,
    "to": 2,
    "tre": 3,
    "fire": 4,
    "fem": 5,
    "seks": 6,
    "syv": 7,
    "otte": 8,
    "ni": 9,
    "ti": 10,
    "elleve": 11,
    "tolv": 12,
    "tretten": 13,
    "fjorten": 14,
    "femten": 15,
    "seksten": 16,
    "sytten": 17,
    "atten": 18,
    "nitten": 19,
    "tyve": 20,
    "tredive": 30,
    "fyrre": 40,
    "halvtreds": 50,
    # English
    "one": 1,
    "a": 1,
    "an": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "fifteen": 15,
    "twenty": 20,
    "thirty": 30,
}

_WEEKDAYS = {
    "mandag": 0,
    "tirsdag": 1,
    "onsdag": 2,
    "torsdag": 3,
    "fredag": 4,
    "lørdag": 5,
    "søndag": 6,
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

_MONTHS = {
    "januar": 1,
    "jan": 1,
    "februar": 2,
    "feb": 2,
    "marts": 3,
    "mar": 3,
    "april": 4,
    "apr": 4,
    "maj": 5,
    "juni": 6,
    "jun": 6,
    "juli": 7,
    "jul": 7,
    "august": 8,
    "aug": 8,
    "september": 9,
    "sep": 9,
    "sept": 9,
    "oktober": 10,
    "okt": 10,
    "november": 11,
    "nov": 11,
    "december": 12,
    "dec": 12,
}

# Default times for parts of the day.
_PARTS_OF_DAY = {
    "tidlig": time(8, 0),
    "formiddag": time(10, 0),
    "eftermiddag": time(15, 0),
    "aften": time(18, 0),
    "nat": time(22, 0),
    "morning": time(9, 0),
    "afternoon": time(15, 0),
    "evening": time(18, 0),
    "tonight": time(20, 0),
}
_PM_PARTS = {"eftermiddag", "aften", "nat", "afternoon", "evening", "tonight"}

_NUM = r"\d{1,2}|" + "|".join(sorted(_NUMBERS, key=len, reverse=True))
_WEEKDAY = "|".join(_WEEKDAYS)
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))


def _num(word: str) -> int:
    word = word.lower()
    return int(word) if word.isdigit() else _NUMBERS[word]


@dataclass
class ParsedReminder:
    """Result of :func:`parse_reminder`."""

    title: str
    due: date | datetime | None


class _Text:
    """Text with matched spans cut out."""

    def __init__(self, text: str) -> None:
        self.text = f" {text.strip()} "

    def take(self, pattern: str) -> re.Match[str] | None:
        match = re.search(
            rf"(?<=\s)(?:{pattern})(?=[\s,.!?])", self.text, re.IGNORECASE | re.UNICODE
        )
        if match:
            self.text = f"{self.text[: match.start()]} {self.text[match.end() :]}"
        return match

    def title(self) -> str:
        text = re.sub(r"\s+", " ", self.text).strip(" ,.!?")
        # Trailing or leading glue words left behind by removed phrases.
        text = re.sub(
            r"\s+(på|den|d\.|kl\.?|klokken|at|on|at|by)$", "", text, flags=re.I
        )
        text = re.sub(r"^(at|to)\s+", "", text, flags=re.I)
        return text[:1].upper() + text[1:]


def _clock(hour: int, minute: int = 0) -> time | None:
    if not (0 <= hour <= 24 and 0 <= minute < 60):
        return None
    return time(hour % 24, minute)


def _take_time(text: _Text) -> tuple[time | None, str | None]:
    """Return (time, part of day) found in the text."""
    found: time | None = None
    if m := text.take(
        r"(?:kl\.?|klokken|at)\s*(\d{1,2})(?:[.:](\d{2}))?(?:\s*(am|pm))?"
    ):
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
        if m.group(3) and m.group(3).lower() == "pm" and hour < 12:
            hour += 12
        found = _clock(hour, minute)
    elif m := text.take(rf"(?:kl\.?\s*|klokken\s+)?halv\s+({_NUM})"):
        found = _clock(_num(m.group(1)) - 1, 30)
    elif m := text.take(rf"(?:kl\.?\s*|klokken\s+)?kvart\s+over\s+({_NUM})"):
        found = _clock(_num(m.group(1)), 15)
    elif m := text.take(rf"(?:kl\.?\s*|klokken\s+)?kvart\s+i\s+({_NUM})"):
        found = _clock(_num(m.group(1)) - 1, 45)
    elif m := text.take(rf"(?:kl\.?|klokken)\s+({_NUM})"):
        found = _clock(_num(m.group(1)))
    part = None
    if m := text.take(
        r"(?:i\s+morgen\s+tidlig|i\s+(formiddag|eftermiddag|aften|nat)"
        r"|this\s+(morning|afternoon|evening)|(tonight))"
    ):
        part = next((g.lower() for g in m.groups() if g), "tidlig")
        if "morgen" in m.group(0).lower() and part == "tidlig":
            # "i morgen tidlig" also names the day; keep it for the day pass.
            text.text = f" i morgen {text.text}"
    return found, part


def _take_day(text: _Text, today: date) -> date | None:
    if text.take(r"i\s+overmorgen|the\s+day\s+after\s+tomorrow"):
        return today + timedelta(days=2)
    if text.take(r"i\s+morgen|tomorrow"):
        return today + timedelta(days=1)
    if text.take(r"i\s+dag|today"):
        return today
    if m := text.take(
        rf"om\s+({_NUM})\s+(dag|dage|uge|uger)|in\s+({_NUM})\s+(days?|weeks?)"
    ):
        count = _num(m.group(1) or m.group(3))
        unit = (m.group(2) or m.group(4)).lower()
        return today + timedelta(
            days=count * (7 if unit.startswith(("uge", "week")) else 1)
        )
    if m := text.take(r"om\s+en\s+uge|in\s+a\s+week"):
        return today + timedelta(days=7)
    if m := text.take(rf"(?:på\s+|næste\s+|on\s+|next\s+)?({_WEEKDAY})"):
        weekday = _WEEKDAYS[m.group(1).lower()]
        ahead = (weekday - today.weekday()) % 7 or 7
        return today + timedelta(days=ahead)
    if m := text.take(
        rf"(?:den\s+|d\.\s*)?(\d{{1,2}})\.?\s+({_MONTH})\.?(?:\s+(\d{{4}}))?"
    ):
        return _future_date(
            today, int(m.group(1)), _MONTHS[m.group(2).lower()], m.group(3)
        )
    if m := text.take(r"(?:den\s+|d\.\s*)?(\d{1,2})/(\d{1,2})(?:[/-](\d{4}))?"):
        return _future_date(today, int(m.group(1)), int(m.group(2)), m.group(3))
    return None


def _future_date(today: date, day: int, month: int, year: str | None) -> date | None:
    try:
        if year:
            return date(int(year), month, day)
        candidate = date(today.year, month, day)
        if candidate < today:
            candidate = date(today.year + 1, month, day)
    except ValueError:
        return None
    return candidate


def _take_relative(text: _Text, now: datetime) -> datetime | None:
    if text.take(r"om\s+en\s+halv\s+time|in\s+half\s+an\s+hour"):
        return now + timedelta(minutes=30)
    if text.take(r"om\s+et\s+kvarter|in\s+a\s+quarter\s+of\s+an\s+hour"):
        return now + timedelta(minutes=15)
    if m := text.take(
        rf"(?:om|in)\s+({_NUM})\s+(minut|minutter|min|minutes?|time|timer|hours?)"
    ):
        count = _num(m.group(1))
        unit = m.group(2).lower()
        minutes = count * (60 if unit.startswith(("time", "hour")) else 1)
        return now + timedelta(minutes=minutes)
    return None


def parse_reminder(text: str, now: datetime) -> ParsedReminder:
    """Split a spoken reminder into title and due value (in ``now``'s zone)."""
    rest = _Text(text)
    if (relative := _take_relative(rest, now)) is not None:
        return ParsedReminder(rest.title(), relative.replace(second=0, microsecond=0))

    clock, part = _take_time(rest)
    day = _take_day(rest, now.date())
    if clock is None and part is not None:
        clock = _PARTS_OF_DAY[part]
    elif clock is not None and part in _PM_PARTS and clock.hour < 12:
        clock = clock.replace(hour=clock.hour + 12)

    if clock is None:
        return ParsedReminder(rest.title(), day)

    if day is None:
        day = now.date()
        candidate = datetime.combine(day, clock, now.tzinfo)
        if candidate <= now:
            evening = clock.replace(hour=clock.hour + 12) if clock.hour < 12 else None
            if (
                part is None
                and evening is not None
                and datetime.combine(day, evening, now.tzinfo) > now
            ):
                clock = evening
            else:
                day += timedelta(days=1)
    return ParsedReminder(rest.title(), datetime.combine(day, clock, now.tzinfo))
