# Køreplan og designnoter

Fase 0 og 1 er bygget. Resten er planlagt; tekniske valg kan stadig ændres.

## Datamodel (fase 1, bygget)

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

## Fase 2: Entiteter, WebSocket og services

- `todo`-platform: én `TodoListEntity` pr. liste med `CREATE`, `UPDATE`,
  `DELETE`, `MOVE`, `SET_DUE_DATE`, `SET_DUE_DATETIME` og
  `SET_DESCRIPTION`. Lister oprettes/fjernes dynamisk via store-listeneren.
  Underopgaver vises ikke som selvstændige todo-items (HA understøtter ikke
  hierarki); de vises i kortet.
- WebSocket-API `ha_reminders/...`: `lists`, `reminders`, CRUD-kommandoer og
  `subscribe`, der sender et øjebliksbillede og derefter ændringer.
- Services: `add`, `complete`, `snooze`, `flag`, `move` (med
  `services.yaml` og oversatte beskrivelser).
- Fejl oversættes via `translation_key` på exceptions.

## Fase 3: Planlægger og notifikationer

- `async_track_point_in_time` for næste forfaldstidspunkt (genplanlægges ved
  ændringer). Hele-dagen-påmindelser udløses på et konfigurerbart tidspunkt
  (standard 09:00).
- Event `ha_reminders_reminders_due` med påmindelsens data, så automationer
  kan reagere.
- Valgfri notifikation via konfigurerede `notify`-tjenester med knapperne
  *Fuldfør* og *Udsæt* (mobile app actions), håndteret via
  `mobile_app_notification_action`.
- Zone-triggere: lytter på `person`/`device_tracker`-tilstand og udløser ved
  `enter`/`leave` af zonen.

## Fase 4: Kortet

- Smarte lister: *I dag*, *Planlagt*, *Alle*, *Markeret*, *Fuldført*, plus egne
  lister med farve og ikon.
- Detaljeark (titel, noter, dato/tid, gentagelse, prioritet, flag, tags, URL,
  sted, underopgaver), søgning, træk for at sortere, swipe for at
  fuldføre/slette.
- Lyst/mørkt tema, touch-venligt til køkkenskærm, kan registreres som
  sidepanel.
- Live-opdatering via WebSocket-subscribe.

## Fase 5: Assist

- Egne danske sætninger (`custom_sentences/da`) og en intent-handler, fx
  "mind mig om X i morgen kl 8" og "tilføj mælk til indkøb".

## Fase 6: v0.1.0

- Brand-ikon, gennemgang af HACS-krav, tag `v0.1.0`.
