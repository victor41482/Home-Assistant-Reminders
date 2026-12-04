# Ændringslog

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
