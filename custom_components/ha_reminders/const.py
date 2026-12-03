"""Constants for the HA Reminders integration."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "ha_reminders"
NAME: Final = "HA Reminders"

# Frontend card shipped with the integration.
CARD_ELEMENT: Final = "ha-reminders-card"
CARD_FILENAME: Final = f"{CARD_ELEMENT}.js"
FRONTEND_DIR: Final = "frontend"
FRONTEND_URL_BASE: Final = f"/{DOMAIN}"

# Alerts.
EVENT_REMINDER_DUE: Final = f"{DOMAIN}_reminder_due"
TRIGGER_TIME: Final = "time"
TRIGGER_EARLY: Final = "early"
TRIGGER_LOCATION: Final = "location"

# Options.
CONF_NOTIFY_SERVICES: Final = "notify_services"
CONF_ALL_DAY_TIME: Final = "all_day_time"
CONF_SNOOZE_MINUTES: Final = "snooze_minutes"
DEFAULT_ALL_DAY_TIME: Final = "09:00:00"
DEFAULT_SNOOZE_MINUTES: Final = 60

# Actionable notifications (mobile app). The reminder id follows the prefix.
ACTION_COMPLETE: Final = "HA_REMINDERS_COMPLETE_"
ACTION_SNOOZE: Final = "HA_REMINDERS_SNOOZE_"

# Sidebar panel
CONF_SIDEBAR_PANEL = "sidebar_panel"
DEFAULT_SIDEBAR_PANEL = True
PANEL_URL_PATH = "ha-reminders"
PANEL_ELEMENT = "ha-reminders-panel"
PANEL_ICON = "mdi:checkbox-marked-circle-outline"
PANEL_TITLES = {"da": "Påmindelser", "en": "Reminders"}
