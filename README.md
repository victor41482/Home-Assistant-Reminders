# HA Reminders

[![CI](https://github.com/victor41482/Home-Assistant-Reminders/actions/workflows/ci.yml/badge.svg)](https://github.com/victor41482/Home-Assistant-Reminders/actions/workflows/ci.yml)
[![HACS Custom](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/docs/faq/custom_repositories)

Påmindelser i Apple-stil til Home Assistant. Integrationen kopierer Apple
Påmindelser i både funktioner og udseende: lister, underopgaver,
gentagelser, markeringer, tags, steds­baserede påmindelser og et kort, der
ligner appen.

Alle data ligger **lokalt i Home Assistant**. Der er ingen cloud-synkronisering.

> **Status:** Under udvikling. Datamodel og lokal lagring er på plads;
> entiteter, kortets brugerflade, notifikationer og Assist kommer i de næste faser (se
> [Køreplan](#køreplan)).

## Krav

- Home Assistant **2026.10** eller nyere
- [HACS](https://hacs.xyz/) (anbefalet installationsmetode)

## Installation via HACS

1. Åbn **HACS** i Home Assistant.
2. Klik på menuen (⋮) øverst til højre og vælg **Brugerdefinerede repositories**.
3. Indsæt `https://github.com/victor41482/Home-Assistant-Reminders`, vælg
   typen **Integration**, og klik **Tilføj**.
4. Søg efter **HA Reminders** i HACS, og klik **Download**.
5. **Genstart Home Assistant.**
6. Gå til **Indstillinger → Enheder og tjenester → Tilføj integration**, og
   søg efter **HA Reminders**.
7. Bekræft opsætningen. Der oprettes to lister: **Påmindelser** og **Indkøb**.

Kortet (`custom:ha-reminders-card`) leveres af integrationen selv, så du skal
**ikke** tilføje en ressource manuelt i Lovelace. Backend og kort har altid
samme version.

### Opdatering

HACS giver besked, når der er en ny version. Klik **Opdater**, og genstart
Home Assistant. Hvis kortet ser forældet ud bagefter, så genindlæs siden
(eller ryd browserens cache).

### Manuel installation

1. Hent `ha_reminders.zip` fra den nyeste
   [release](https://github.com/victor41482/Home-Assistant-Reminders/releases).
2. Pak den ud i `config/custom_components/ha_reminders/`.
3. Genstart Home Assistant og tilføj integrationen som ovenfor.

## Brug af kortet

```yaml
type: custom:ha-reminders-card
```

## Køreplan

| Fase | Indhold | Status |
| ---- | ------- | ------ |
| 0 | Struktur, HACS, CI og release-workflow | ✅ |
| 1 | Datamodel, lagring med migrering, config flow, tests | ✅ |
| 2 | `todo`-entitet pr. liste, WebSocket-API med live-opdatering, services | ⏳ |
| 3 | Planlægger: forfaldstidspunkter, gentagelser, notifikationer med *Fuldfør/Udsæt*, zone-triggere | ⏳ |
| 4 | Kort i Apple-stil: smarte lister, detaljeark, søgning, træk og swipe, lyst/mørkt tema, sidepanel | ⏳ |
| 5 | Assist: danske sætninger ("mind mig om X i morgen kl 8") | ⏳ |
| 6 | Første release v0.1.0 | ⏳ |

Detaljer om de kommende faser står i [docs/ROADMAP.md](docs/ROADMAP.md).

## Udvikling

Koden og kommentarerne er på engelsk; brugerfladen er på dansk (med
oversættelser forberedt).

```text
custom_components/ha_reminders/   Integrationen (Python)
frontend/                         Kortet (TypeScript + Lit), bygges ind i integrationen
tests/                            Pytest-tests
```

### Python

Kræver Python 3.14.

```bash
python3.14 -m venv .venv && source .venv/bin/activate
pip install -r requirements_dev.txt
ruff check . && ruff format --check .
pytest
```

### Kortet

```bash
cd frontend
npm ci
npm run typecheck
npm run build   # skriver til custom_components/ha_reminders/frontend/
npm run watch   # genbygger ved ændringer
```

### Release

Gå til **Actions → Release → Run workflow**, vælg branch (normalt `main`), og
skriv versionen (fx `0.1.0`). Du kan også pushe et tag:

```bash
git tag v0.1.0 && git push origin v0.1.0
```

Workflowet bygger kortet, skriver versionen ind i `manifest.json`, pakker
`ha_reminders.zip` og opretter en GitHub-release, som HACS installerer fra.

## Licens

[MIT](LICENSE)
