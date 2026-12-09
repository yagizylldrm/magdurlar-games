# Translation glossary (Phase 6E)

Consistent wording for Turkish (source) and English. Traditional game names stay in both languages.
Where English needs help, the game name is shown as "English (Traditional)" in the catalogue, headings and
How to Play; inside sentences the short name is used.

## Games

| Turkish            | English                       | Note               |
| ------------------ | ----------------------------- | ------------------ |
| Satranç            | Chess (Satranç)               | Id `satranc`       |
| Tavla              | Backgammon (Tavla)            | Id `tavla`         |
| Türk Daması / Dama | Turkish Draughts (Dama)       | Id `dama`          |
| Pişti              | Pişti                         | Kept               |
| Okey               | Okey                          | Kept               |
| 101 Okey           | 101 Okey                      | Kept               |
| İhaleli Batak      | Auction Batak (İhaleli Batak) | Id `ihaleli-batak` |
| Eşli Batak         | Partners Batak (Eşli Batak)   | Id `esli-batak`    |

## Terms

| Turkish                  | English                                 | Note                                             |
| ------------------------ | --------------------------------------- | ------------------------------------------------ |
| Masa / oda               | Table / room                            | "Table" in the product; "room code" for the code |
| Masa kur                 | Create table                            |                                                  |
| Kodla katıl              | Join with code                          |                                                  |
| Hazırım                  | I'm ready                               |                                                  |
| Lobi                     | Lobby                                   |                                                  |
| Sıra sende               | Your turn                               |                                                  |
| Teslim ol                | Resign                                  |                                                  |
| Beraberlik               | Draw                                    |                                                  |
| Pat                      | Stalemate                               |                                                  |
| Mat                      | Checkmate                               |                                                  |
| Rok / geçerken alma      | Castling / en passant                   |                                                  |
| Taş (Dama, Okey)         | Piece / man (Dama); tile (Okey)         |                                                  |
| Dama (taş)               | King                                    | In Turkish Draughts                              |
| Pul (Tavla)              | Checker                                 |                                                  |
| Kırık                    | Bar                                     |                                                  |
| Toplama                  | Bearing off                             | "Off" on the board                               |
| Mars                     | Mars (gammon)                           | Scores 2; kept as the Turkish name               |
| Zar                      | Die / dice                              |                                                  |
| Gösterge                 | Indicator                               |                                                  |
| Okey (taş)               | Okey (the wild tile)                    |                                                  |
| Sahte okey               | False joker                             |                                                  |
| Seri / Per / Çift        | Run / Set / Pair                        | "Meld" for any laid group                        |
| Işlek taş                | Playable tile (işlek)                   | Penalty in 101 Okey                              |
| Elden bitme              | Finishing from hand (elden bitme)       |                                                  |
| Istaka                   | Rack                                    |                                                  |
| Deste                    | Stock                                   |                                                  |
| Pişti / Vale piştisi     | Pişti / Jack pişti                      |                                                  |
| Vale                     | Jack                                    |                                                  |
| İhale / Pas / Koz        | Bid / Pass / Trump                      |                                                  |
| El (Batak, Pişti)        | Trick (when played) / hand (when dealt) | Batak "el" = trick in play, hand in scoring      |
| Onayla / Vazgeç / Gönder | Confirm / Cancel / Send                 |                                                  |
| Yasal metinler           | Legal documents                         |                                                  |
| Gizlilik Politikası      | Privacy Policy                          | Document name, not translated legal meaning      |
| KVKK Aydınlatma Metni    | KVKK Information Notice                 |                                                  |
| Kullanım Koşulları       | Terms of Service                        |                                                  |

## Style

- Turkish: informal "sen" in the interface, short imperative buttons, no exclamation marks except Pişti call-outs.
- English: sentence case, plain verbs ("Take a seat", "Leave table"), British spelling for dates (`en-GB`).
- Numbers and dates always go through Intl; never hard-coded separators.
- Card suits: Spades/Hearts/Diamonds/Clubs ↔ Maça/Kupa/Karo/Sinek; ranks Ace/Jack/Queen/King ↔ As/Vale/Kız/Papaz.
