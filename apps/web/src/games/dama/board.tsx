import {
  DAMA_SQUARES,
  type DamaColor,
  type DamaLegalMove,
  type DamaPiece,
  type DamaPlayerView,
  type DamaResultReason,
  type DamaSpectatorView,
  damaCapturedSquares,
  damaSquare,
  damaSquareName,
} from "@magdurlar/shared/games/dama";
import { useMemo, useState } from "react";
import { PieceEffects } from "@/components/game/feedback.tsx";
import { ProgressMeter, ScorePanel } from "@/components/game/score-panel.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";
import { PlayerPlate } from "../satranc/player-plate.tsx";

type DamaView = DamaSpectatorView & Partial<Pick<DamaPlayerView, "seat">>;

function isPiece(value: unknown): value is DamaPiece | null {
  if (value === null) return true;
  if (typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return (p.color === "white" || p.color === "black") && typeof p.king === "boolean";
}

/** Narrows an unknown projection to the Dama view contract. */
export function isDamaView(view: unknown): view is DamaView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return (
    typeof v.white === "number" &&
    typeof v.turn === "number" &&
    typeof v.quietPlies === "number" &&
    Array.isArray(v.board) &&
    v.board.length === DAMA_SQUARES &&
    v.board.every(isPiece) &&
    Array.isArray(v.legalMoves)
  );
}

const COLOR_NAME: Record<DamaColor, string> = { white: "Beyaz", black: "Siyah" };

const REASON_TEXT: Record<DamaResultReason, string> = {
  noPieces: "rakibinin taşı kalmadı",
  noMoves: "rakibinin oynayacak hamlesi kalmadı",
  resign: "rakibi teslim oldu",
  agreement: "Anlaşmalı beraberlik",
  kingVsKing: "Birer dama kaldı: beraberlik",
  quietMoves: "50 hamle boyunca taş alınmadı: beraberlik",
};

function pieceLabel(piece: DamaPiece | null | undefined): string {
  if (!piece) return "boş";
  return `${piece.color === "white" ? "beyaz" : "siyah"} ${piece.king ? "dama" : "taş"}`;
}

function pieceCode(piece: DamaPiece | null | undefined): string {
  if (!piece) return "";
  const code = piece.color === "white" ? "w" : "b";
  return piece.king ? code.toUpperCase() : code;
}

function startsWith(path: readonly number[], prefix: readonly number[]): boolean {
  return prefix.every((sq, i) => path[i] === sq);
}

/** Squares in display order: the player's own side at the bottom. */
function displayOrder(flipped: boolean): number[] {
  const order: number[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const rank = flipped ? row : 7 - row;
      const file = flipped ? 7 - col : col;
      order.push(damaSquare(file, rank));
    }
  }
  return order;
}

