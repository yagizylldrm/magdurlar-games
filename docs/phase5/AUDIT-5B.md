# Phase 5B: interaction audit of the other seven games

Audit and proposal, based on the web boards at d13b1ad. **Status (2026-12-07):** the approved subset is implemented (`PLAN-5B.md`, `../reviews/phase5b.md`). Not done: takeback requests, a desktop two-step preference for cards, and a confirm step for 101 "Aç" (the button now shows the total).

## Today

| Game                 | Reversible before sending                                                        | One click commits                                               | Turn feedback                                    |
| -------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| Satranç              | Piece selection; promotion dialog with "Vazgeç"; resign and draw offer confirm   | The destination click sends the move                            | "Sıra sende" / "Sıra: ad"                        |
| Türk Daması          | Piece selection; multi-capture path built locally until complete; resign confirm | The last square sends the move; **draw offer has no confirm**   | Same, plus "Taş almak zorunlu"                   |
| Pişti                | Phones: select, then "Oyna: kart"                                                | Desktop: one click plays                                        | Same indicator                                   |
| İhaleli / Eşli Batak | Card play as in Pişti                                                            | Desktop card play; **bid, pass and trump suit on every device** | Indicator and a phase chip                       |
| Okey                 | Rack order, selection                                                            | Draw, discard (select + button), finish                         | Hint line ("Desteden çek…", "Bir taş seç ve at") |
| 101 Okey             | As Okey, plus pending groups and "Grupları temizle", removable until sent        | Open, lay off, lay new, take-and-open, discard                  | Same hint line, opening threshold cue            |

Already supported, so not to be rebuilt: two-step card play on phones, local meld grouping and clearing, sort buttons, promotion cancel, resign confirms, exactly-once turn sound.

## Proposed policy

A committed move is never reversed by one player. Anything that reveals information is final.

| Game          | Proposal                                                                                                                                                                                     | Priority |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Satranç, Dama | Optional "Hamleyi onayla" preference (off by default): the move is previewed with "Gönder" / "Vazgeç" before it is sent.                                                                     | 1        |
| Satranç, Dama | Mutually approved takeback ("Geri alma iste"): server action like the draw offer, last ply only, expires when the opponent moves, never after game end. Needs engine work and board history. | 3        |
| Dama          | Confirm step for the draw offer, as in chess.                                                                                                                                                | 1        |
| Pişti, Batak  | Offer the two-step confirm on desktop as a preference. No undo after a card is sent.                                                                                                         | 2        |
| Batak         | Confirm bid, pass and trump choice (select, then "Onayla"). These are the costliest misclicks found.                                                                                         | 1        |
| Okey          | One-step undo of the local rack layout (sort or move). No undo of draw or discard.                                                                                                           | 2        |
| 101 Okey      | Undo of the last local group (besides clear all). Confirm "Aç" with the total points shown. Never undo draws, discards or openings.                                                          | 2        |

## Turn messages

Replace the bare turn indicator with one live status line per board, as Tavla now has (reuse its pattern):

| Game     | Messages                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| Satranç  | "Sıra sende — Hamleni yap" · "Şah altındasın" · "Rakibin hamlesi bekleniyor" · "Beraberlik teklifine yanıt ver"  |
| Dama     | "Sıra sende — Hamleni yap" · "Sıra sende — Taş almak zorunlu" · "Almaya devam et" · "Rakibin hamlesi bekleniyor" |
| Pişti    | "Sıra sende — Kart oyna" · "{ad} kart oynuyor" · "Yeni el dağıtıldı"                                             |
| Batak    | "Sıra sende — İhale ver veya pas geç" · "Koz seç" · "Sıra sende — Kart oyna" · "{ad} bekleniyor"                 |
| Okey     | "Sıra sende — Taş çek" · "Sıra sende — Taş at" · "{ad} oynuyor"                                                  |
| 101 Okey | "Sıra sende — Taş çek veya aç" · "Açabilirsin: {puan}" · "Sıra sende — Taş at" · "{ad} oynuyor"                  |

Suggested order: status lines and the Batak and Dama confirms first (web only), then the preferences and local undo, and takeback requests last because they change the protocol.
