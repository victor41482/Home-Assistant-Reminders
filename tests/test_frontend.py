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
