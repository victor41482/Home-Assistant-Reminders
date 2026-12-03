from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
import pytest

from custom_components.ha_reminders import frontend
from custom_components.ha_reminders.const import CARD_FILENAME


@pytest.fixture
async def http(hass: HomeAssistant) -> None:
    assert await async_setup_component(hass, "http", {})


@pytest.mark.usefixtures("http")
async def test_registers_static_path_and_module(
    hass: HomeAssistant, tmp_path: Path
) -> None:
    (tmp_path / CARD_FILENAME).write_text("// card", encoding="utf-8")
    hass.config.components.add("frontend")
    extra: set[str] = set()

    with (
        patch.object(frontend, "CARD_DIR", tmp_path),
        patch.object(hass.http, "async_register_static_paths") as register,
        patch(
            "homeassistant.components.frontend.add_extra_js_url",
            side_effect=lambda _hass, url: extra.add(url),
        ),
    ):
        await frontend.async_register_frontend(hass)
        # A second call must be a no-op.
        await frontend.async_register_frontend(hass)

    register.assert_called_once()
    (config,) = register.call_args.args[0]
    assert config.url_path == "/ha_reminders"
    assert config.path == str(tmp_path)
    assert len(extra) == 1
    assert next(iter(extra)).startswith(f"/ha_reminders/{CARD_FILENAME}?v=")


@pytest.mark.usefixtures("http")
async def test_missing_bundle_is_skipped(
    hass: HomeAssistant, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    with (
        patch.object(frontend, "CARD_DIR", tmp_path),
        patch.object(hass.http, "async_register_static_paths") as register,
    ):
        await frontend.async_register_frontend(hass)

    register.assert_not_called()
    assert "Card bundle" in caplog.text


@pytest.mark.usefixtures("http")
async def test_panel_registration(hass: HomeAssistant, tmp_path: Path) -> None:
    (tmp_path / CARD_FILENAME).write_text("// card", encoding="utf-8")
    hass.config.components.add("frontend")
    hass.config.language = "da"
    with (
        patch.object(frontend, "CARD_DIR", tmp_path),
        patch.object(hass.http, "async_register_static_paths"),
        patch("homeassistant.components.frontend.add_extra_js_url"),
    ):
        await frontend.async_register_frontend(hass)

    with (
        patch("homeassistant.components.panel_custom.async_register_panel") as register,
        patch("homeassistant.components.frontend.async_remove_panel") as remove,
    ):
        assert await frontend.async_register_panel(hass)
        frontend.async_remove_panel(hass)

    kwargs = register.call_args.kwargs
    assert kwargs["frontend_url_path"] == "ha-reminders"
    assert kwargs["webcomponent_name"] == "ha-reminders-panel"
    assert kwargs["sidebar_title"] == "Påmindelser"
    assert kwargs["module_url"].startswith(f"/ha_reminders/{CARD_FILENAME}?v=")
    remove.assert_called_once_with(hass, "ha-reminders", warn_if_unknown=False)


async def test_panel_needs_card(hass: HomeAssistant) -> None:
    """Without a registered card bundle no panel is added."""
    hass.config.components.add("frontend")
    assert not await frontend.async_register_panel(hass)


async def test_entry_registers_and_removes_panel(hass: HomeAssistant) -> None:
    from pytest_homeassistant_custom_component.common import MockConfigEntry

    from custom_components.ha_reminders.const import DOMAIN

    entry = MockConfigEntry(domain=DOMAIN, options={"sidebar_panel": True})
    entry.add_to_hass(hass)
    with (
        patch(
            "custom_components.ha_reminders.async_register_panel", return_value=True
        ) as register,
        patch("custom_components.ha_reminders.async_remove_panel") as remove,
    ):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        register.assert_called_once()
        assert await hass.config_entries.async_unload(entry.entry_id)
        remove.assert_called_once()

    entry2 = MockConfigEntry(domain=DOMAIN, options={"sidebar_panel": False})
    await hass.config_entries.async_remove(entry.entry_id)
    entry2.add_to_hass(hass)
    with patch("custom_components.ha_reminders.async_register_panel") as register:
        assert await hass.config_entries.async_setup(entry2.entry_id)
        await hass.async_block_till_done()
        register.assert_not_called()
