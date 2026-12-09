import { define } from "../define.ts";

/**
 * How to Play. One entry per game id, written from the rules the server engines actually implement
 * (docs/games/*.md). Every game has the same sections so the page and the completeness tests are uniform.
 */
export const howto = define({
  tr: {
    title: "Nasıl oynanır",
    lead: "Her oyunun kısa kuralları. Hesap gerekmez; sunucu kuralları uygular, geçersiz hamle kabul edilmez.",
    jump: "Oyuna git",
    backToTop: "Başa dön",
    sections: {
      goal: "Amaç",
      players: "Oyuncular",
      turn: "Sıra nasıl işler",
      rules: "Bilinmesi gerekenler",
      scoring: "Puan ve kazanma",
      options: "Oda seçenekleri",
      controls: "Kontroller",
    },
    games: {
      pisti: {
        goal: "Masadaki yığını almak ve en çok puanı toplamak. Bir taraf hedef puana ulaşıp tek başına öndeyse oyunu kazanır.",
        players:
          "2 oyuncu ya da 4 oyuncu. Dört kişiyle varsayılan olarak karşılıklı oturanlar ortaktır; ortaksız (herkes kendi başına) da seçilebilir. 3 kişiyle oynanmaz.",
        turn: [
          "Masaya dört kart konur: üçü kapalı, en üstteki açık. Sonra herkese dörder kart dağıtılır; eller bitince dörder kart daha gelir.",
          "Dağıtıcıdan sonraki oyuncu başlar; sıra bir sonraki oyuncuya geçer. Sırası gelen elinden bir kart oynar.",
        ],
        rules: [
          "Oynadığın kartın sayısı masadaki en üst kartla aynıysa ya da kartın Vale (J) ise tüm yığını alırsın.",
          "Boş masaya oynanan kart (Vale bile) yalnızca yere konur.",
          "Yığında tek kart varken aynı sayıyla alırsan pişti yaparsın. Tek Valeyi Valeyle alırsan Vale piştisi olur.",
          "Tek bir Vale yığındaki alt kartı pişti yapmaz; yalnızca alır.",
          "Elin son kartıyla yapılan pişti puan getirmez. El bitince masada kalan kartları son alan alır.",
        ],
        scoring: [
          "Her As 1, her Vale 1, Sinek 2 (♣2) 2 puan, Karo 10 (♦10) 3 puan; en çok kartı toplayan 3 puan alır (eşitlikte kimse almaz).",
          "Her pişti 10, her Vale piştisi 20 puan.",
          "Ortaklı oyunda ortaklar kartları, pişti ve puanı birlikte sayar.",
          "Bir el sonunda hedef puana ulaşan ve tek başına en yüksek puanlı taraf kazanır. Eşitlik sürerse yeni el oynanır.",
        ],
        options: ["Hedef puan: 51, 101 (varsayılan) veya 151.", "Dört kişiyle: ortaklı ya da ortaksız."],
        controls: [
          "Kartına dokun ya da tıkla; telefonda önce seçilir, sonra “Oyna” ile gönderilir.",
          "Yalnızca tepedeki kart görünür; rakiplerin elleri ve kapalı kartlar gizli kalır.",
        ],
      },
      satranc: {
        goal: "Rakibin şahını mat etmek: şah tehdit altında ve kurtulmasının yolu yok.",
        players: "2 oyuncu. Renkleri sunucu rastgele dağıtır; beyaz başlar.",
        turn: [
          "Sırayla bir taş oynarsın. Rok, geçerken alma (en passant) ve piyon terfisi (vezir, kale, fil ya da at) dahil bütün FIDE hamleleri geçerlidir.",
          "Kendi şahını tehdit altında bırakan hamle yapılamaz.",
        ],
        rules: [
          "Pat (hamle yok, şah tehdit altında değil) berabere biter.",
          "Aynı konumun üçüncü tekrarı, 50 hamle (100 yarım hamle) boyunca taş alınmaması ve piyon oynanmaması, yetersiz materyal (ör. şah–şah, şah+fil–şah, şah+at–şah) otomatik beraberliktir; talep etmen gerekmez.",
          "Süre sayacı yoktur.",
          "İstediğin zaman, sıran olmasa bile teslim olabilirsin. Beraberlik teklif edebilirsin; rakip kabul ederse oyun berabere biter.",
        ],
        scoring: ["Kazanan 1, kaybeden 0 puan alır; beraberlikte ikisi de 0,5."],
        options: ["Oda seçeneği yoktur."],
        controls: [
          "Önce taşı, sonra gideceği kareyi seç. Geçerli kareler vurgulanır; terfide taşı seçersin.",
          "“Hamle onayı” tercihini açtıysan hamle “Gönder” ile onaylanır; Esc seçimi iptal eder.",
          "Teslim ve beraberlik için ayrı düğmeler vardır; teslim onay ister.",
        ],
      },
      dama: {
        goal: "Rakibin bütün taşlarını almak ya da hamlesiz bırakmak.",
        players:
          "2 oyuncu. Sekiz sıralı 8×8 tahtanın 64 karesi de kullanılır; her oyuncunun 16 taşı vardır, beyaz başlar.",
        turn: [
          "Taş (piyon) bir kare ileri ya da yana gider; geriye ve çapraz gitmez.",
          "Dama (vezir) yatay ve dikey olarak istediği kadar uzağa gider.",
        ],
        rules: [
          "Almak zorunludur. Taş, bitişik rakip taşın üzerinden ileri ya da yana, hemen arkasındaki boş kareye atlar; dama arada yalnızca boş kare olan tek rakip taşın üzerinden atlayıp ötesindeki herhangi bir boş kareye konar.",
          "Birden çok seçenek varsa en çok taş alan dizi oynanmalıdır (taş ve dama eşit sayılır). Alma zinciri sürdürülebildiği sürece devam eder.",
          "Alınan taşlar hemen kaldırılır; bir damanın zincir içinde 180° geri dönmesi yasaktır.",
          "Son sıraya hamleyi bitiren taş dama olur; zincir ortasında son sıraya ulaşan taş zincir bitene kadar taş gibi devam eder.",
          "Her oyuncuda yalnızca birer dama kalırsa ya da 100 yarım hamle boyunca alma ve ileri taş hamlesi olmazsa oyun berabere biter.",
        ],
        scoring: [
          "Kazanan 1, kaybeden 0 puan alır; beraberlikte ikisi de 0,5.",
          "Teslim olabilirsin (sıran olmasa da) ya da beraberlik teklif edebilirsin.",
        ],
        options: ["Oda seçeneği yoktur."],
        controls: [
          "Taşı seç, sonra iniş karelerini sırayla seç; yol tamamlanınca hamle gönderilir (onay tercihiyle “Gönder” gerekir).",
          "Alma sırasında alınacak taşlar vurgulanır.",
        ],
      },
      tavla: {
        goal: "15 pulunun hepsini önce kendi evine getirip toplamak; maçı belirlenen puana ilk ulaşarak kazanmak.",
        players: "2 oyuncu. Beyaz 24 → 1 yönünde (evi 1–6), siyah 1 → 24 yönünde (evi 19–24) ilerler.",
        turn: [
          "Başlangıçta her oyuncu bir zar atar; büyük atan başlar ve sonra iki zarı birlikte atar. Eşitlikte yeniden atılır.",
          "Her zar için bir hamle yapılır; çift gelirse dört hamle yapılır. Hamleler “Turu bitir” ile onaylanana kadar geri alınabilir.",
          "Oynanabilir hamle yoksa sıra otomatik geçer.",
        ],
        rules: [
          "Kırık (barda) pulun varsa önce onu girmen gerekir.",
          "İki veya daha çok rakip pul bulunan hane kapalıdır. Tek rakip pul (açık pul) varsa vurulur ve kırığa gider.",
          "Toplamaya, 15 pulun hepsi evdeyken başlanır; tam zarla ya da daha yüksek zarla en uzak puldan toplanır.",
          "Mümkün olduğu kadar çok zar oynamalısın; iki farklı zardan yalnızca biri oynanabiliyorsa büyük olan oynanır.",
          "Doubling küpü yoktur.",
        ],
        scoring: [
          "Oyunu kazanan 1 puan alır; rakip hiç pul toplamadıysa mars olur ve 2 puan alır. Katmerli mars yoktur.",
          "Maç puanına ilk ulaşan kazanır. Oyun bitince bir oyuncu zar attığında bir sonraki oyun başlar.",
          "İstediğin zaman, sıran olmasa da teslim olabilirsin; teslim maçın tamamını kaybettirir.",
        ],
        options: ["Maç puanı: 1, 3, 5 (varsayılan) veya 7."],
        controls: [
          "Pulu seç, ardından yeşil işaretli haneye dokun. Geri al, Baştan al ve Turu bitir düğmeleri vardır.",
          "Gönderilmemiş hamleler rakibe de görünür ancak turu bitirene kadar kesin değildir.",
        ],
      },
      okey: {
        goal: "Elindeki 14 taşı seri ve perlere (ya da 7 çifte) ayırıp bir taş atarak eli bitirmek.",
        players:
          "4 oyuncu, 106 taş: dört renk × 1–13 × 2 ve 2 sahte okey. Gösterge, rastgele çekilen taştır; okey, göstergenin aynı renkte bir fazlasıdır (13’ten sonra 1).",
        turn: [
          "Dağıtıcıdan sonraki oyuncuya 15, diğerlerine 14 taş verilir; 15 taşlı oyuncu çekmeden bir taş atarak başlar.",
          "Sıran geldiğinde desteden bir taş çek ya da önceki oyuncunun attığı taşı al; sonra bir taş at.",
        ],
        rules: [
          "Seri: aynı renkten ardışık en az 3 taş (12-13-1 olur, 13-1-2 olmaz). Per: farklı renklerden aynı sayıdan 3 ya da 4 taş.",
          "Okey her taşın yerine geçer. Sahte okey, okeyin rengi ve sayısını taşır.",
          "Bitirmek için 14 taşı seri ve perlere ya da tam 7 çifte ayırıp 15. taşı atarsın; per ve çift aynı elde karıştırılmaz.",
          "Atış sonrası deste boşalırsa el geçersiz sayılır ve yeniden dağıtılır.",
        ],
        scoring: [
          "Herkes başlangıç puanından başlar (10, 20 ya da 30). Bitiren dışındaki her oyuncu 2 puan kaybeder.",
          "Bitiren son taşı okey olarak atarsa ×2, 7 çiftle bitirirse ×2 olur; ikisi birlikte ×4 eder.",
          "Birinin puanı 0’a ya da altına inince oyun biter; en yüksek puanlı kazanır, eşitlik paylaşılır.",
        ],
        options: ["Başlangıç puanı: 10, 20 (varsayılan) veya 30."],
        controls: [
          "Taşa dokunarak seç; ok düğmeleriyle yana kaydır; “Seri diz” ve “Çift diz” sıralar; geri al son düzenlemeyi geri alır.",
          "Desteden çekmek için desteye, önceki oyuncunun attığı taşı almak için onun yanındaki atılan taşa dokun.",
          "Dizilişin yalnızca sende saklanır; sunucu sadece bitirişte kontrol eder.",
        ],
      },
      "okey-101": {
        goal: "Eli bitirmek ya da elde en az puan bırakmak; belirlenen el sayısı sonunda toplam puanı en düşük olan kazanır.",
        players:
          "4 oyuncu (isteğe bağlı olarak karşılıklı oturanlar ortak). Taş seti ve gösterge/okey Okey ile aynıdır.",
        turn: [
          "Dağıtıcıdan sonraki oyuncuya 22, diğerlerine 21 taş verilir; 22 taşlı oyuncu çekmeden başlar.",
          "Sırada: desteden bir taş çek, isteğe bağlı olarak perlerini aç ya da indir, sonra bir taş at. Önceki oyuncunun attığı taşı yalnızca aynı hamlede kullanmak (açmak ya da bir pere işlemek) şartıyla alabilirsin.",
        ],
        rules: [
          "Açmak için seri ve perlerin toplam değeri en az 101 olmalı ya da en az 5 çiftin olmalı; ikisi aynı açılışta karıştırılamaz.",
          "Açtıktan sonra masadaki seri ve perlere taş işleyebilir, yeni per indirebilirsin. Çiftler uzatılamaz.",
          "Cezalar (+101): açtıktan sonra masadaki bir pere işlenebilecek taşı atmak (işlek taş) ve okey atarak bitirmemek.",
          "Her hamlenin sonunda elinde en az bir taş kalır; son taşı atmak bitirmektir.",
        ],
        scoring: [
          "El sonu: bitiren −101; açmamış oyuncular +202; açmış olanlar elde kalan taşların toplamı (okey 101), çiftle açanlar ×2.",
          "Son taş okeyse tüm sonuçlar ×2; açılışı ve bitişi aynı turda yapan (elden bitme) bir kez daha ×2.",
          "Deste biterse kimse −101 almaz; diğer puanlar çarpansız yazılır.",
          "Ortaklı modda takım toplamı en düşük olan takım kazanır.",
        ],
        options: ["Eşli (karşılıklı ortak) modu.", "El sayısı: 1, 3, 5 (varsayılan), 7, 9 ya da 11."],
        controls: [
          "Taşları seçip “Grup yap” ile per ya da çift oluştur; “Aç”, “Yeni per indir”, “İşle” ve “Bitir” düğmeleri sıra sendeyken etkinleşir.",
          "Yandaki taşı almak için “Yandaki taşla aç/indir” ya da “Yandaki taşı işle” kullanılır.",
        ],
      },
      "ihaleli-batak": {
        goal: "İhale verip aldığın eli tutturmak; en çok puanı toplayan oyuncu kazanır.",
        players: "4 oyuncu, her biri kendi başına; 52 kart, her oyuncuya 13 kart.",
        turn: [
          "İhale: dağıtıcıdan sonraki oyuncudan başlayarak sırayla en az 5 ve en fazla 13 teklif verilir ya da pas geçilir. Pas kesindir; 13 ihaleyi hemen bitirir. Üç oyuncu pas geçerse sonuncu en az 5 vermelidir.",
          "İhaleyi alan koz rengini seçer ve ilk eli açar. Sonra 13 el oynanır.",
        ],
        rules: [
          "Açılan renge uymak zorundasın; mümkünse masadaki o renkteki en yüksek karttan yüksek oynamalısın.",
          "Rengin yoksa koz oynamalısın, mümkünse yükseltmelisin. Kozun yoksa herhangi bir kart oynanır.",
          "Koz, oynanmadan elle açılamaz (elde yalnızca koz varsa açılır).",
          "El en yüksek koz, yoksa açılan renkteki en yüksek kartla alınır; eli alan sonrakini açar.",
        ],
        scoring: [
          "İhaleyi alan: teklifine ulaşırsa aldığı el kadar puan, ulaşamazsa teklifi kadar eksi puan. Diğerleri aldıkları el kadar puan alır.",
          "Oyun sonunda en yüksek toplam kazanır; eşitlik paylaşılır.",
        ],
        options: ["El sayısı: 4, 8 (varsayılan) veya 12."],
        controls: [
          "Teklif sayısını ya da Pas’ı seç, sonra “Onayla”; onaylamadan hiçbir şey gönderilmez.",
          "Koz seçimi aynı şekilde onaylanır. Oynanamayan kartlar soluk görünür; kartına dokun (telefonda iki adım).",
        ],
      },
      "esli-batak": {
        goal: "Ortağınla birlikte verdiğin ihaleyi tutturmak; takım toplamı en yüksek olan kazanır.",
        players: "4 oyuncu, karşılıklı oturanlar ortak (0–2 ve 1–3); 52 kart, 13’er kart.",
        turn: [
          "İhale İhaleli Batak’la aynıdır ancak en az teklif 7’dir (13’e kadar).",
          "İhaleyi alan koz rengini seçip ilk eli açar.",
        ],
        rules: [
          "Renge uyma, yükseltme, koz oynama ve kozu elle açma kuralları İhaleli Batak’la aynıdır.",
          "Takımın aldığı eller birlikte sayılır.",
        ],
        scoring: [
          "Teklif veren takımın birleşik eli teklife ulaşırsa her oyuncu kendi aldığı eli yazar; ulaşamazsa takım teklifi kadar eksi puan alır.",
          "Savunan takım aldığı elleri yazar. Oyun sonunda takım toplamı en yüksek olan takım kazanır; eşitlikte iki takım da kazanır.",
        ],
        options: ["El sayısı: 4, 8 (varsayılan) veya 12."],
        controls: [
          "İhaleli Batak’taki gibi: seçim yap, “Onayla” ile gönder; kartlar iki adımla oynanır.",
          "Takım puanları masanın üstünde görünür.",
        ],
      },
    },
  },
  en: {
    title: "How to play",
    lead: "Short rules for every game. No account needed. The server enforces the rules, so an illegal move is simply refused.",
    jump: "Jump to a game",
    backToTop: "Back to top",
    sections: {
      goal: "Goal",
      players: "Players",
      turn: "How a turn works",
      rules: "Key rules",
      scoring: "Scoring and winning",
      options: "Room options",
      controls: "Controls",
    },
    games: {
      pisti: {
        goal: "Capture the pile on the table and collect the most points. A side that reaches the target score and is alone in front wins.",
        players:
          "2 players, or 4 players. With four, opposite seats are partners by default; playing without partners (everyone for themselves) is an option. Three players is not supported.",
        turn: [
          "Four cards go to the table: three face down and the top one face up. Then everyone gets four cards; when hands run out, four more each are dealt.",
          "The player after the dealer leads and play then passes to the next seat. On your turn you play one card from your hand.",
        ],
        rules: [
          "If the rank of your card matches the top card of the pile, or your card is a Jack (Vale), you take the whole pile.",
          "A card played on an empty table (even a Jack) simply lies there.",
          "Capturing a pile of exactly one card with a matching rank is a pişti. A Jack on a lone Jack is a Jack pişti.",
          "A Jack on a single non-Jack card is only a capture, not a pişti.",
          "A pişti made with the very last card of the hand scores nothing. After the last card, whatever is left on the table goes to the last player to capture.",
        ],
        scoring: [
          "Each Ace 1, each Jack 1, the 2 of Clubs 2, the 10 of Diamonds 3; the side with the most cards gets 3 (nobody on a tie).",
          "Each pişti 10, each Jack pişti 20.",
          "With partners, you share captured cards, pişti and score.",
          "After a hand, the side that has reached the target and is strictly ahead wins. If tied, another hand is played.",
        ],
        options: ["Target score: 51, 101 (default) or 151.", "With four players: partners or no partners."],
        controls: [
          "Click or tap a card; on a phone the first tap selects and “Play” sends it.",
          "Only the top card of the pile is shown; opponents’ hands and the face-down cards stay hidden.",
        ],
      },
      satranc: {
        goal: "Checkmate your opponent’s king: it is attacked and has no escape.",
        players: "2 players. The server picks colours at random; White moves first.",
        turn: [
          "You move one piece in turn. All FIDE moves apply, including castling, en passant and pawn promotion (queen, rook, bishop or knight).",
          "A move that leaves your own king attacked is not allowed.",
        ],
        rules: [
          "Stalemate (no legal move and not in check) is a draw.",
          "A third repetition of the same position, 50 moves (100 half-moves) without a capture or pawn move, and insufficient material (for example king vs king, king and bishop vs king, king and knight vs king) are automatic draws; you do not have to claim them.",
          "There is no clock.",
          "You can resign at any time, even when it is not your turn. You can offer a draw; if your opponent accepts, the game is drawn.",
        ],
        scoring: ["The winner gets 1 point and the loser 0; a draw gives each 0.5."],
        options: ["No room options."],
        controls: [
          "Select the piece, then its destination square. Legal squares are highlighted; you choose the piece on promotion.",
          "With the “confirm moves” preference on, a move is sent with “Send”; Esc cancels the selection.",
          "Resign and draw offers have their own buttons; resigning asks for confirmation.",
        ],
      },
      dama: {
        goal: "Capture all of your opponent’s pieces or leave them without a legal move.",
        players: "2 players. The 8×8 board uses all 64 squares; each side has 16 pieces and White moves first.",
        turn: [
          "A man moves one square forward or sideways, never backwards or diagonally.",
          "A king (dama) moves any distance along a rank or file.",
        ],
        rules: [
          "Capturing is mandatory. A man jumps an adjacent enemy piece forward or sideways onto the empty square right behind it; a king jumps one enemy piece with only empty squares in between and lands on any empty square beyond it.",
          "If you have several options you must play the sequence that captures the most pieces (men and kings count the same). A capture continues while another jump is possible.",
          "Captured pieces are removed at once; a king may not reverse 180° within a capture sequence.",
          "A man that ends its move on the last rank becomes a king; a man that reaches the last rank in mid-capture carries on as a man until the move ends.",
          "If each side has only one king, or 100 half-moves pass without a capture or a forward man move, the game is drawn.",
        ],
        scoring: [
          "The winner gets 1 point and the loser 0; a draw gives each 0.5.",
          "You can resign (even out of turn) or offer a draw.",
        ],
        options: ["No room options."],
        controls: [
          "Select a piece, then choose its landing squares one after another; the move is sent when the path is complete (with the confirm preference you press “Send”).",
          "During a capture the pieces that will be taken are highlighted.",
        ],
      },
      tavla: {
        goal: "Bring all 15 of your checkers home and bear them off first; win the match by being first to the match target.",
        players: "2 players. White moves 24 → 1 (home 1–6), black moves 1 → 24 (home 19–24).",
        turn: [
          "At the start each player rolls one die; the higher roll goes first and then rolls both dice. A tie is rolled again.",
          "Play one move per die; doubles give four moves. Moves can be undone until you press “End turn”.",
          "If no move is possible the turn passes automatically.",
        ],
        rules: [
          "If you have a checker on the bar, you must enter it first.",
          "A point with two or more opposing checkers is blocked. A single opposing checker (a blot) is hit and sent to the bar.",
          "Bearing off starts when all 15 checkers are in your home board: with the exact die, or a higher die from the farthest checker.",
          "You must use as many dice as possible; if only one of two different dice can be played, the larger one is played.",
          "There is no doubling cube.",
        ],
        scoring: [
          "The winner of a game scores 1 point, or 2 (mars) if the opponent has borne off nothing. There is no triple game.",
          "The first player to the match target wins. After a game, the next roll by either player starts the next game.",
          "You can resign at any time, even out of turn; resigning loses the whole match.",
        ],
        options: ["Match points: 1, 3, 5 (default) or 7."],
        controls: [
          "Select a checker, then tap a highlighted point. Undo, Start over and End turn buttons are provided.",
          "Unconfirmed moves are visible to your opponent but are not final until you end the turn.",
        ],
      },
      okey: {
        goal: "Arrange your 14 tiles into runs and sets (or 7 pairs) and finish the hand by discarding one tile.",
        players:
          "4 players, 106 tiles: four colours × 1–13 × 2, plus 2 false jokers. The indicator is a randomly drawn tile; the okey is the next number in the indicator’s colour (13 wraps to 1).",
        turn: [
          "The player after the dealer gets 15 tiles and the others 14; the 15-tile player starts by discarding without drawing.",
          "On your turn, draw a tile from the stock or take the previous player’s discard, then discard a tile.",
        ],
        rules: [
          "Run: at least 3 consecutive tiles of one colour (12-13-1 is allowed, 13-1-2 is not). Set: 3 or 4 tiles of one number in different colours.",
          "The okey stands for any tile. A false joker stands for the okey’s colour and number.",
          "To finish, split 14 tiles into runs and sets or exactly 7 pairs and discard the 15th tile; pairs and melds are not mixed in one finish.",
          "If a non-finishing discard empties the stock, the hand is void and re-dealt.",
        ],
        scoring: [
          "Everyone starts on the starting points (10, 20 or 30). Every player except the finisher loses 2 points.",
          "Discarding the okey to finish doubles it; finishing with 7 pairs doubles it; both together make ×4.",
          "The game ends when someone reaches 0 or below; the highest score wins and ties share the win.",
        ],
        options: ["Starting points: 10, 20 (default) or 30."],
        controls: [
          "Tap a tile to select it; use the arrow buttons to move it; “Sort runs” and “Sort pairs” sort the rack; undo reverts the last arrangement.",
          "Tap the stock to draw, or the previous player’s discard pile to take its top tile.",
          "Your arrangement is kept only on your device; the server checks only the finishing hand.",
        ],
      },
      "okey-101": {
        goal: "Finish the hand, or end it with the lowest tile count; after the agreed number of hands, the lowest total score wins.",
        players:
          "4 players (optionally opposite seats are partners). The tile set and the indicator/okey are the same as in Okey.",
        turn: [
          "The player after the dealer gets 22 tiles and the others 21; the 22-tile player starts without drawing.",
          "On your turn: draw a tile, optionally open or lay melds, then discard a tile. You may take the previous player’s discard only if you use it in the same action (to open or to add to a meld).",
        ],
        rules: [
          "To open, your runs and sets must total at least 101 points, or you need at least 5 pairs; the two cannot be mixed in one opening.",
          "Once open, you can add tiles to melds on the table and lay new melds. Pairs cannot be extended.",
          "Penalties (+101): discarding a tile that could be added to a meld on the table (işlek) and discarding an okey without finishing.",
          "At least one tile must remain after laying; discarding the last tile is the finish.",
        ],
        scoring: [
          "End of hand: finisher −101; players who did not open +202; those who opened score the tiles left in hand (okey 101), doubled if they opened with pairs.",
          "If the final discard is an okey, every result is doubled; opening and finishing in the same turn (elden bitme) doubles again.",
          "If the stock runs out, nobody gets −101 and the other scores are recorded without multipliers.",
          "In partner mode, the team with the lowest total wins.",
        ],
        options: ["Partners mode (opposite seats).", "Number of hands: 1, 3, 5 (default), 7, 9 or 11."],
        controls: [
          "Select tiles and press “Make group” to build a meld or a pair; “Open”, “Lay a new meld”, “Add” and “Finish” become available on your turn.",
          "To take the discard use “Open/lay with the discarded tile” or “Add the discarded tile”.",
        ],
      },
      "ihaleli-batak": {
        goal: "Win the auction and make your bid; the player with the most points wins.",
        players: "4 players, each on their own; a 52-card deck, 13 cards each.",
        turn: [
          "Bidding: starting with the player after the dealer, each bids from 5 to 13 or passes. A pass is final; a bid of 13 ends the auction at once. If three players pass, the last must bid at least 5.",
          "The auction winner names trump and leads the first trick. Then 13 tricks are played.",
        ],
        rules: [
          "You must follow the led suit and, if you can, play higher than the highest card of that suit in the trick.",
          "If you have no card of the led suit you must play a trump, over-trumping if you can. With no trump you may play any card.",
          "Trump cannot be led until a trump has been played (unless your hand is all trumps).",
          "The highest trump, or else the highest card of the led suit, wins the trick; the winner leads the next.",
        ],
        scoring: [
          "The bidder scores their tricks if they reached the bid, otherwise minus the bid. Everyone else scores the tricks they took.",
          "After the last hand the highest total wins; ties share the win.",
        ],
        options: ["Number of hands: 4, 8 (default) or 12."],
        controls: [
          "Choose a bid or Pass, then “Confirm”; nothing is sent until you confirm.",
          "Choosing trump is confirmed the same way. Cards you cannot play are dimmed; select a card (two steps on a phone).",
        ],
      },
      "esli-batak": {
        goal: "Make the bid with your partner; the team with the highest total wins.",
        players: "4 players; opposite seats are partners (seats 0–2 and 1–3); 52 cards, 13 each.",
        turn: [
          "Bidding works as in Auction Batak, but the minimum bid is 7 (up to 13).",
          "The auction winner names trump and leads the first trick.",
        ],
        rules: [
          "Following suit, beating, trumping and leading trump work exactly as in Auction Batak.",
          "A team’s tricks are counted together.",
        ],
        scoring: [
          "If the bidding team’s combined tricks reach the bid, each player scores their own tricks; otherwise the team scores minus the bid.",
          "The defenders score the tricks they took. After the last hand the team with the highest total wins; on a tie both teams win.",
        ],
        options: ["Number of hands: 4, 8 (default) or 12."],
        controls: [
          "As in Auction Batak: make a choice, send it with “Confirm”; cards are played in two steps.",
          "Team scores are shown above the table.",
        ],
      },
    },
  },
});
