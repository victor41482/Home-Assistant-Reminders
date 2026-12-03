from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from custom_components.ha_reminders.parse_da import parse_reminder

TZ = ZoneInfo("Europe/Copenhagen")
NOW = datetime(2027, 1, 4, 10, 0, tzinfo=TZ)  # Monday 10:00


def at(day: int, hour: int, minute: int = 0, month: int = 1) -> datetime:
    return datetime(2027, month, day, hour, minute, tzinfo=TZ)


@pytest.mark.parametrize(
    ("text", "title", "due"),
    [
        ("at ringe til mor i morgen kl 8", "Ringe til mor", at(5, 8)),
        ("købe mælk", "Købe mælk", None),
        ("tage medicin i dag", "Tage medicin", date(2027, 1, 4)),
        ("at hente pakken i overmorgen", "Hente pakken", date(2027, 1, 6)),
        ("tandlæge på fredag klokken 14.30", "Tandlæge", at(8, 14, 30)),
        ("møde mandag", "Møde", date(2027, 1, 11)),
        ("at vande blomster halv ni", "Vande blomster", at(4, 20, 30)),
        ("at vande blomster i morgen halv ni", "Vande blomster", at(5, 8, 30)),
        ("bus kvart over syv i morgen", "Bus", at(5, 7, 15)),
        ("bus kvart i otte i morgen", "Bus", at(5, 7, 45)),
        ("at ringe til Peter kl 3", "Ringe til Peter", at(4, 15)),
        ("at ringe til Peter kl 9", "Ringe til Peter", at(4, 21)),
        ("tømme opvaskeren om 10 minutter", "Tømme opvaskeren", at(4, 10, 10)),
        ("at slukke ovnen om en halv time", "Slukke ovnen", at(4, 10, 30)),
        ("vaskemaskine om et kvarter", "Vaskemaskine", at(4, 10, 15)),
        ("pizza om to timer", "Pizza", at(4, 12)),
        ("at lufte hunden i aften", "Lufte hunden", at(4, 18)),
        ("at lufte hunden i aften kl 9", "Lufte hunden", at(4, 21)),
        ("løbetur i morgen tidlig", "Løbetur", at(5, 8)),
        ("mors fødselsdag den 5. maj", "Mors fødselsdag", date(2027, 5, 5)),
        ("juleindkøb 24/12", "Juleindkøb", date(2027, 12, 24)),
        ("nytår d. 1. januar", "Nytår", date(2028, 1, 1)),
        ("affald om 3 dage", "Affald", date(2027, 1, 7)),
        ("syn af bilen om en uge", "Syn af bilen", date(2027, 1, 11)),
        ("call mom tomorrow at 8", "Call mom", at(5, 8)),
        ("to water the plants in 20 minutes", "Water the plants", at(4, 10, 20)),
        ("kl. 20:15 film", "Film", at(4, 20, 15)),
    ],
)
def test_parse(text: str, title: str, due: date | datetime | None) -> None:
    parsed = parse_reminder(text, NOW)
    assert parsed.title == title
    assert parsed.due == due


def test_time_passed_today_moves_to_tomorrow() -> None:
    late = NOW.replace(hour=22)
    parsed = parse_reminder("medicin kl 21", late)
    assert parsed.due == at(5, 21)
    assert parse_reminder("medicin kl 8", late).due == at(5, 8)


def test_relative_ignores_seconds() -> None:
    parsed = parse_reminder("te om 5 minutter", NOW + timedelta(seconds=42))
    assert parsed.due == at(4, 10, 5)
