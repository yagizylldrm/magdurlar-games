import {
  analyzeMeld,
  analyzePair,
  isFalseJoker,
  isWild,
  meldValue,
  OKEY_COLOR_LABELS,
  type Okey101PublicView,
  type Okey101TableMeld,
  type OkeyAnyView,
  type OkeyHandEnd,
  OPEN_MIN_PAIRS,
  OPEN_THRESHOLD,
  openingValue,
  previousSeat,
  type TileFace,
  tileFace,
  tileLabel,
} from "@magdurlar/shared/games/okey";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";

// ---------------------------------------------------------------------------
// View narrowing
// ---------------------------------------------------------------------------

interface PlayerExtras {
  seat: number;
  rack: number[];
  canTakeDiscard: boolean;
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((n) => typeof n === "number");
}

/** Narrows a server projection to an Okey or 101 Okey view (player or spectator). */
export function isOkeyView(view: unknown): view is OkeyAnyView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  if (v.variant !== "okey" && v.variant !== "okey-101") return false;
  if (typeof v.indicator !== "number" || typeof v.stockCount !== "number" || typeof v.handNumber !== "number") {
    return false;
  }
  if (typeof v.okey !== "object" || v.okey === null) return false;
  if (!Array.isArray(v.discards) || !v.discards.every(isNumberArray) || !isNumberArray(v.rackCounts)) return false;
  if (v.rack !== undefined && !isNumberArray(v.rack)) return false;
  if (v.variant === "okey") return isNumberArray(v.points);
  return Array.isArray(v.table) && Array.isArray(v.opened) && isNumberArray(v.scores) && Array.isArray(v.teams);
}

function playerExtras(view: OkeyAnyView): PlayerExtras | null {
  const v = view as Partial<PlayerExtras>;
  if (typeof v.seat !== "number" || !Array.isArray(v.rack)) return null;
  return { seat: v.seat, rack: v.rack, canTakeDiscard: v.canTakeDiscard === true };
}

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

const COLOR_TEXT = ["text-amber-600", "text-sky-700", "text-neutral-900", "text-red-600"] as const;

function tileTextClass(id: number): string {
  const face = tileFace(id);
  return face ? COLOR_TEXT[face.color] : "text-felt-700";
}

/** Face of a tile drawn in CSS: number in its colour, ★ for the okey, a distinct mark for false jokers. */
function TileFaceView({ id, okey, small = false }: { id: number; okey: TileFace; small?: boolean }) {
  const face = tileFace(id);
  const wild = isWild(id, okey);
  const falseJoker = isFalseJoker(id);
  return (
    <span
      className={cn(
        "relative inline-flex flex-col items-center justify-center rounded-md border font-bold leading-none shadow-sm select-none",
        small ? "h-10 w-7 text-sm" : "h-14 w-10 text-lg",
        falseJoker
          ? "border-dashed border-felt-600 bg-cream-300"
          : wild
            ? "border-brass-500 bg-cream-50 ring-2 ring-brass-400"
            : "border-cream-500 bg-cream-50",
      )}
    >
      {falseJoker ? (
        <span aria-hidden="true" className={cn("text-felt-700", small ? "text-[0.6rem]" : "text-xs")}>
          SAHTE
        </span>
      ) : (
        <span aria-hidden="true" className={tileTextClass(id)}>
          {face?.n ?? "?"}
        </span>
      )}
      <span
        aria-hidden="true"
        className={cn(
          small ? "text-[0.6rem]" : "text-xs",
          wild ? "text-brass-500" : falseJoker ? "text-felt-700" : tileTextClass(id),
        )}
      >
        {wild || falseJoker ? "★" : "●"}
      </span>
    </span>
  );
}

function seriesKey(id: number, okey: TileFace): number {
  if (isWild(id, okey)) return 10_000 + id;
  if (isFalseJoker(id)) return 9_000 + id;
  const face = tileFace(id);
  return face ? face.color * 1_000 + face.n * 10 + (id % 26 >= 13 ? 1 : 0) : 8_000 + id;
}

