"""Serve the bundled Lovelace card from the integration itself.

The card is built into ``custom_components/ha_reminders/frontend`` and shipped
in the same release zip as the backend, so one HACS install always gives a
matching backend and card.
"""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_get_integration

from .const import (
    CARD_FILENAME,
    DOMAIN,
    FRONTEND_DIR,
    FRONTEND_URL_BASE,
    PANEL_ELEMENT,
    PANEL_ICON,
    PANEL_TITLES,
    PANEL_URL_PATH,
)

_LOGGER = logging.getLogger(__name__)

_DATA_REGISTERED = f"{DOMAIN}_frontend_registered"

CARD_DIR = Path(__file__).parent / FRONTEND_DIR


async def async_register_frontend(hass: HomeAssistant) -> None:
    """Register the static path and extra JS module for the card (once)."""
    if hass.data.get(_DATA_REGISTERED):
        return

    card_dir = CARD_DIR
    card_file = card_dir / CARD_FILENAME
    if not await hass.async_add_executor_job(card_file.is_file):
        _LOGGER.warning(
            "Card bundle %s not found; the card will not be available. "
            "Run `npm run build` in the frontend folder when developing",
            card_file,
        )
        return

    integration = await async_get_integration(hass, DOMAIN)
    version = str(integration.version)

    await hass.http.async_register_static_paths(
        [StaticPathConfig(FRONTEND_URL_BASE, str(card_dir), cache_headers=True)]
    )

    if "frontend" in hass.config.components:
        # Imported lazily: frontend is only an after_dependency.
        from homeassistant.components.frontend import (  # noqa: PLC0415
            add_extra_js_url,
        )

        # The version query string busts browser caches after an update.
        add_extra_js_url(hass, f"{FRONTEND_URL_BASE}/{CARD_FILENAME}?v={version}")

    hass.data[_DATA_REGISTERED] = version


def _card_url(hass: HomeAssistant) -> str | None:
    version = hass.data.get(_DATA_REGISTERED)
    if not version:
        return None
    return f"{FRONTEND_URL_BASE}/{CARD_FILENAME}?v={version}"


async def async_register_panel(hass: HomeAssistant) -> bool:
    """Add the full-screen reminders panel to the sidebar."""
    url = _card_url(hass)
    if url is None or "frontend" not in hass.config.components:
        return False
    from homeassistant.components import panel_custom  # noqa: PLC0415

    language = hass.config.language.split("-")[0]
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL_PATH,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title=PANEL_TITLES.get(language, PANEL_TITLES["en"]),
        sidebar_icon=PANEL_ICON,
        module_url=url,
    )
    return True


def async_remove_panel(hass: HomeAssistant) -> None:
    """Remove the sidebar panel again."""
    from homeassistant.components.frontend import (  # noqa: PLC0415
        async_remove_panel as remove,
    )

    remove(hass, PANEL_URL_PATH, warn_if_unknown=False)
