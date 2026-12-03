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
