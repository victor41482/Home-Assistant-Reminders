"""Assist: create and read reminders with spoken sentences.

Sentences are registered as conversation triggers, so they work with the
built-in Home Assistant agent in every language it supports, and are
matched before the built-in intents. The free text after "mind mig om" is
split into title and due time by :mod:`.parse_da`.

Danish examples: "mind mig om at ringe til mor i morgen kl 8",
"påmind mig om mælk på indkøbslisten", "hvad skal jeg huske i dag".
"""

from __future__ import annotations

from datetime import date, datetime, time
import logging
import re
from typing import TYPE_CHECKING

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.util import dt as dt_util

from .models import ReminderList
from .parse_da import parse_reminder
from .store import ReminderStore

if TYPE_CHECKING:
    from hassil.recognize import RecognizeResult
    from homeassistant.components.conversation import ConversationInput

_LOGGER = logging.getLogger(__name__)

ADD_SENTENCES = [
    "(mind|påmind) mig om {reminder}",
    "husk mig på {reminder}",
    "(lav|opret|tilføj) en påmindelse [om] {reminder}",
    "remind me (to|about|of) {reminder}",
    "(create|add|set) a reminder [to] {reminder}",
]
TODAY_SENTENCES = [
    "hvad skal jeg [huske|nå] i dag",
    "hvilke påmindelser har jeg [i dag]",
    "hvad har jeg af påmindelser [i dag]",
    "(what are|list) my reminders [for] [today]",
    "what do I have to do today",
]

_TEXTS = {
    "da": {
        "added": "OK, jeg minder dig om {title}{when}.",
        "added_list": "OK, {title} er tilføjet til {list}{when}.",
        "today": "Du har {count} påmindelser i dag: {items}.",
        "today_one": "Du har én påmindelse i dag: {items}.",
        "today_none": "Du har ingen påmindelser i dag.",
        "and": "og",
        "today_word": "i dag",
        "tomorrow_word": "i morgen",
        "at": "kl.",
        "on": "",
    },
    "en": {
        "added": "OK, I'll remind you to {title}{when}.",
        "added_list": "OK, {title} was added to {list}{when}.",
        "today": "You have {count} reminders today: {items}.",
        "today_one": "You have one reminder today: {items}.",
        "today_none": "You have no reminders today.",
        "and": "and",
        "today_word": "today",
        "tomorrow_word": "tomorrow",
        "at": "at",
        "on": "on",
    },
}

_WEEKDAYS = {
    "da": ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"],
    "en": [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ],
}
_MONTHS = {
    "da": [
        "januar",
        "februar",
        "marts",
        "april",
        "maj",
        "juni",
        "juli",
        "august",
        "september",
        "oktober",
        "november",
        "december",
    ],
    "en": [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ],
}


def _lang(language: str | None) -> str:
    code = (language or "da").split("-")[0].lower()
    return code if code in _TEXTS else "en"


@callback
def async_setup_conversation(
    hass: HomeAssistant, store: ReminderStore
) -> CALLBACK_TYPE:
    """Register the sentences; returns a callback that removes them again."""
    from homeassistant.components.conversation.agent_manager import (  # noqa: PLC0415
        get_agent_manager,
    )

    manager = get_agent_manager(hass)

    async def _add(user_input: ConversationInput, result: RecognizeResult) -> str:
        text = str(result.entities["reminder"].value).strip()
        return add_from_sentence(store, text, user_input.language)

    async def _today(user_input: ConversationInput, result: RecognizeResult) -> str:
        return describe_today(store, user_input.language)

    unsubs = [
        manager.register_trigger(ADD_SENTENCES, _add),
        manager.register_trigger(TODAY_SENTENCES, _today),
    ]

    @callback
    def _remove() -> None:
        for unsub in unsubs:
            unsub()

    return _remove


def _split_list(store: ReminderStore, text: str) -> tuple[str, ReminderList | None]:
    """Find a trailing list reference: "på indkøbslisten", "on the groceries list"."""
    for item in sorted(store.lists(), key=lambda lst: len(lst.name), reverse=True):
        name = re.escape(item.name)
        pattern = (
            rf"\s+(?:på|i|til|on|to)\s+(?:the\s+)?"
            rf"(?:listen\s+{name}|{name}\s*-?\s*s?listen|{name}(?:\s+list)?)\s*$"
        )
        if match := re.search(pattern, text, re.IGNORECASE):
            return text[: match.start()], item
    return text, None


def add_from_sentence(store: ReminderStore, text: str, language: str | None) -> str:
    """Create a reminder from spoken text and return the spoken answer."""
    lang = _lang(language)
    texts = _TEXTS[lang]
    text, target = _split_list(store, text)
    now = dt_util.now()
    parsed = parse_reminder(text, now)
    title = parsed.title or text.strip()
    reminder_list = target or store.lists()[0]
    store.async_create_reminder(reminder_list.id, title, due=parsed.due)
    when = _format_when(parsed.due, now, lang)
    spoken = title[:1].lower() + title[1:]
    if lang == "da" and re.match(r"\s*at\s", text, re.IGNORECASE):
        spoken = f"at {spoken}"
    if target is not None:
        return texts["added_list"].format(title=title, list=target.name, when=when)
    return texts["added"].format(title=spoken, when=when)


def _format_when(due: date | datetime | None, now: datetime, lang: str) -> str:
    if due is None:
        return ""
    texts = _TEXTS[lang]
    day = due.date() if isinstance(due, datetime) else due
    diff = (day - now.date()).days
    if diff == 0:
        day_text = texts["today_word"]
    elif diff == 1:
        day_text = texts["tomorrow_word"]
    elif 1 < diff < 7:
        day_text = f"{texts['on']} {_WEEKDAYS[lang][day.weekday()]}".strip()
    elif lang == "da":
        day_text = f"den {day.day}. {_MONTHS[lang][day.month - 1]}"
    else:
        day_text = f"on {_MONTHS[lang][day.month - 1]} {day.day}"
    if isinstance(due, datetime):
        local = dt_util.as_local(due)
        clock = (
            f"{local.hour:02d}.{local.minute:02d}"
            if lang == "da"
            else local.strftime("%H:%M")
        )
        return f" {day_text} {texts['at']} {clock}"
    return f" {day_text}"


def describe_today(store: ReminderStore, language: str | None) -> str:
    """Return a spoken summary of today's open reminders (incl. overdue)."""
    texts = _TEXTS[_lang(language)]
    today = dt_util.now().date()

    def _moment(due: date | datetime) -> datetime:
        if isinstance(due, datetime):
            return dt_util.as_local(due)
        # All-day reminders sort before timed ones on the same day.
        return datetime.combine(due, time.min, dt_util.get_default_time_zone())

    due_today = [
        r
        for r in store.reminders()
        if not r.completed and r.due is not None and _moment(r.due).date() <= today
    ]
    items = [r.title for r in sorted(due_today, key=lambda r: _moment(r.due))]
    if not items:
        return texts["today_none"]
    joined = (
        items[0]
        if len(items) == 1
        else f"{', '.join(items[:-1])} {texts['and']} {items[-1]}"
    )
    key = "today_one" if len(items) == 1 else "today"
    return texts[key].format(count=len(items), items=joined)
