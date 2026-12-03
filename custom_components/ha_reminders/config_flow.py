"""Config and options flow for HA Reminders."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.core import callback
from homeassistant.helpers import selector
import probatio

from .const import (
    CONF_ALL_DAY_TIME,
    CONF_NOTIFY_SERVICES,
    CONF_SIDEBAR_PANEL,
    CONF_SNOOZE_MINUTES,
    DEFAULT_ALL_DAY_TIME,
    DEFAULT_SIDEBAR_PANEL,
    DEFAULT_SNOOZE_MINUTES,
    DOMAIN,
    NAME,
)

# Only the mobile app's legacy notify services support action buttons.
NOTIFY_PREFIX = "mobile_app_"


class HaRemindersConfigFlow(ConfigFlow, domain=DOMAIN):
    """Handle the config flow. Only one instance is allowed (see manifest)."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Confirm setup."""
        if user_input is not None:
            return self.async_create_entry(title=NAME, data={})
        return self.async_show_form(step_id="user")

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlowHandler:
        """Return the options flow."""
        return OptionsFlowHandler()


class OptionsFlowHandler(OptionsFlowWithReload):
    """Notification and alert settings."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Show the options form."""
        if user_input is not None:
            return self.async_create_entry(data=user_input)

        options = self.config_entry.options
        available = sorted(
            service
            for service in self.hass.services.async_services_for_domain("notify")
            if service.startswith(NOTIFY_PREFIX)
        )
        configured = options.get(CONF_NOTIFY_SERVICES, [])
        # Keep configured services selectable even if the app is gone.
        choices = sorted(set(available) | set(configured))
        schema = probatio.Schema(
            {
                probatio.Optional(
                    CONF_NOTIFY_SERVICES, default=configured
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=choices,
                        multiple=True,
                        mode=selector.SelectSelectorMode.LIST,
                    )
                ),
                probatio.Optional(
                    CONF_ALL_DAY_TIME,
                    default=options.get(CONF_ALL_DAY_TIME, DEFAULT_ALL_DAY_TIME),
                ): selector.TimeSelector(),
                probatio.Optional(
                    CONF_SNOOZE_MINUTES,
                    default=options.get(CONF_SNOOZE_MINUTES, DEFAULT_SNOOZE_MINUTES),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=1,
                        max=24 * 60,
                        step=1,
                        unit_of_measurement="min",
                        mode=selector.NumberSelectorMode.BOX,
                    )
                ),
                probatio.Optional(
                    CONF_SIDEBAR_PANEL,
                    default=options.get(CONF_SIDEBAR_PANEL, DEFAULT_SIDEBAR_PANEL),
                ): selector.BooleanSelector(),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
