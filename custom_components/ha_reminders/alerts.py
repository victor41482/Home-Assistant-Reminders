"""Alerts: due-time scheduling, zone triggers and actionable notifications.

When a reminder becomes due, or a person enters or leaves a zone it is tied
to, an ``ha_reminders_reminder_due`` event is fired and, if configured, a
notification with *Complete* / *Snooze* buttons is sent to mobile apps.

Design notes:

- A single timer points at the earliest pending alert. The store listener
  only reschedules; events are fired and alert state is written from the
  timer callback, never from inside a store listener.
- Each reminder remembers which alert it has sent (``alerted`` holds the
  alert key, see ``models.alert_key``), so restarts neither repeat nor lose
  alerts: anything that became due while Home Assistant was down fires on
  startup.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
import logging
from typing import Any

from homeassistant.const import (
    ATTR_ENTITY_ID,
    EVENT_STATE_CHANGED,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
)
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    callback,
)
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.translation import async_get_translations
from homeassistant.util import dt as dt_util

from .const import (
    ACTION_COMPLETE,
    ACTION_SNOOZE,
    CONF_ALL_DAY_TIME,
    CONF_NOTIFY_SERVICES,
    CONF_SNOOZE_MINUTES,
    DEFAULT_ALL_DAY_TIME,
    DEFAULT_SNOOZE_MINUTES,
    DOMAIN,
    EVENT_REMINDER_DUE,
    TRIGGER_EARLY,
    TRIGGER_LOCATION,
    TRIGGER_TIME,
)
from .errors import ReminderError
from .models import (
    LocationEvent,
    Reminder,
    alert_time,
    early_alert_time,
    needs_alert,
    needs_early_alert,
)
from .store import ReminderStore

_LOGGER = logging.getLogger(__name__)

EVENT_MOBILE_APP_ACTION = "mobile_app_notification_action"
ATTR_PERSONS = "persons"


class ReminderAlerts:
    """Fires due events and notifications for one config entry."""

    def __init__(
        self, hass: HomeAssistant, store: ReminderStore, options: dict[str, Any]
    ) -> None:
        """Initialize from the entry options."""
        self.hass = hass
        self.store = store
        self.notify_services: list[str] = list(options.get(CONF_NOTIFY_SERVICES, []))
        self.all_day_time: time = dt_util.parse_time(
            options.get(CONF_ALL_DAY_TIME, DEFAULT_ALL_DAY_TIME)
        ) or time(9, 0)
        self.snooze = timedelta(
            minutes=int(options.get(CONF_SNOOZE_MINUTES, DEFAULT_SNOOZE_MINUTES))
        )
        self._cancel_timer: CALLBACK_TYPE | None = None
        self._unsubs: list[CALLBACK_TYPE] = []
        # Alerts wait until Home Assistant has started, so automations and
        # notify services exist when the first (missed) alerts go out.
        self._started = False

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    @callback
    def async_start(self) -> CALLBACK_TYPE:
        """Start listening; fire alerts missed while stopped once HA runs."""
        self.store.all_day_time = self.all_day_time
        self._unsubs.append(self.store.async_add_listener(self._schedule))
        self._unsubs.append(
            self.hass.bus.async_listen(
                EVENT_STATE_CHANGED,
                self._handle_zone_change,
                event_filter=_is_zone_event,
            )
        )
        self._unsubs.append(
            self.hass.bus.async_listen(
                EVENT_MOBILE_APP_ACTION, self._handle_notification_action
            )
        )
        self._unsubs.append(async_at_started(self.hass, self._handle_started))
        return self.async_stop

    @callback
    def _handle_started(self, hass: HomeAssistant) -> None:
        self._started = True
        self._check_due(dt_util.utcnow())

    @callback
    def async_stop(self) -> None:
        """Stop all listeners and the timer."""
        if self._cancel_timer:
            self._cancel_timer()
            self._cancel_timer = None
        while self._unsubs:
            self._unsubs.pop()()

    # ------------------------------------------------------------------
    # Time alerts
    # ------------------------------------------------------------------

    def _alert_time(self, reminder: Reminder) -> datetime | None:
        return alert_time(reminder, self.all_day_time)

    def _pending(self) -> list[tuple[Reminder, str, datetime]]:
        """Return all pending time alerts: (reminder, trigger, fire time)."""
        pending: list[tuple[Reminder, str, datetime]] = []
        for reminder in self.store.reminders():
            if (
                needs_alert(reminder)
                and (fire_at := self._alert_time(reminder)) is not None
            ):
                pending.append((reminder, TRIGGER_TIME, fire_at))
            if (
                needs_early_alert(reminder)
                and (early_at := early_alert_time(reminder, self.all_day_time))
                is not None
            ):
                pending.append((reminder, TRIGGER_EARLY, early_at))
        return pending

    @callback
    def _schedule(self) -> None:
        """(Re)arm the timer for the earliest pending alert."""
        if self._cancel_timer:
            self._cancel_timer()
            self._cancel_timer = None
        pending = [fire_at for _, _, fire_at in self._pending()]
        if pending:
            self._cancel_timer = async_track_point_in_utc_time(
                self.hass, self._handle_timer, dt_util.as_utc(min(pending))
            )

    @callback
    def _handle_timer(self, now: datetime) -> None:
        self._cancel_timer = None
        self._check_due(now)

    @callback
    def _check_due(self, now: datetime) -> None:
        """Alert every reminder whose alert time has passed, then reschedule."""
        if not self._started:
            return
        due = [item for item in self._pending() if item[2] <= now]
        # An early alert that is overtaken by the alert itself is skipped.
        on_time = {
            reminder.id for reminder, trigger, _ in due if trigger == TRIGGER_TIME
        }
        for reminder, trigger, _ in due:
            if trigger == TRIGGER_EARLY and reminder.id in on_time:
                continue
            self._alert(reminder, trigger)
        if not due:
            self._schedule()
            return
        # Marking triggers the store listener, which reschedules.
        early = [r.id for r, trigger, _ in due if trigger == TRIGGER_EARLY]
        if early:
            self.store.async_mark_early_alerted(early)
        if on_time:
            self.store.async_mark_alerted(on_time)

    # ------------------------------------------------------------------
    # Location alerts
    # ------------------------------------------------------------------

    @callback
    def _handle_zone_change(self, event: Event[EventStateChangedData]) -> None:
        old_state = event.data["old_state"]
        new_state = event.data["new_state"]
        if (
            old_state is None
            or new_state is None
            or old_state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN)
            or new_state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN)
        ):
            return  # Startup, restore or removal: not a real enter/leave.
        before = set(old_state.attributes.get(ATTR_PERSONS, ()))
        after = set(new_state.attributes.get(ATTR_PERSONS, ()))
        moved = {
            LocationEvent.ENTER: after - before,
            LocationEvent.LEAVE: before - after,
        }
        if not moved[LocationEvent.ENTER] and not moved[LocationEvent.LEAVE]:
            return

        zone = event.data[ATTR_ENTITY_ID]
        fired: list[str] = []
        for reminder in self.store.reminders():
            trigger = reminder.location_trigger
            if (
                trigger is None
                or reminder.completed
                or reminder.location_alerted
                or trigger.zone != zone
            ):
                continue
            persons = moved[trigger.event]
            if trigger.person is not None:
                persons = persons & {trigger.person}
            if not persons:
                continue
            self._alert(
                reminder,
                TRIGGER_LOCATION,
                zone=zone,
                person=sorted(persons)[0],
                location_event=trigger.event.value,
            )
            fired.append(reminder.id)
        if fired:
            self.store.async_mark_location_alerted(fired)

    # ------------------------------------------------------------------
    # Event and notification
    # ------------------------------------------------------------------

    @callback
    def _alert(self, reminder: Reminder, trigger: str, **extra: Any) -> None:
        reminder_list = self.store.get_list(reminder.list_id)
        self.hass.bus.async_fire(
            EVENT_REMINDER_DUE,
            {
                **reminder.to_dict(),
                "list_name": reminder_list.name,
                "trigger": trigger,
                **extra,
            },
        )
        if self.notify_services:
            self.hass.async_create_background_task(
                self._async_notify(reminder, reminder_list.name),
                f"{DOMAIN} notify {reminder.id}",
            )

    async def _async_notify(self, reminder: Reminder, list_name: str) -> None:
        labels = await self._async_labels()
        data = {
            "title": reminder.title,
            "message": reminder.notes or list_name,
            "data": {
                "tag": reminder.id,
                "group": DOMAIN,
                "actions": [
                    {"action": f"{ACTION_COMPLETE}{reminder.id}", "title": labels[0]},
                    {"action": f"{ACTION_SNOOZE}{reminder.id}", "title": labels[1]},
                ],
            },
        }
        for service in self.notify_services:
            try:
                await self.hass.services.async_call("notify", service, data)
            except HomeAssistantError as err:
                _LOGGER.warning("Could not notify via notify.%s: %s", service, err)

    async def _async_labels(self) -> tuple[str, str]:
        """Return the button labels in the configured language."""
        translations = await async_get_translations(
            self.hass, self.hass.config.language, "common", [DOMAIN]
        )
        prefix = f"component.{DOMAIN}.common."
        return (
            translations.get(f"{prefix}action_complete", "Complete"),
            translations.get(f"{prefix}action_snooze", "Snooze"),
        )

    @callback
    def _handle_notification_action(self, event: Event) -> None:
        action = event.data.get("action", "")
        try:
            if action.startswith(ACTION_COMPLETE):
                self.store.async_set_completed(action.removeprefix(ACTION_COMPLETE))
            elif action.startswith(ACTION_SNOOZE):
                self.store.async_snooze(
                    action.removeprefix(ACTION_SNOOZE),
                    (dt_util.now() + self.snooze).replace(microsecond=0),
                )
        except ReminderError as err:
            # The reminder may have been deleted since the notification.
            _LOGGER.debug("Ignoring notification action %s: %s", action, err)


@callback
def _is_zone_event(event_data: EventStateChangedData) -> bool:
    return event_data[ATTR_ENTITY_ID].startswith("zone.")
