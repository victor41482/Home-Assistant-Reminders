# HA Reminders

[![CI](https://github.com/victor41482/Home-Assistant-Reminders/actions/workflows/ci.yml/badge.svg)](https://github.com/victor41482/Home-Assistant-Reminders/actions/workflows/ci.yml)
[![HACS Custom](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/docs/faq/custom_repositories)

Påmindelser i Apple-stil til Home Assistant: lister, underopgaver,
gentagelser, markeringer, tags og et kort, der ligner appen.

Alle data ligger **lokalt i Home Assistant**. Der er ingen cloud-synkronisering.

> **Tidlig version:** Integrationen gemmer lister og påmindelser lokalt, men
> brugerfladen er endnu ikke færdig.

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

## Licens

[MIT](LICENSE)
