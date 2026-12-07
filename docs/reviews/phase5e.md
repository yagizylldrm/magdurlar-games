# Phase 5E — final release verification

## Codex reviews (gpt-6.2-sol, high, read-only)

Full Phase 5 diff `d13b1ad..0c4918c`: one high, three medium. All confirmed and fixed.

| #        | Finding                                                                                                                 | Fix                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1 (high) | CI's `bun run lint` failed on seven Phase 5 Markdown files. Earlier "tracked-file lint" runs had filtered Markdown out. | Formatted; lint now verified on a clean export of the commit                 |
| 2        | A timeout notice arriving during reconnect turned into an offer to sit down again                                       | The closure reason is always asked; a closed notice is kept                  |
| 3        | Okey undo could restore a group after a disconnect in which a tile left and returned (second tab)                       | Groups and history dropped when versions changed while away; tile order kept |
| 4        | A Tavla checker selection came back after a reconnect                                                                   | Cleared on connection change                                                 |

Found by the Firefox run, not by review: focus stayed on a Tavla button that had disabled itself. Fixed.

Follow-up round on the fixes: two medium, **not fixed** (neither introduced by Phase 5):

- If the closure notice arrives while `room:sync` is pending and the reply is a stale snapshot or an error, the reply replaces the notice. Same code path as Phase 4; a narrow race, cleared by reloading.
- A keyboard user's focus is not restored after a disconnect disables the focused control and the game has not moved on. Same as Phase 4 on every board.

No further review round. Nothing found about hidden information or security.

## Upgrade and rollback rehearsal

Throwaway production-mode compose stack: Phase 4 (`d13b1ad`) with invitation registration, upgraded in place to Phase 5, then rolled back by the documented steps. Passed:

- Phase 4 sessions and passwords work; nine saved games of all eight kinds load with byte-identical stored state and accept moves; private-room code and link work.
- A Tavla turn half played under Phase 4 keeps board and dice, and its committed step cannot be undone.
- A Phase 5 draft is identical after an API restart and reconnect; undo works.
- Registration without a code works; the sixth sign-up from one address gets 429.
- Rooms abandoned two hours earlier closed 20 s after start; a freshly abandoned game closed at 303 s despite a restart; connected tables stayed.
- The rollback script committed the complete turn and kept the partial one's steps; Phase 4 continued all games, and accounts made on Phase 5 log in.

A game-winning unconfirmed turn under rollback is covered by an integration test, not by this rehearsal.

## Verification

Product code: `6572c67`. Test-only commits follow it.

| Check                                                         | Result    |
| ------------------------------------------------------------- | --------- |
| Unit                                                          | 591 / 591 |
| Integration                                                   | 137 / 137 |
| Typecheck, lint (clean export, 336 files), `git diff --check` | clean     |
| Production build, engine-leak (33 files)                      | passed    |
| Chromium E2E, retries disabled, `52da2dc`                     | 65 / 65   |
| Firefox + WebKit subset (Phase 5B, 5E, Tavla, disconnect)     | 28 / 28   |
| Docker smoke                                                  | passed    |

The first full Chromium run had one failure: a test read the sender's state before the sender's update arrived. The test was corrected, repeated five times, and the whole suite rerun.
