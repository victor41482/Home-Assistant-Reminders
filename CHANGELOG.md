# Ændringslog

## Ikke udgivet

### Krav
- Kræver nu Home Assistant **2026.12** eller nyere. HACS viser ikke opdateringen
  til ældre versioner.

### Nyt
- **Tavlevisning** af en liste: sektionerne bliver kolonner, og kortene kan
  trækkes mellem dem. Vælges i ⋯ på listen og gemmes pr. enhed.
- **Egne filtre** (smarte lister): forfald, markering, mindste prioritet,
  lister og tags. De vises som fliser på forsiden og tæller åbne påmindelser.
- **Skabeloner**: gem en liste som skabelon og opret nye lister ud fra den,
  også fra automationer med den nye tjeneste `ha_reminders.apply_template`.
- Lagringsskemaet er nu 1.4. Eksisterende data opdateres uden ændringer.

### Kortet og sidepanelet
- Tryk på den tomme plads under påmindelserne for at tilføje en ny, også i de
  smarte lister (I dag, Planlagt, Markeret, Alle).
- *Tilføj note* under titlen, når man skriver en ny påmindelse eller retter en
  i listen. Enter gemmer, Escape fortryder. På et
  fysisk tastatur giver Skift+Enter en ny linje i noten.
- Rettet: appen kunne sidde fast i træk-tilstand (og ikke kunne scrolle), når man
  skrev i en note eller gik videre til næste linje.

## 0.2.0

### Dashboards
- Nyt kort *Påmindelser – liste*: en liste eller smart liste som lille kort,
  hvor man kan sætte kryds og tilføje.
- Nyt kort *Påmindelser – hurtig tilføj*: skriv på fx indkøbslisten, med
  tidligere varer som genveje.
- Dashboard-strategien `custom:ha-reminders` giver et helt dashboard med appen
  på hele siden. Kortet har også `full_page` til visningstypen Panel.
- En tekst-entitet pr. liste (*Tilføj til Indkøb*): det, der skrives, bliver
  en påmindelse på listen.
- Sidepanelet kan åbnes direkte på en liste med `?start=<liste>`.

## 0.1.1

### Kortet og sidepanelet
- Tilpasset gentagelse: hyppighed, interval og ugedage, fx hver 2. uge mandag
  og onsdag. Alle gentagelser kan slutte på en dato eller efter et antal gange.
- Slet kan fortrydes i 5 sekunder.
- *Rediger* på forsiden: vis eller skjul smarte lister og træk dine lister i
  ny rækkefølge.
- Hurtigvalg for dato: I dag, I morgen, Weekend og Næste uge.
- Visuel editor til kortets indstillinger.
- Overgange som på iPhone: lister glider ind og ud, ark glider op og ned.

### Entiteter og tjenester
- Sensorerne *I dag*, *Forfaldne* og *Markeret* tæller åbne påmindelser og
  viser dem i attributten `reminders`.
- En kalender pr. liste med påmindelser og kommende gentagelser.
- `ha_reminders.add` kan nu sætte sektion og tidlig påmindelse.

## 0.1.0

Første fulde udgave.

### Kortet og sidepanelet
- Kort (`custom:ha-reminders-card`) og sidepanel med en app i stil med
  Påmindelser på iPhone og iPad. Kortet har forside med smarte lister (I dag,
  Planlagt, Alle, Markeret, Fuldført) og egne lister med farve og ikon.
- Listevisning med hurtig tilføjelse (Enter giver næste række), redigering
  direkte i rækken og fuldførte påmindelser, der bliver stående et øjeblik.
  Swipe giver *Markér* og *Slet*. Langt tryk og træk flytter en påmindelse.
- Detaljeark med noter, URL, dato med kalender, tid, gentagelse, tidlig
  påmindelse, sted, tags, markering, prioritet, liste, sektion og underopgaver.
- Sektioner i lister.
- Søgning, lyst og mørkt tema og to kolonner, når der er plads.
- Kortindstillingerne `start`, `layout` og `hide_lists`.

### Påmindelser
- Hændelsen `ha_reminders_reminder_due` sendes ved forfaldstidspunktet, ved
  tidlig påmindelse og ved ankomst til eller afgang fra en zone.
- Notifikationer til mobilappen med knapperne *Fuldfør* og *Udsæt*.
- Påmindelser, der forfaldt, mens Home Assistant var slukket, giver besked
  efter opstart.

### Stemmestyring
- Danske sætninger til Assist: *mind mig om …*, *påmind mig om … på
  indkøbslisten*, *hvad skal jeg huske i dag*. Danske dato- og tidsudtryk som
  *i morgen kl 8*, *halv ni* og *om et kvarter*.

### Data og integration
- Lister og påmindelser er `todo`-entiteter.
- Tjenesterne `add`, `complete`, `snooze`, `flag` og `move`.
- WebSocket-API til kortet.
- Data ligger lokalt i Home Assistant (datamodel 1.3). Ældre data opgraderes
  automatisk.
- Integrationens eget ikon vises i Home Assistant.

## 0.0.1

- Første testudgivelse: datamodel, lagring, to-do-entiteter og tjenester.
