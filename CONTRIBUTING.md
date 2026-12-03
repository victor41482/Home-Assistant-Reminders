# Udvikling

Koden og kommentarerne er på engelsk; brugerfladen er på dansk (med
oversættelser forberedt).

```text
custom_components/ha_reminders/   Integrationen (Python)
frontend/                         Kortet (TypeScript + Lit), bygges ind i integrationen
tests/                            Pytest-tests
```

## Python

Kræver Python 3.14.

```bash
python3.14 -m venv .venv && source .venv/bin/activate
pip install -r requirements_dev.txt
ruff check . && ruff format --check .
pytest
```

## Kortet

```bash
cd frontend
npm ci
npm run typecheck
npm run build   # skriver til custom_components/ha_reminders/frontend/
npm run watch   # genbygger ved ændringer
```

## Release

Gå til **Actions → Release → Run workflow**, vælg branch (normalt `main`), og
skriv versionen (fx `0.1.0`). Du kan også pushe et tag:

```bash
git tag v0.1.0 && git push origin v0.1.0
```

Workflowet bygger kortet, skriver versionen ind i `manifest.json`, pakker
`ha_reminders.zip` og opretter en GitHub-release, som HACS installerer fra.

## Datamodel

- `ReminderList`: `id`, `name`, `color` (#RRGGBB, Apple-paletten som
  navngivne farver), `icon` (mdi), `order`, `created`, `updated`.
- `Reminder`: `id`, `list_id`, `title`, `notes`, `due` (dato = hele dagen,
  ellers tidszone-bevidst datetime), `all_day` (afledt af `due`),
  `priority`, `flagged`, `tags`, `url`, `parent_id`, `recurrence` (RRULE uden
  DTSTART), `location_trigger` (`zone`, `enter`/`leave`, `person`),
  `completed`, `completed_at`, `order`, `created`, `updated`.
- Gemmes i `.storage/ha_reminders.data` via `helpers.storage.Store`
  (schema 1.1) med en migreringsfunktion. Ændringer gemmes med 1 sekunds
  forsinkelse og skrives straks ved unload.
- `order` er pr. "søskende-gruppe" (`list_id`, `parent_id`) og nummereres
  0..n-1. Flyt bruger "placér efter `previous_id`" (som `todo`-platformen).
- Underopgaver har ét niveau (som i Apple), ligger i forælderens liste og
  følger med, når forælderen flyttes. Sletning af forælder sletter dem.
- Fuldføres en gentagende påmindelse, oprettes næste forekomst lige under
  den, med friske kopier af underopgaverne. Gentagelsen flyttes til den nye
  påmindelse. `COUNT` tælles ned, `UNTIL` respekteres, og tider følger lokal
  vægur-tid hen over sommertid.