function pairKey(id: number, okey: TileFace): number {
  if (isWild(id, okey)) return 10_000 + id;
  if (isFalseJoker(id)) return 9_000 + id;
  const face = tileFace(id);
  return face ? face.n * 100 + face.color * 10 + (id % 26 >= 13 ? 1 : 0) : 8_000 + id;
}

type GroupKind = "run" | "set" | "pair" | null;

function groupInfo(tiles: readonly number[], okey: TileFace): { kind: GroupKind; value: number } {
  const meld = analyzeMeld(tiles, okey);
  if (meld) return { kind: meld.kind, value: meldValue(meld) };
  if (analyzePair(tiles, okey)) return { kind: "pair", value: 0 };
  return { kind: null, value: 0 };
}

const GROUP_LABEL: Record<Exclude<GroupKind, null>, string> = { run: "Seri", set: "Aynı sayı", pair: "Çift" };
const MELD_LABEL: Record<Okey101TableMeld["kind"], string> = { run: "Seri", set: "Aynı sayı", pairs: "Çift" };
const HOW_LABEL: Record<OkeyHandEnd, string> = { melds: "perlerle", pairs: "çiftlerle", void: "bitirilmeden" };

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

export default function OkeyBoard(props: BoardProps) {
  const view = props.message.view;
  if (!isOkeyView(view)) {
    return <p className="text-cream-300">Okey masası yüklenemedi: beklenmeyen oyun durumu.</p>;
  }
  // Local rack order, selection and groups reset per game session and hand (tile ids are reused).
  return <OkeyTable key={`${props.message.gameSessionId}:${view.handNumber}`} {...props} view={view} />;
}

