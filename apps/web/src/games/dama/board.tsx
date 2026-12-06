import {
  DAMA_SQUARES,
  type DamaColor,
  type DamaLegalMove,
  type DamaPiece,
  type DamaPlayerView,
  type DamaResultReason,
  type DamaSpectatorView,
  damaCapturedSquares,
  damaFile,
  damaRank,
  damaSquare,
  damaSquareName,
} from "@magdurlar/shared/games/dama";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";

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
  resign: "rakibi pes etti",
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

  if (!view) return <p className="text-cream-300">Oyun durumu okunamadı.</p>;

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

  return (
    <div className="flex flex-col gap-4" data-testid="dama-board">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-cream-300">
        <span>
          {COLOR_NAME.white}: {nameOf(whiteSeat)}
          {whiteSeat === mySeat ? " (sen)" : ""} · {COLOR_NAME.black}: {nameOf(blackSeat)}
          {blackSeat === mySeat ? " (sen)" : ""}
        </span>
        <TurnIndicator message={message} activeSeat={live ? view.turn : null} nameOf={nameOf} />
      </div>

      <fieldset className="mx-auto w-full max-w-[32rem]" disabled={pending}>
        <legend className="sr-only">Dama tahtası</legend>
        <div className="grid grid-cols-8 overflow-hidden rounded-lg border border-line" data-testid="dama-grid">
          {order.map((square) => {
            const piece = view.board[square] ?? null;
            const name = damaSquareName(square);
            const dark = (damaFile(square) + damaRank(square)) % 2 === 0;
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
                data-selected={isSelected ? "true" : undefined}
                data-captured={lastCaptured.has(square) ? "true" : undefined}
                aria-label={`${name}, ${pieceLabel(piece)}${state ? `, ${state}` : ""}`}
                aria-pressed={isSelected}
                onClick={() => onSquare(square)}
                className={cn(
                  "relative flex aspect-square items-center justify-center motion-safe:transition-colors",
                  dark ? "bg-felt-700" : "bg-felt-600",
                  lastPath.has(square) && "bg-brass-500/25",
                  isSelected && "bg-brass-400/40",
                  isTarget && "ring-2 ring-inset ring-brass-300",
                  lastCaptured.has(square) && "bg-danger-500/20",
                  willCapture && "bg-danger-500/30",
                  (isTarget || isStart || isSelected) && "cursor-pointer",
                )}
              >
                {piece ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-4/5 items-center justify-center rounded-full border-2 text-sm font-bold shadow-md motion-safe:transition-transform",
                      piece.color === "white"
                        ? "border-cream-300 bg-cream-50 text-felt-950"
                        : "border-felt-950 bg-felt-950 text-cream-100",
                      piece.king && "ring-2 ring-brass-400",
                      willCapture && "opacity-50",
                      isStart && "motion-safe:hover:scale-105",
                    )}
                  >
                    {piece.king ? "D" : ""}
                  </span>
                ) : lastCaptured.has(square) ? (
                  <span aria-hidden="true" className="text-lg font-bold text-danger-300">
                    ×
                  </span>
                ) : isTarget ? (
                  <span aria-hidden="true" className="size-3 rounded-full bg-brass-300/80" />
                ) : null}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2 text-sm text-cream-300" data-testid="dama-status">
        {view.result ? (
          <span>
            {view.result.winner === null
              ? REASON_TEXT[view.result.reason]
              : `Kazanan: ${nameOf(view.result.winner)} (${REASON_TEXT[view.result.reason]})`}
          </span>
        ) : (
          <>
            {myTurn && mustCapture ? <span className="text-brass-300">Taş almak zorunlu.</span> : null}
            {myTurn && selection.length > 1 ? <span>Almaya devam edin: sonraki kareyi seçin.</span> : null}
            <span className="text-cream-500">Sessiz hamle sayacı: {view.quietPlies}/100</span>
          </>
        )}
      </div>

      {live && mySeat !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          {offerToMe ? (
            <>
              <span className="text-sm text-cream-100">
                {nameOf(view.drawOffer as number)} beraberlik teklif ediyor.
              </span>
              <Button
                size="sm"
                data-testid="dama-accept-draw"
                aria-label="Beraberlik teklifini kabul et"
                disabled={pending}
                onClick={() => onAction({ type: "respondDraw", accept: true })}
              >
                Kabul et
              </Button>
              <Button
                size="sm"
                variant="secondary"
                data-testid="dama-decline-draw"
                aria-label="Beraberlik teklifini reddet"
                disabled={pending}
                onClick={() => onAction({ type: "respondDraw", accept: false })}
              >
                Reddet
              </Button>
            </>
          ) : offerFromMe ? (
            <span className="text-sm text-cream-500">Beraberlik teklifin yanıt bekliyor.</span>
          ) : (
            <Button
              size="sm"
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
                size="sm"
                variant="danger"
                data-testid="dama-confirm-resign"
                aria-label="Pes etmeyi onayla"
                disabled={pending}
                onClick={() => {
                  setConfirmResign(false);
                  onAction({ type: "resign" });
                }}
              >
                Evet, pes et
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Pes etmekten vazgeç"
                onClick={() => setConfirmResign(false)}
              >
                Vazgeç
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="danger"
              data-testid="dama-resign"
              aria-label="Pes et"
              disabled={pending}
              onClick={() => setConfirmResign(true)}
            >
              Pes et
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
