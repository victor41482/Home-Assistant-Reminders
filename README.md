# HA Reminders

[![CI](https://github.com/victor41482/Home-Assistant-Reminders/actions/workflows/ci.yml/badge.svg)](https://github.com/victor41482/Home-Assistant-Reminders/actions/workflows/ci.yml)
[![HACS Custom](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/docs/faq/custom_repositories)

Påmindelser i Apple-stil til Home Assistant: lister, underopgaver,
gentagelser, markeringer, tags og et kort, der ligner appen.

Alle data ligger **lokalt i Home Assistant**. Der er ingen cloud-synkronisering.

<p>
  <img src="https://raw.githubusercontent.com/victor41482/Home-Assistant-Reminders/main/docs/images/home.png" width="240" alt="Forside med smarte lister og egne lister">
  <img src="https://raw.githubusercontent.com/victor41482/Home-Assistant-Reminders/main/docs/images/today.png" width="240" alt="I dag">
  <img src="https://raw.githubusercontent.com/victor41482/Home-Assistant-Reminders/main/docs/images/detail.png" width="240" alt="Detaljer">
</p>
<img src="https://raw.githubusercontent.com/victor41482/Home-Assistant-Reminders/main/docs/images/wide-dark.png" width="740" alt="Bred visning i mørkt tema">

**Funktioner**

- Smarte lister: I dag, Planlagt, Alle, Markeret og Fuldført
- Egne lister med farve, ikon og sektioner
- Underopgaver, gentagelser, prioritet, markering, tags, noter og URL
- Påmindelser på tidspunkt, tidlig påmindelse og ved ankomst til eller afgang fra en zone
- Notifikationer på telefonen med knapperne Fuldfør og Udsæt
- Tavlevisning af en liste (sektionerne som kolonner), egne filtre som smarte lister og skabeloner til lister
- Stemmestyring på dansk: *„Mind mig om at ringe til mor i morgen kl 8“*
- Hver liste er også en `todo`-entitet, der kan bruges i automationer

## Krav

- Home Assistant **2026.12** eller nyere (ældre versioner kan ikke bruge appen – opdatér Home Assistant først)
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

## Brug

### To-do-lister

Hver liste bliver en `todo`-entitet (fx `todo.pamindelser` og `todo.indkob`).
Du kan se og redigere dem under **To-do-lister** i sidepanelet, bruge dem i
automationer og stemmestyring, og tilstanden er antallet af åbne påmindelser.
Underopgaver vises kun i kortet.

### Sensorer og kalendere

Integrationen laver tre sensorer, der tæller åbne påmindelser:

| Sensor | Tæller |
| ------ | ------ |
| `sensor.i_dag` | Forfaldne i dag og tidligere (samme som "I dag" i kortet) |
| `sensor.forfaldne` | Overskredne – heldagspåmindelser fra i går og tidspunkter, der er passeret |
| `sensor.markeret` | Markerede påmindelser |

Attributten `reminders` giver titel, liste og dato for hver påmindelse, så du
kan vise dem i et Markdown-kort eller læse dem op. Sensorerne opdateres ved
midnat og når et tidspunkt passeres. Attributten gemmes ikke i historikken.

Hver liste bliver også en kalender (fx `calendar.pamindelser`). Påmindelser med
dato vises som heldagsbegivenheder, og påmindelser med tidspunkt varer 30
minutter. Gentagne påmindelser vises med alle kommende gentagelser. Kun åbne
påmindelser vises.

### Tjenester

| Tjeneste | Beskrivelse |
| -------- | ----------- |
| `ha_reminders.add` | Tilføj en påmindelse (titel, liste, dato, prioritet, flag, tags, gentagelse …) |
| `ha_reminders.complete` | Fuldfør eller genåbn en påmindelse |
| `ha_reminders.snooze` | Udsæt en påmindelse (standard som indstillet, 60 minutter). Datoen flyttes ikke, så gentagelser holder deres rytme |
| `ha_reminders.flag` | Sæt eller fjern flag |
| `ha_reminders.move` | Flyt til en anden placering, liste eller overordnet påmindelse |
| `ha_reminders.apply_template` | Opret en ny liste fra en gemt skabelon (navn eller ID) |

Listen kan angives med navn, liste-ID eller entitet. Eksempel:

```yaml
action: ha_reminders.add
data:
  title: Køb mælk
  list: Indkøb
  due_datetime: "2027-01-05 17:00:00"
  section: Mejeri          # valgfri sektion i listen (navn eller ID)
  early_alert:             # valgfri tidlig påmindelse før tidspunktet
    minutes: 15
```

Tjenesterne returnerer påmindelsen som svar, så du kan bruge dens `id` i
efterfølgende trin.

### Påmindelser og notifikationer

Når en påmindelse forfalder, eller når nogen ankommer til eller forlader et
sted, som påmindelsen er knyttet til, sender integrationen hændelsen
`ha_reminders_reminder_due`. Påmindelser uden klokkeslæt giver besked kl. 9:00
(kan ændres). Hver påmindelse giver besked én gang; ændrer du tidspunktet
eller udsætter den, giver den besked igen. Påmindelser, der forfaldt, mens
Home Assistant var slukket, giver besked, når Home Assistant er startet. Et
tidspunkt, der allerede er passeret, når du opretter påmindelsen, giver ingen
besked.

En **tidlig påmindelse** (fx 15 minutter eller 1 dag før) giver en ekstra
besked før forfaldstidspunktet. Var Home Assistant slukket, så både den tidlige
og den egentlige besked blev overset, sendes kun den egentlige.

Under **Indstillinger → Enheder og tjenester → HA Reminders → Konfigurer**
kan du vælge:

- **Mobilapps**, der skal have en notifikation med knapperne **Fuldfør** og
  **Udsæt**
- **Tidspunkt** for påmindelser uden klokkeslæt
- **Hvor længe** Udsæt udskyder (standard 60 minutter)

Hændelsens data er påmindelsen (samme felter som tjenesternes svar) plus:

| Felt | Indhold |
| ---- | ------- |
| `list_name` | Listens navn |
| `trigger` | `time`, `early` (tidlig påmindelse) eller `location` |
| `zone`, `person`, `location_event` | Kun ved `location`: zonen, personen og `enter`/`leave` |

Eksempel på en automation, der læser påmindelsen op:

```yaml
triggers:
  - trigger: event
    event_type: ha_reminders_reminder_due
actions:
  - action: tts.speak
    target:
      entity_id: tts.home_assistant_cloud
    data:
      media_player_entity_id: media_player.kokken
      message: "Husk: {{ trigger.event.data.title }}"
```

### Stemmestyring (Assist)

Med Home Assistants egen stemmeassistent kan du sige eller skrive:

| Sætning | Resultat |
| ------- | -------- |
| *Mind mig om at ringe til mor i morgen kl 8* | „Ringe til mor“, i morgen kl. 08.00 |
| *Påmind mig om mælk på indkøbslisten* | „Mælk“ i listen Indkøb |
| *Husk mig på affald på fredag* | „Affald“, fredag (hele dagen) |
| *Mind mig om at slukke ovnen om en halv time* | om 30 minutter |
| *Mind mig om vande blomster halv ni* | kl. 20.30 (eller 08.30, hvis det er tidligt) |
| *Hvad skal jeg huske i dag?* | Læser dagens påmindelser op |

Den forstår *i dag*, *i morgen*, *i overmorgen*, ugedage, *om 3 dage*, *om en
uge*, datoer som *5. maj* og *24/12*, *kl 8*, *klokken 14.30*, *halv ni*,
*kvart over 7*, *kvart i 8*, *i morgen tidlig*, *i formiddag*, *i
eftermiddag*, *i aften* og *om 10 minutter / en time / et kvarter*. Et
klokkeslæt uden dag, der allerede er passeret, betyder i aften, hvis det
passer, ellers i morgen. Engelsk virker også (*remind me to call mom tomorrow
at 8*).

### Kortet

```yaml
type: custom:ha-reminders-card
start: today        # valgfri: today, scheduled, all, flagged, completed eller et listenavn
layout: auto        # valgfri: auto (to kolonner når kortet er bredt), single, split
hide_lists: false   # valgfri: vis kun startlisten, uden oversigten
```

Indstillingerne kan også vælges i dashboardets visuelle editor.

Kortet ligner Påmindelser-appen på iPhone og iPad:

- **Smarte lister** øverst: I dag, Planlagt, Alle, Markeret og Fuldført, med
  antal. I dag og Planlagt grupperer efter tidspunkt og dag.
- **Mine lister** med farve og ikon. *Tilføj liste* vælger navn, farve og ikon.
- **Sektioner** i en liste (fx *Frugt og grønt* og *Mejeri* i Indkøb): vælg
  *Tilføj sektion* i ⋯-menuen. Tryk på en sektions navn for at omdøbe den; slet
  navnet for at slette sektionen. Træk påmindelser mellem sektionerne.
- **Tilføj hurtigt**: tryk *Ny påmindelse* eller på en tom plads i listen,
  skriv og tryk Enter for at fortsætte med den næste. Under titlen står
  *Tilføj note*, hvor du kan skrive en note med det samme (på et fysisk tastatur
  giver Skift+Enter en ny linje; længere noter skrives under ⓘ). Tryk på en påmindelse for at rette titel og note direkte i listen.
- **Fuldfør** ved at trykke på cirklen. Påmindelsen bliver stående et øjeblik,
  så du kan fortryde.
- **Detaljer** (ⓘ): noter, URL, dato og tid med kalender og hurtigvalg (I dag,
  I morgen, Weekend, Næste uge), gentagelse, sted (ankomst til eller afgang fra
  en zone), tags, markering, prioritet, liste og underopgaver.
- **Tilpasset gentagelse**: fx hver 2. uge mandag og onsdag. Alle gentagelser
  kan slutte på en dato eller efter et antal gange.
- **Tavlevisning**: åbn ⋯ på en liste og vælg *Vis som tavle*. Hver sektion
  bliver en kolonne (påmindelser uden sektion står i *Uden sektion*), og du
  trækker kort mellem kolonnerne. *Ny sektion* tilføjer en kolonne, og
  navnet øverst kan rettes. Valget gemmes pr. enhed og bruger.
- **Egne filtre**: *Nyt filter* på forsiden laver en smart liste ud fra
  betingelser: forfald (forfaldne, i dag, 7 dage, uden dato), markering,
  mindste prioritet, lister og tags. Filteret står som en flise sammen med de
  faste smarte lister og tæller åbne påmindelser. Ret eller slet det i ⋯.
- **Skabeloner**: *Gem som skabelon* i ⋯ på en liste gemmer sektioner og
  påmindelser med underopgaver (uden datoer og fuldførte). *Liste fra
  skabelon* på forsiden opretter en ny liste ud fra den, og tjenesten
  `ha_reminders.apply_template` kan gøre det i en automation, fx hver
  fredag.
- **Rediger** på forsiden: vis eller skjul smarte lister (gemmes pr. enhed og
  bruger), og træk i ≡ for at ændre rækkefølgen på dine lister.
- **Swipe til venstre** på en påmindelse for *Markér* og *Slet*. Slet kan
  fortrydes i nogle sekunder. **Hold
  fingeren** på en påmindelse i en liste og træk for at flytte den.
- **Søg** i titler, noter og tags.
- Følger Home Assistants lyse og mørke tema. Store trykflader, så det fungerer
  på en vægskærm i køkkenet.

### Dashboards: hele appen og små kort

**En hel dashboard til appen.** Opret et nyt dashboard under *Indstillinger →
Dashboards → Tilføj dashboard → Nyt dashboard fra bunden*. Åbn ⋮ → *Rediger
dashboard* → ⋮ → *Rå konfigurationseditor*, erstat alt med

```yaml
strategy:
  type: custom:ha-reminders
```

og gem. Dashboardet viser nu appen på hele siden og holder sig selv opdateret.
`start`, `layout` og `hide_lists` kan sættes under `strategy:` som på kortet.
Vil du hellere bygge det selv, så brug visningstypen *Panel* med kortet
`custom:ha-reminders-card` og `full_page: true`.

**Små kort til dine daglige sider.** Begge findes i kortvælgeren og har en
visuel editor.

*Påmindelser – liste* viser en liste eller en smart liste som et lille kort,
ligesom widgetten på iPhone. Sæt kryds ved cirklen, og skriv nye påmindelser
i feltet nederst. Et tryk på overskriften åbner listen i appen.

```yaml
type: custom:ha-reminders-list-card
entity: todo.indkob      # eller list: today / scheduled / all / flagged
max_items: 6             # valgfri
show_add: true           # valgfri: feltet "Ny påmindelse"
open_path: /lovelace-paamindelser/reminders  # valgfri: hvor et tryk på overskriften fører hen
```

Et tryk på overskriften åbner som standard sidepanelet (`/ha-reminders`). Har
du slået sidepanelet fra, så sæt `open_path` til dit eget dashboard.

*Påmindelser – hurtig tilføj* er et felt til at skrive på en liste, fx
indkøbslisten i køkkenet. Tidligere varer fra listen vises som genveje; et tryk
sætter varen på listen igen, i den samme sektion.

```yaml
type: custom:ha-reminders-add-card
entity: todo.indkob
suggestions: true        # valgfri: vis tidligere varer
max_suggestions: 8       # valgfri
```

**Tilføj-entiteter.** Hver liste har også en tekst-entitet, fx
`text.tilfoj_til_indkob`. Det, du skriver, bliver en påmindelse på listen, og
feltet tømmes igen efter et øjeblik. Den kan bruges i almindelige kort, i mobilappens widgets og
i automationer (`text.set_value`). Dato og tid forstås som i Assist:
*Mælk i morgen kl 8*.

### Sidepanelet

Integrationen tilføjer også **Påmindelser** i Home Assistants sidepanel: den
samme app i fuld skærm. Du kan slå det fra under **Indstillinger → Enheder og
tjenester → HA Reminders → Konfigurer → Sidepanel**.

Kortet bruger Material Design-ikoner og systemets skrifttype, ikke Apples egne
ikoner eller skrifter.

## Licens

[MIT](LICENSE)