function OkeyTable({ message, view, nameOf, onAction, pending }: BoardProps & { view: OkeyAnyView }) {
  const extras = message.seat === null ? null : playerExtras(view);
  const okey = view.okey;
  const seatCount = view.rackCounts.length;
  const is101 = view.variant === "okey-101";
  const active = view.phase !== "complete" && message.status === "ACTIVE";
  const activeSeat = view.phase !== "complete" ? view.turn : null;
  const myTurn = extras !== null && active && view.turn === extras.seat;
  const canAct = myTurn && !pending;

  const prevSeat = extras ? previousSeat(extras.seat, seatCount) : null;
  const prevTop = prevSeat !== null ? view.discards[prevSeat]?.at(-1) : undefined;
  const discardTakeable = extras?.canTakeDiscard && view.phase === "draw" && prevTop !== undefined;

  const [order, setOrder] = useState<number[]>([]);
  const [selectedRaw, setSelected] = useState<number[]>([]);
  const [groupsRaw, setGroups] = useState<number[][]>([]);
  // The side discard the player chose to add to the next group; ignored once that tile is no longer takeable.
  const [includedTile, setIncludedTile] = useState<number | null>(null);
  const includeDiscard = discardTakeable === true && prevTop !== undefined && includedTile === prevTop;

  const rack = extras?.rack ?? [];
  const rackSet = new Set(rack);
  // User order for tiles still present, newly received tiles appended.
  const displayOrder = [...order.filter((id) => rackSet.has(id)), ...rack.filter((id) => !order.includes(id))];
  const usable = (id: number) => rackSet.has(id) || (discardTakeable && id === prevTop);
  const groups = groupsRaw.filter((g) => g.length > 0 && g.every(usable));
  const grouped = new Set(groups.flat());
  const selected = selectedRaw.filter((id) => rackSet.has(id) && !grouped.has(id));
  const loose = displayOrder.filter((id) => !grouped.has(id));
  const half = Math.ceil(loose.length / 2);
  const rows = [loose.slice(0, half), loose.slice(half)];
  const singleSelected = selected.length === 1 ? selected[0] : undefined;

  const opened = is101 && extras ? ((view as Okey101PublicView).opened[extras.seat] ?? null) : null;

  function send(action: Record<string, unknown>) {
    onAction(action);
  }

  function toggle(id: number) {
    setSelected(selected.includes(id) ? selected.filter((t) => t !== id) : [...selected, id]);
  }

  function sortBy(key: (id: number, okey: TileFace) => number) {
    setOrder([...displayOrder].sort((a, b) => key(a, okey) - key(b, okey)));
  }

  function move(delta: -1 | 1) {
    if (singleSelected === undefined) return;
    // Swap with the adjacent visible (ungrouped) tile so the visible rack order always changes.
    const at = loose.indexOf(singleSelected);
    const neighbour = loose[at + delta];
    if (at < 0 || neighbour === undefined) return;
    const next = [...displayOrder];
    const from = next.indexOf(singleSelected);
    const to = next.indexOf(neighbour);
    next[from] = neighbour;
    next[to] = singleSelected;
    setOrder(next);
  }

  function makeGroup() {
    const tiles = [...selected];
    if (includeDiscard && discardTakeable && prevTop !== undefined && !grouped.has(prevTop)) tiles.push(prevTop);
    if (tiles.length === 0) return;
    setGroups([...groups, tiles]);
    setSelected([]);
    setIncludedTile(null);
  }

  const groupsWithDiscard = prevTop !== undefined && groups.some((g) => g.includes(prevTop));
  const allMelds = groups.length > 0 && openingValue(groups, okey) !== null;
  const allPairs = groups.length > 0 && groups.every((g) => analyzePair(g, okey) !== null);
  const openTotal = allMelds ? (openingValue(groups, okey) ?? 0) : null;

  return (
    <div className="flex flex-col gap-4" data-testid="okey-board" data-variant={view.variant}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-cream-300">
        <span>
          {is101 ? "101 Okey" : "Okey"} · El {view.handNumber}
          {is101 ? `/${(view as Okey101PublicView).hands}` : ""} · Dağıtan: {nameOf(view.dealer)} · Deste:{" "}
          <span data-testid="stock-count">{view.stockCount}</span> taş
        </span>
        <TurnIndicator message={message} activeSeat={activeSeat} nameOf={nameOf} />
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
        <ul className="grid gap-2 sm:grid-cols-2">
          {view.rackCounts.map((count, seat) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional and stable
              key={seat}
              data-testid="seat-info"
              data-seat={seat}
              aria-current={activeSeat === seat ? "true" : undefined}
              className={cn(
                "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border bg-felt-900 px-3 py-2 text-sm",
                activeSeat === seat ? "border-brass-400" : "border-line",
              )}
            >
              <span className={activeSeat === seat ? "font-medium text-brass-300" : "text-cream-100"}>
                {nameOf(seat)}
                {seat === extras?.seat ? " (sen)" : ""}
                {seat === view.dealer ? " · dağıtan" : ""}
              </span>
              <span className="text-cream-500">
                {count} taş ·{" "}
                {view.variant === "okey" ? (
                  <>{view.points[seat] ?? 0} puan</>
                ) : (
                  <>
                    {view.scores[seat] ?? 0} skor ·{" "}
                    {view.opened[seat] === "melds" ? "açtı" : view.opened[seat] === "pairs" ? "çiftten açtı" : "açmadı"}
                    {view.teams[seat] !== null && view.teams[seat] !== undefined
                      ? ` · Takım ${(view.teams[seat] ?? 0) + 1}`
                      : ""}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-3 rounded-md border border-line bg-felt-950 px-3 py-2">
          <div className="flex flex-col items-center gap-1" data-testid="indicator" data-tile={view.indicator}>
            <span className="text-xs text-cream-500">Gösterge</span>
            <span role="img" aria-label={`Gösterge: ${tileLabel(view.indicator)}`}>
              <TileFaceView id={view.indicator} okey={okey} small />
            </span>
          </div>
          <p className="text-sm text-cream-100" data-testid="okey-label">
            Okey:{" "}
            <span className="font-medium text-brass-300">
              {OKEY_COLOR_LABELS[okey.color]} {okey.n}
            </span>
          </p>
        </div>
      </div>

      {view.variant === "okey-101" && view.teamScores ? (
        <p className="text-sm text-cream-300" data-testid="team-scores">
          {Object.entries(view.teamScores)
            .map(([team, score]) => {
              const members = view.teams.flatMap((t, s) => (t === Number(team) ? [nameOf(s)] : []));
              return `Takım ${Number(team) + 1} (${members.join(", ")}): ${score}`;
            })
            .join(" · ")}
        </p>
      ) : null}

      {view.lastHand ? (
        <div
          className="rounded-md border border-line bg-felt-900 px-3 py-2 text-sm text-cream-300"
          data-testid="last-hand"
        >
          <p>
            Son el:{" "}
            {view.lastHand.winner !== null
              ? `${nameOf(view.lastHand.winner)} ${HOW_LABEL[view.lastHand.how]} bitirdi`
              : "bitirilmeden kapandı"}
            {view.lastHand.okeyDiscard ? " (okey atarak)" : ""}
          </p>
          <p className="text-cream-500">
            {view.lastHand.deltas.map((d, seat) => `${nameOf(seat)}: ${signed(d)}`).join(" · ")}
          </p>
        </div>
      ) : null}
      {view.variant === "okey-101" && view.lastPenalty ? (
        <p className="text-sm text-danger-300" data-testid="last-penalty">
          Ceza: {nameOf(view.lastPenalty.seat)} +101 (
          {view.lastPenalty.reason === "islek" ? "işlek taş attı" : "okey attı"}, {view.lastPenalty.hand}. el)
        </p>
      ) : null}

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Atılan taşlar">
        {view.discards.map((pile, seat) => {
          const top = pile.at(-1);
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional and stable
              key={seat}
              data-testid="discard-pile"
              data-seat={seat}
              className={cn(
                "flex items-center gap-2 rounded-md border bg-felt-950 px-2 py-2",
                seat === prevSeat ? "border-brass-400" : "border-line",
              )}
            >
              {top !== undefined ? (
                <span data-tile={top} role="img" aria-label={`${nameOf(seat)} son attığı: ${tileLabel(top, okey)}`}>
                  <TileFaceView id={top} okey={okey} small />
                </span>
              ) : (
                <span className="flex h-10 w-7 items-center justify-center rounded-md border border-dashed border-line text-xs text-cream-500">
                  –
                </span>
              )}
              <span className="min-w-0 text-xs text-cream-500">
                <span className="block truncate text-cream-300">{nameOf(seat)}</span>
                {pile.length} taş
              </span>
            </div>
          );
        })}
      </section>

      {view.variant === "okey-101" ? (
        <section className="rounded-lg border border-line bg-felt-950 p-3" aria-label="Masadaki perler">
          <h3 className="text-sm text-cream-500">Masadaki perler</h3>
          {view.table.length === 0 ? <p className="mt-1 text-xs text-cream-500">Henüz per yok.</p> : null}
          <ul className="mt-2 flex flex-col gap-2">
            {view.table.map((meld, index) => (
              <li
                key={meld.id}
                data-testid="table-meld"
                data-meld-id={meld.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-felt-900 px-2 py-1.5"
              >
                <span className="text-xs text-cream-300">
                  {index + 1}. {nameOf(meld.owner)} · {MELD_LABEL[meld.kind]}
                </span>
                <span className="flex flex-wrap gap-1">
                  {meld.tiles.map((id) => (
                    <span key={id} data-tile={id} role="img" aria-label={tileLabel(id, okey)}>
                      <TileFaceView id={id} okey={okey} small />
                    </span>
                  ))}
                </span>
                {extras ? (
                  <span className="ml-auto flex gap-1">
                    {view.phase === "discard" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        data-testid="layoff"
                        aria-label={`Seçili taşı ${index + 1}. pere işle`}
                        disabled={!canAct || singleSelected === undefined || meld.kind === "pairs"}
                        onClick={() =>
                          singleSelected !== undefined &&
                          send({ type: "layoff", tile: singleSelected, meldId: meld.id })
                        }
                      >
                        İşle
                      </Button>
                    ) : null}
                    {view.phase === "draw" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        data-testid="take-layoff"
                        aria-label={`Yandaki taşı ${index + 1}. pere işle`}
                        disabled={!canAct || !discardTakeable || meld.kind === "pairs"}
                        onClick={() => send({ type: "takeAndLayoff", meldId: meld.id })}
                      >
                        Yandaki taşı işle
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {extras ? (
        <section className="flex flex-col gap-3" aria-label="Istakan">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm text-cream-500">Istakan ({rack.length} taş)</h3>
            <Button size="sm" variant="ghost" data-testid="sort-series" onClick={() => sortBy(seriesKey)}>
              Seri diz
            </Button>
            <Button size="sm" variant="ghost" data-testid="sort-pairs" onClick={() => sortBy(pairKey)}>
              Çift diz
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Seçili taşı sola taşı"
              disabled={singleSelected === undefined}
              onClick={() => move(-1)}
            >
              ◀
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Seçili taşı sağa taşı"
              disabled={singleSelected === undefined}
              onClick={() => move(1)}
            >
              ▶
            </Button>
          </div>

          <div
            data-testid="rack"
            className="flex flex-col gap-2 rounded-lg border-b-4 border-brass-500 bg-felt-700 p-2 shadow-inner"
          >
            {rows.map((row, r) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: the two rack rows are positional
                key={r}
                className="flex min-h-14 flex-wrap gap-1"
              >
                {row.map((id) => {
                  const isSelected = selected.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid="rack-tile"
                      data-tile={id}
                      aria-pressed={isSelected}
                      aria-label={`${tileLabel(id, okey)} taşı`}
                      onClick={() => toggle(id)}
                      className={cn(
                        "rounded-md motion-safe:transition-transform",
                        isSelected ? "-translate-y-1.5 ring-2 ring-brass-300" : "hover:-translate-y-0.5",
                      )}
                    >
                      <TileFaceView id={id} okey={okey} />
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view.phase === "draw" ? (
              <>
                <Button
                  size="sm"
                  data-testid="draw-stock"
                  aria-label="Desteden taş çek"
                  disabled={!canAct}
                  onClick={() => send(is101 ? { type: "draw" } : { type: "draw", from: "stock" })}
                >
                  Desteden çek
                </Button>
                {!is101 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    data-testid="draw-discard"
                    aria-label="Yandaki taşı al"
                    disabled={!canAct || !discardTakeable}
                    onClick={() => send({ type: "draw", from: "discard" })}
                  >
                    Yandakini al
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    data-testid="take-and-open"
                    aria-label="Yandaki taşla aç/indir"
                    disabled={!canAct || !discardTakeable || !groupsWithDiscard}
                    onClick={() => send({ type: "takeAndOpen", melds: groups })}
                  >
                    Yandaki taşla aç/indir
                  </Button>
                )}
              </>
            ) : null}
            {view.phase === "discard" ? (
              <>
                <Button
                  size="sm"
                  data-testid="discard-selected"
                  aria-label="Seçili taşı at"
                  disabled={!canAct || singleSelected === undefined}
                  onClick={() => singleSelected !== undefined && send({ type: "discard", tile: singleSelected })}
                >
                  Taşı at
                </Button>
                {is101 ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid="open"
                      aria-label="Aç"
                      disabled={!canAct || opened !== null || groups.length === 0}
                      onClick={() => send({ type: "open", melds: groups })}
                    >
                      Aç
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid="lay-new"
                      aria-label="Yeni per indir"
                      disabled={!canAct || opened === null || groups.length === 0}
                      onClick={() => send({ type: "layNew", melds: groups })}
                    >
                      Yeni per indir
                    </Button>
                  </>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="finish"
                  aria-label="Bitir"
                  disabled={!canAct || singleSelected === undefined}
                  onClick={() => {
                    if (singleSelected === undefined) return;
                    if (is101) {
                      send(
                        groups.length > 0
                          ? { type: "finish", melds: groups, discard: singleSelected }
                          : { type: "finish", discard: singleSelected },
                      );
                    } else {
                      send({ type: "finish", discard: singleSelected, groups });
                    }
                  }}
                >
                  Bitir
                </Button>
              </>
            ) : null}
            {!myTurn && active ? <span className="text-xs text-cream-500">Sıranı bekle.</span> : null}
          </div>

          <section className="flex flex-col gap-2 rounded-lg border border-line bg-felt-900 p-3" aria-label="Gruplar">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-sm text-cream-500">Gruplar</h3>
              {is101 && discardTakeable ? (
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="include-discard"
                  aria-pressed={includeDiscard}
                  aria-label="Yandaki taşı gruba ekle"
                  disabled={groupsWithDiscard}
                  className={includeDiscard ? "bg-felt-700 text-brass-300" : undefined}
                  onClick={() => setIncludedTile(includeDiscard ? null : (prevTop ?? null))}
                >
                  Yandaki taşı gruba ekle
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                data-testid="make-group"
                aria-label="Grup yap"
                disabled={selected.length === 0 && !(includeDiscard && discardTakeable)}
                onClick={makeGroup}
              >
                Grup yap
              </Button>
              <Button
                size="sm"
                variant="ghost"
                data-testid="clear-groups"
                aria-label="Grupları temizle"
                disabled={groups.length === 0}
                onClick={() => setGroups([])}
              >
                Grupları temizle
              </Button>
            </div>
            {groups.length === 0 ? (
              <p className="text-xs text-cream-500">Taşları seçip “Grup yap” ile per veya çift oluştur.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {groups.map((group, index) => {
                  const info = groupInfo(group, okey);
                  return (
                    <li
                      key={group.join("-")}
                      data-testid="pending-group"
                      className={cn(
                        "flex items-center gap-2 rounded-md border bg-felt-950 px-2 py-1.5",
                        info.kind ? "border-line" : "border-danger-500",
                      )}
                    >
                      <span className="flex gap-1">
                        {group.map((id) => (
                          <span key={id} data-tile={id} role="img" aria-label={tileLabel(id, okey)}>
                            <TileFaceView id={id} okey={okey} small />
                          </span>
                        ))}
                      </span>
                      <span className="text-xs text-cream-300">
                        {info.kind ? GROUP_LABEL[info.kind] : "Geçersiz"}
                        {info.kind === "run" || info.kind === "set" ? ` · ${info.value}` : ""}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${index + 1}. grubu kaldır`}
                        onClick={() => setGroups(groups.filter((_, i) => i !== index))}
                      >
                        ✕
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {is101 ? (
              <p className="text-sm text-cream-300" data-testid="open-total">
                {opened !== null
                  ? "Açtın: yeni per indirebilir veya taş işleyebilirsin."
                  : openTotal !== null
                    ? `Açılış toplamı: ${openTotal} / ${OPEN_THRESHOLD}`
                    : allPairs
                      ? `Çift sayısı: ${groups.length} / ${OPEN_MIN_PAIRS}`
                      : groups.length === 0
                        ? `Açılış toplamı: 0 / ${OPEN_THRESHOLD}`
                        : "Açarken seri/per ile çift karıştırılamaz ya da bir grup geçersiz"}
              </p>
            ) : null}
          </section>
        </section>
      ) : null}
    </div>
  );
}