export default function DamaBoard({ message, nameOf, onAction, pending }: BoardProps) {
  const view = isDamaView(message.view) ? message.view : null;
  const [selection, setSelection] = useState<number[]>([]);
  const [selectionVersion, setSelectionVersion] = useState(message.version);
  const [confirmResign, setConfirmResign] = useState(false);

  // A new projection invalidates any half-entered move.
  if (selectionVersion !== message.version) {
    setSelectionVersion(message.version);
    setSelection([]);
    setConfirmResign(false);
  }

  const mySeat = message.seat;
  const live = message.status === "ACTIVE" && view !== null && view.result === null;
  const myTurn = live && mySeat !== null && view?.turn === mySeat;
  const myColor: DamaColor | null = mySeat === null || !view ? null : mySeat === view.white ? "white" : "black";
  const order = useMemo(() => displayOrder(myColor === "black"), [myColor]);

  if (!view) return <p className="text-secondary">Oyun durumu okunamadı.</p>;

  const moves: DamaLegalMove[] = myTurn ? view.legalMoves : [];
  const candidates = selection.length > 0 ? moves.filter((m) => startsWith(m.path, selection)) : [];
  const starts = new Set(moves.map((m) => m.path[0] as number));
  const targets = new Set(
    candidates.filter((m) => m.path.length > selection.length).map((m) => m.path[selection.length] as number),
  );
  const pendingCaptures = new Set(selection.length > 1 ? damaCapturedSquares(view.board, selection) : []);
  const lastPath = new Set(view.lastMove?.path ?? []);
  const lastCaptured = new Set(view.lastMove?.captured ?? []);
  const mustCapture = (moves[0]?.captures ?? 0) > 0;

  const onSquare = (square: number) => {
    if (!myTurn || pending) return;
    if (targets.has(square)) {
      const next = [...selection, square];
      const complete = moves.find((m) => m.path.length === next.length && startsWith(m.path, next));
      if (complete) {
        setSelection([]);
        onAction({ type: "move", path: complete.path });
      } else {
        setSelection(next);
      }
      return;
    }
    if (selection.length === 1 && selection[0] === square) setSelection([]);
    else if (selection.length <= 1 && starts.has(square)) setSelection([square]);
  };

  const whiteSeat = view.white;
  const blackSeat = 1 - view.white;
  const offerFromMe = view.drawOffer !== null && view.drawOffer === mySeat;
  const offerToMe = view.drawOffer !== null && mySeat !== null && view.drawOffer !== mySeat;
  const topSeat = myColor === "black" ? whiteSeat : blackSeat;
  const bottomSeat = myColor === "black" ? blackSeat : whiteSeat;
  const count = (color: DamaColor) => view.board.filter((p) => p?.color === color).length;
  const kings = (color: DamaColor) => view.board.filter((p) => p?.color === color && p.king).length;

  const plate = (seat: number) => {
    const color: DamaColor = seat === whiteSeat ? "white" : "black";
    return (
      <PlayerPlate
        name={nameOf(seat)}
        seat={seat}
        isSelf={seat === mySeat}
        isTurn={live && view.turn === seat}
        swatch={
          <span className="inline-flex items-center gap-1.5">
            <Disc color={color} className="size-4" />
            {COLOR_NAME[color]}
          </span>
        }
        detail={
          <span className="tabular-nums">
            {count(color)} taş{kings(color) > 0 ? ` · ${kings(color)} dama` : ""}
          </span>
        }
      />
    );
  };

  return (
    <div
      className="grid min-w-0 gap-3 short-land:grid-cols-[minmax(0,1fr)_17rem] short-land:items-start short-land:gap-y-2 xl:grid-cols-[minmax(0,1fr)_15rem] xl:items-start"
      data-testid="dama-board"
    >
      <div className="flex min-w-0 flex-col gap-2 short-land:contents">
        <div className="short-land:col-start-2 short-land:row-start-1">{plate(topSeat)}</div>
        <fieldset
          className="short-land:col-start-1 short-land:row-span-6 short-land:row-start-1 short-land:max-w-[min(100%,calc(100svh-5rem))] mx-auto w-full max-w-[min(100%,calc(100svh-18rem))] min-w-0 max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none rounded-xl bg-(--dama-frame) p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.5)] sm:p-1.5"
          style={DAMA_VARS}
          disabled={pending}
        >
          <legend className="sr-only">Dama tahtası</legend>
          <div
            className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-md bg-(--dama-board)"
            data-testid="dama-grid"
          >
            <PieceEffects square={(s) => damaSquareName(Number(s))} />
            {order.map((square) => {
              const piece = view.board[square] ?? null;
              const name = damaSquareName(square);
              const isSelected = selection.includes(square);
              const isTarget = targets.has(square);
              const isStart = selection.length === 0 && starts.has(square);
              const willCapture = pendingCaptures.has(square);
              const state = [
                isSelected ? "seçili" : "",
                isTarget ? "gidilebilir" : "",
                isStart ? "oynanabilir" : "",
                willCapture ? "alınacak" : "",
                lastCaptured.has(square) ? "son hamlede alındı" : "",
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <button
                  key={square}
                  type="button"
                  data-testid="square"
                  data-square={name}
                  data-piece={pieceCode(piece)}
                  data-target={isTarget ? "true" : undefined}
                  data-legal={isTarget || isStart ? "true" : undefined}
                  data-selected={isSelected ? "true" : undefined}
                  data-captured={lastCaptured.has(square) ? "true" : undefined}
                  aria-label={`${name}, ${pieceLabel(piece)}${state ? `, ${state}` : ""}`}
                  aria-pressed={isSelected}
                  onClick={() => onSquare(square)}
                  className={cn(
                    "relative flex aspect-square items-center justify-center border border-black/25 p-[7%] focus-visible:z-10 focus-visible:outline-offset-[-3px]",
                    (isTarget || isStart || isSelected) && "cursor-pointer",
                    lastCaptured.has(square) && "bg-danger/20",
                  )}
                >
                  {lastPath.has(square) ? <span aria-hidden="true" className="absolute inset-0 bg-accent/35" /> : null}
                  {willCapture ? <span aria-hidden="true" className="absolute inset-0 bg-danger/35" /> : null}
                  {isSelected ? (
                    <span aria-hidden="true" className="absolute inset-0 bg-accent/45 ring-4 ring-inset ring-fg" />
                  ) : null}
                  {isTarget ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-[10%] rounded-full border-[3px] border-dashed border-accent"
                    />
                  ) : null}
                  {piece ? (
                    <Disc
                      color={piece.color}
                      king={piece.king}
                      className={cn(
                        "relative size-full",
                        willCapture && "opacity-50",
                        isStart && "ring-2 ring-accent ring-offset-1 ring-offset-transparent",
                      )}
                    />
                  ) : lastCaptured.has(square) ? (
                    <span aria-hidden="true" className="relative text-xl font-bold text-danger">
                      ×
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="short-land:col-start-2 short-land:row-start-2">{plate(bottomSeat)}</div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary short-land:col-start-2 short-land:row-start-3">
          <span
            className={cn(
              "rounded-full px-3 py-1 font-medium has-[[data-testid=turn-indicator]:empty]:hidden",
              myTurn ? "bg-accent text-canvas" : "bg-surface text-secondary",
            )}
          >
            <TurnIndicator message={message} activeSeat={live ? view.turn : null} nameOf={nameOf} />
          </span>
        </div>
        <div
          className="flex flex-wrap items-center gap-2 text-sm text-secondary short-land:col-start-2 short-land:row-start-4"
          data-testid="dama-status"
          aria-live="polite"
        >
          {view.result ? (
            <span>
              {view.result.winner === null
                ? REASON_TEXT[view.result.reason]
                : `Kazanan: ${nameOf(view.result.winner)} (${REASON_TEXT[view.result.reason]})`}
            </span>
          ) : (
            <>
              {myTurn && mustCapture ? (
                <span className="rounded-md bg-warning/15 px-2 py-1 font-medium text-warning">Taş almak zorunlu.</span>
              ) : null}
              {myTurn && selection.length > 1 ? <span>Almaya devam edin: sonraki kareyi seçin.</span> : null}
            </>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3 short-land:col-start-2 short-land:row-start-5">
        {live && mySeat !== null ? (
          <div className="flex flex-wrap items-center gap-2">
            {offerToMe ? (
              <div className="flex w-full flex-col gap-2 rounded-lg bg-surface p-3 ring-2 ring-accent">
                <span className="text-sm text-fg">{nameOf(view.drawOffer as number)} beraberlik teklif ediyor.</span>
                <div className="flex gap-2">
                  <Button
                    data-testid="dama-accept-draw"
                    aria-label="Beraberlik teklifini kabul et"
                    disabled={pending}
                    onClick={() => onAction({ type: "respondDraw", accept: true })}
                  >
                    Kabul et
                  </Button>
                  <Button
                    variant="secondary"
                    data-testid="dama-decline-draw"
                    aria-label="Beraberlik teklifini reddet"
                    disabled={pending}
                    onClick={() => onAction({ type: "respondDraw", accept: false })}
                  >
                    Reddet
                  </Button>
                </div>
              </div>
            ) : offerFromMe ? (
              <span className="text-sm text-muted">Beraberlik teklifin yanıt bekliyor.</span>
            ) : (
              <Button
                variant="secondary"
                data-testid="dama-offer-draw"
                aria-label="Beraberlik teklif et"
                disabled={pending || view.drawOffer !== null}
                onClick={() => onAction({ type: "offerDraw" })}
              >
                Beraberlik teklif et
              </Button>
            )}
            {confirmResign ? (
              <>
                <Button
                  variant="danger"
                  data-testid="dama-confirm-resign"
                  aria-label="Teslim olmayı onayla"
                  disabled={pending}
                  onClick={() => {
                    setConfirmResign(false);
                    onAction({ type: "resign" });
                  }}
                >
                  Evet, teslim ol
                </Button>
                <Button variant="ghost" aria-label="Teslim olmaktan vazgeç" onClick={() => setConfirmResign(false)}>
                  Vazgeç
                </Button>
              </>
            ) : (
              <Button
                variant="danger"
                data-testid="dama-resign"
                aria-label="Teslim ol"
                disabled={pending}
                onClick={() => setConfirmResign(true)}
              >
                Teslim ol
              </Button>
            )}
          </div>
        ) : null}
        <ScorePanel title="Oyun durumu" summary={`Beyaz ${count("white")} · Siyah ${count("black")}`}>
          <div className="flex flex-col gap-3 text-sm">
            <p className="tabular-nums text-secondary">
              Son hamle: {view.lastMove ? `${view.lastMove.path.map(damaSquareName).join(" → ")}` : "henüz yok"}
              {lastCaptured.size > 0 ? ` (${lastCaptured.size} taş alındı)` : ""}
            </p>
            <ProgressMeter label="Sessiz hamle sayacı" value={view.quietPlies} max={100} />
            <p className="text-xs text-muted">
              Taş alınmadan ve taş ilerlemeden 100 hamle geçerse oyun berabere biter.
            </p>
          </div>
        </ScorePanel>
      </div>
    </div>
  );
}

/** Board artwork colours. Fixed (not theme tokens) so piece contrast never depends on the theme. */
const DAMA_VARS = {
  "--dama-board": "#46627c",
  "--dama-frame": "#2b3d50",
} as React.CSSProperties;

/** A draughts piece: a turned disc with a rim, a recessed inner ring and, for a dama, a crown. */
function Disc({ color, king = false, className }: { color: DamaColor; king?: boolean; className?: string }) {
  const white = color === "white";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center rounded-full",
        white
          ? "border-2 border-paper-edge bg-[radial-gradient(circle_at_35%_30%,#ffffff_0%,#f7f0e1_45%,#cdbf9d_100%)] shadow-[0_2px_3px_rgba(0,0,0,0.55),inset_0_-3px_4px_rgba(120,100,60,0.35)]"
          : "border-2 border-[#c9d3dd] bg-[radial-gradient(circle_at_35%_30%,#5d6a77_0%,#222b34_50%,#0b1015_100%)] shadow-[0_2px_3px_rgba(0,0,0,0.6),inset_0_-3px_4px_rgba(0,0,0,0.5)]",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-[68%] items-center justify-center rounded-full border",
          white ? "border-paper-edge/80" : "border-[#c9d3dd]/70",
        )}
      >
        {king ? (
          <svg viewBox="0 0 24 24" className="size-[78%]" focusable="false" aria-hidden="true">
            <path
              d="M3 18h18l1.5-10-5.2 4.2L12 4.5 6.7 12.2 1.5 8z"
              className={white ? "fill-tile-wild stroke-ink" : "fill-tile-wild stroke-paper"}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
      </span>
    </span>
  );
}
