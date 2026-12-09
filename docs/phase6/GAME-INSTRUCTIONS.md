# Game instructions (Phase 6E)

A concise bilingual **How to Play** for each of the eight games, at `/nasil-oynanir` (public, no account, also
while registration is closed, linked from the footer and from every game on the Games page, with an anchor per
game id: `#pisti`, `#satranc`, `#dama`, `#tavla`, `#okey`, `#okey-101`, `#ihaleli-batak`, `#esli-batak`).
The text follows the interface language; the language switch is on the page.

## Source of truth

Every statement was written from the rules the **engines implement**, taken from `docs/games/*.md` and the
engine constants, not from general descriptions of the games. Where a platform variant differs from a
common club rule, the page states the implemented rule (for example: automatic draws without claims in Satranç,
no doubling cube and no triple game in Tavla, 12-13-1 but not 13-1-2 in Okey, no redeal in Batak, the
opening-Vale handling and last-card pişti in Pişti). Variant reasoning stays in `docs/games/*.md`.

## Page structure

Each game has the same seven sections, so the page and the tests are uniform:

| Section             | Content                                                                          |
| ------------------- | -------------------------------------------------------------------------------- |
| Goal                | What wins the game                                                               |
| Players             | Seat count, partners, deck or tile set                                           |
| How a turn works    | Deal/setup and the sequence of a turn                                            |
| Key rules           | Restrictions and special cases (mandatory capture, follow suit, opening, bar, …) |
| Scoring and winning | Points, multipliers, end of game, ties, draws, resignation                       |
| Room options        | The options the room form offers for that game                                   |
| Controls            | How to play it in this interface, including the confirm steps                    |

## Coverage

| Game                           | Players | Options in the room form              | Sources                 |
| ------------------------------ | ------- | ------------------------------------- | ----------------------- |
| Pişti                          | 2 or 4  | target 51/101/151; partners with four | `docs/games/pisti.md`   |
| Satranç / Chess                | 2       | none                                  | `docs/games/satranc.md` |
| Türk Daması / Turkish Draughts | 2       | none                                  | `docs/games/dama.md`    |
| Tavla / Backgammon             | 2       | match points 1/3/5/7                  | `docs/games/tavla.md`   |
| Okey                           | 4       | starting points 10/20/30              | `docs/games/okey.md`    |
| 101 Okey                       | 4       | partners; 1/3/5/7/9/11 hands          | `docs/games/okey.md`    |
| İhaleli Batak                  | 4       | 4/8/12 hands                          | `docs/games/batak.md`   |
| Eşli Batak                     | 4       | 4/8/12 hands                          | `docs/games/batak.md`   |

`apps/web/test/i18n.test.ts` checks that all eight ids exist in both languages with all seven sections
non-empty and with the same list lengths. `e2e/i18n.e2e.ts` opens the page in both languages without an
account, checks every game section and the anchor.

## Where the text lives

`apps/web/src/i18n/messages/howto.ts` (dictionary) and `apps/web/src/pages/how-to-play.tsx` (page). Game
names come from the catalogue dictionary, so the page uses the same names as the rest of the interface.

## Maintenance rule

A change to an engine rule or a room option that a player can notice must update the dictionary in the same
change (both languages), and the matching `docs/games/*.md`.
