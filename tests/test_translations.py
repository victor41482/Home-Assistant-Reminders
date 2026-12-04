"""Keep translations in sync with the code."""

from __future__ import annotations

import json
from pathlib import Path
import re

import pytest
import yaml

COMPONENT = Path(__file__).parent.parent / "custom_components" / "ha_reminders"
LANGUAGES = ["strings.json", "translations/en.json", "translations/da.json"]


def _load(name: str) -> dict:
    return json.loads((COMPONENT / name).read_text(encoding="utf-8"))


def _used_exception_keys() -> set[str]:
    keys: set[str] = set()
    for path in COMPONENT.glob("*.py"):
        if path.name == "sensor.py":
            continue  # Its translation keys name entities, not exceptions.
        text = path.read_text(encoding="utf-8")
        keys.update(re.findall(r'translation_key="([a-z_]+)"', text))
        keys.update(re.findall(r'ReminderValidationError\(\s*"([a-z_]+)"', text))
        keys.update(re.findall(r'super\(\).__init__\(\s*"([a-z_]+)"', text))
    return keys


@pytest.mark.parametrize("name", LANGUAGES)
def test_exception_keys_exist(name: str) -> None:
    used = _used_exception_keys()
    assert len(used) > 10
    assert used <= set(_load(name)["exceptions"])


@pytest.mark.parametrize("name", LANGUAGES)
def test_services_match_services_yaml(name: str) -> None:
    services = yaml.safe_load((COMPONENT / "services.yaml").read_text())
    translated = _load(name)["services"]
    assert set(services) == set(translated)
    for service, spec in services.items():
        assert set(spec["fields"]) == set(translated[service]["fields"])


def test_languages_have_same_keys() -> None:
    def keys(data: dict, prefix: str = "") -> set[str]:
        result: set[str] = set()
        for key, value in data.items():
            path = f"{prefix}.{key}"
            result |= keys(value, path) if isinstance(value, dict) else {path}
        return result

    english = keys(_load("translations/en.json"))
    assert keys(_load("translations/da.json")) == english
    assert keys(_load("strings.json")) == english


@pytest.mark.parametrize("name", LANGUAGES)
def test_sensor_names_exist(name: str) -> None:
    from custom_components.ha_reminders.sensor import SENSORS

    names = _load(name)["entity"]["sensor"]
    assert {d.translation_key for d in SENSORS} == set(names)
