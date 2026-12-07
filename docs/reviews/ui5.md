# UI-5 review: gameplay feel, motion, audio and interaction

Branch `feat/phase4-ui-1b`, base `4142c4d`. Web-only: no engine, API, scoring or migration changes.

## Design

- **Events, not state.** `lib/game-events.ts` derives presentation events (public facts only: seats, squares, counts; never cards or tiles) from a _clean_ transition: same `gameSessionId` and `version === prev + 1`. The first snapshot, duplicates, stale or gapped projections, other sessions and sync replies (`markSynced`) produce nothing.
- **One provider.** `FeedbackProvider` (wraps the whole room) turns events into a short-lived batch (900 ms) used by `useFx*`, plays one prioritised sound plus an optional delayed turn chime, and vibrates when enabled. Effects never send, delay or gate an action.
- **Audio.** `lib/audio.ts`: Web Audio synthesis, no files, no network. Lazy context created on the first gesture (pointerdown/up, keydown), per-sound spacing plus a 30 ms global floor, honours prefs, `dispose()` on unmount. Source ~8.5 kB (≈3 kB gzip). 12 sounds: deal, play, collect, move, capture, dice, tile, turn, pisti, win, round, error.
- **Prefs.** `lib/prefs.ts`, localStorage `mg.prefs.v1`: sound, volume, turn sound, motion (system/on/off) and vibration (only offered if `navigator.vibrate`). Profile page panel `gameplay-prefs`; mute button in the game header. `html[data-motion]` drives CSS; `off` zeroes durations, `system` follows `prefers-reduced-motion`.
- **Motion tokens** (styles.css): instant 100 ms, select 150, move 200, round 320, celebrate 700; CSS keyframes/`@utility` classes `fx-pop|deal|ring|bump|shake|roll|celebrate|rise`; WAAPI for FLIP rearrangement and piece slides (`lib/use-flip.ts`).

## Effects per game

| Game                 | Effects                                                                                                                                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pişti                | deal stagger, play pop on the pile top, capture ring, pişti celebrate, score bump, FLIP hand rearrangement                                                                                                                                                                            |
| İhaleli / Eşli Batak | deal, card-played pop, trick-won ring, bid pulse on the auction bar, trump badge pop                                                                                                                                                                                                  |
| Satranç              | piece slide from origin, capture flash, check pulse on the king, promotion pop                                                                                                                                                                                                        |
| Dama                 | slide along the move, capture flash, king pop                                                                                                                                                                                                                                         |
| Tavla                | dice roll on server values, changed point rings, bar ring on a hit, tray ring on bear-off                                                                                                                                                                                             |
| Okey / 101           | draw bump on the stock, discard pop on that seat's pile, new tile pop, rack FLIP on sort/rearrange, deal stagger, meld and pending-group pop, 101 opening cue (`open-total[data-enough]` and "✓ Açabilirsin"), collapsible phone meld panel (forced open while a lay-off is possible) |
| All                  | turn ring when it becomes your turn, result rise and win celebrate                                                                                                                                                                                                                    |

## Decisions

- Touch drag-and-drop for rack reordering was not added: tap-select with the arrow buttons and keyboard already cover it with larger, more reliable targets (UI-4); drag would add a competing gesture to the tap-to-select flow.
- Rack diff for the "new tile" effect uses only the viewer's own rack.

## Codex review (one round, effort high)

| #   | Finding                                                                                   | Verdict   | Resolution                                                                                              |
| --- | ----------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Sync reply after missing exactly one move replays its effects and the turn chime          | confirmed | sync replies are marked (`markSynced`) and only reset the baseline and clear queued cues; unit test     |
| 2   | Audio unlock on `pointerdown` misses touch user activation (WebKit)                       | confirmed | unlock also on `pointerup`; listeners stay for the room's lifetime so a re-suspended context is resumed |
| 3   | Keyed `role=status` turn indicator remounts and can swallow the announcement              | confirmed | node stays mounted; only a class toggles                                                                |
| 4   | E2E asserted `table-top` after the first Pişti card; a capture removes it (~20% of deals) | confirmed | assertions now accept play or capture effects; the mute test waits on the turn indicator                |

## Limitations

- Effects are verified by DOM class/animation presence and a stubbed AudioContext, not by listening or by frame capture; sound design needs a human ear.
- The Tavla dice roll is a CSS shake over the server faces; there is no physical simulation.
- Vibration is untested on real hardware (Chromium desktop only).
