import {
  DAMA_SQUARES,
  type DamaColor,
  type DamaLegalMove,
  type DamaPiece,
  type DamaPlayerView,
  type DamaSpectatorView,
  damaCapturedSquares,
  damaSquare,
  damaSquareName,
} from "@magdurlar/shared/games/dama";
import { useEffect, useMemo, useRef, useState } from "react";
import { PieceEffects, useConfirmedEvents } from "@/components/game/feedback.tsx";
import { ProgressMeter, ScorePanel } from "@/components/game/score-panel.tsx";
import { Button } from "@/components/ui/button.tsx";
import { msg, useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { usePrefs } from "@/lib/prefs.ts";
import { ConfirmToggle } from "../common/confirm-toggle.tsx";
import { GameStatus, useGameStatus } from "../common/game-status.tsx";
import type { BoardProps } from "../common/types.ts";
import { useResetOn } from "../common/use-reset.ts";
import { PlayerPlate } from "../satranc/player-plate.tsx";
import { damaStatus } from "./status.ts";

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

function pieceLabel(piece: DamaPiece | null | undefined): string {
  const t = msg().dama;
  return piece ? t.piece(piece.color, piece.king) : t.emptySquare;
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

export default function DamaBoard(props: BoardProps) {
  const view = isDamaView(props.message.view) ? props.message.view : null;
  const t = useT().dama;
  if (!view) return <p className="text-secondary">{t.loadFailed}</p>;
  return <DamaTable {...props} view={view} />;
}

function DamaTable(props: BoardProps & { view: DamaView }) {
  const t = useT().dama;
  const { message, nameOf, onAction, pending, view, connected = true } = props;
  const { confirmMoves } = usePrefs();
  const [selection, setSelection] = useState<number[]>([]);
  /** A complete path waiting for "Gönder" (only with the confirm preference). Never sent on its own. */
  const [preview, setPreview] = useState<number[] | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [confirmDraw, setConfirmDraw] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const captured = useConfirmedEvents(message).events.some((e) => e.type === "capture");

  // A new projection, session, connection state or preference invalidates anything unsent.
  useResetOn(`${message.gameSessionId}:${message.version}:${connected}:${confirmMoves}`, () => {
    setSelection([]);
    setPreview(null);
    setConfirmResign(false);
    setConfirmDraw(false);
  });
  useEffect(() => {
    if (preview) statusRef.current?.focus();
  }, [preview]);

  const mySeat = message.seat;
  const live = message.status === "ACTIVE" && view.result === null;
  const myTurn = live && mySeat !== null && view.turn === mySeat;
  const myColor: DamaColor | null = mySeat === null ? null : mySeat === view.white ? "white" : "black";
  const order = useMemo(() => displayOrder(myColor === "black"), [myColor]);

  const moves: DamaLegalMove[] = myTurn ? view.legalMoves : [];
  const candidates = selection.length > 0 ? moves.filter((m) => startsWith(m.path, selection)) : [];
  const starts = new Set(moves.map((m) => m.path[0] as number));
  const targets = new Set(
    candidates.filter((m) => m.path.length > selection.length).map((m) => m.path[selection.length] as number),
  );
  const shownPath = preview ?? selection;
  const pendingCaptures = new Set(shownPath.length > 1 ? damaCapturedSquares(view.board, shownPath) : []);
  const lastPath = new Set(view.lastMove?.path ?? []);
  const lastCaptured = new Set(view.lastMove?.captured ?? []);

  const onSquare = (square: number) => {
    if (!myTurn || pending) return;
    if (preview) {
      // Touching the board again takes the move back and starts over from that square.
      setPreview(null);
      setSelection(starts.has(square) ? [square] : []);
      return;
    }
    if (targets.has(square)) {
      const next = [...selection, square];
      const complete = moves.find((m) => m.path.length === next.length && startsWith(m.path, next));
      if (complete) {
        setSelection([]);
        if (confirmMoves) setPreview([...complete.path]);
        else onAction({ type: "move", path: complete.path });
      } else {
        setSelection(next);
      }
      return;
    }
    if (selection.length === 1 && selection[0] === square) setSelection([]);
    else if (selection.length <= 1 && starts.has(square)) setSelection([square]);
  };

  const submitPreview = () => {
    if (!preview || pending) return;
    statusRef.current?.focus();
    setPreview(null);
    onAction({ type: "move", path: preview });
  };

  const previewText = preview
    ? preview.map(damaSquareName).join(pendingCaptures.size > 0 ? "×" : "–") +
      (pendingCaptures.size > 0 ? t.previewCaptures(pendingCaptures.size) : "")
    : null;
  // An incoming offer supersedes an open draw confirmation.
  const askingDraw = confirmDraw && view.drawOffer === null;
  /** Cancels the unsent move; focus returns to the square it started from. */
  const cancelPreview = () => {
    if (!preview) return;
    tableRef.current?.querySelector<HTMLElement>(`[data-square="${damaSquareName(preview[0] as number)}"]`)?.focus();
    setPreview(null);
  };
  const status = useGameStatus(
    props,
    damaStatus(view, mySeat, nameOf, {
      preview: previewText,
      steps: selection.length,
      confirmDraw: askingDraw,
      captured,
    }),
    live ? view.turn : null,
  );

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
            {t.colors[color]}
          </span>
        }
        detail={
          <span className="tabular-nums">
            {t.pieceCount(count(color))}
            {kings(color) > 0 ? t.kingCount(kings(color)) : ""}
          </span>
        }
      />
    );
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape cancels the unsent move; "Vazgeç" is the control.
    <div
      className="grid min-w-0 gap-3 short-land:grid-cols-[minmax(0,1fr)_17rem] short-land:items-start short-land:gap-y-2 xl:grid-cols-[minmax(0,1fr)_15rem] xl:items-start"
      data-testid="dama-board"
      ref={tableRef}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelPreview();
      }}
    >
      <div className="flex min-w-0 flex-col gap-2 short-land:contents">
        <div className="short-land:col-start-2 short-land:row-start-1">{plate(topSeat)}</div>
        <fieldset
          className="short-land:col-start-1 short-land:row-span-6 short-land:row-start-1 short-land:max-w-[min(100%,calc(100svh-5rem))] mx-auto w-full max-w-[min(100%,calc(100svh-18rem))] min-w-0 max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none rounded-xl bg-(--dama-frame) p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.5)] sm:p-1.5"
          style={DAMA_VARS}
          disabled={pending}
        >
          <legend className="sr-only">{t.board}</legend>
          <div
            className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-md bg-(--dama-board)"
            data-testid="dama-grid"
          >
            <PieceEffects square={(s) => damaSquareName(Number(s))} />
            {order.map((square) => {
              const piece = view.board[square] ?? null;
              const name = damaSquareName(square);
              const isSelected = selection.includes(square);
              const previewRole = preview?.[0] === square ? "from" : preview && preview.at(-1) === square ? "to" : null;
              const shownPiece = previewRole === "to" ? (view.board[preview?.[0] as number] ?? null) : piece;
              const isTarget = targets.has(square);
              const isStart = selection.length === 0 && starts.has(square);
              const willCapture = pendingCaptures.has(square);
              const state = [
                isSelected ? t.square.selected : "",
                isTarget ? t.square.target : "",
                isStart ? t.square.start : "",
                willCapture ? t.square.capture : "",
                previewRole === "from" ? t.square.from : "",
                previewRole === "to" ? t.square.to : "",
                lastCaptured.has(square) ? t.square.lastCaptured : "",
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
                  data-preview={previewRole ?? undefined}
                  aria-label={t.squareLabel(name, pieceLabel(piece), state)}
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
                  {previewRole === "to" ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-[4%] rounded-md border-4 border-dashed border-fg"
                    />
                  ) : null}
                  {shownPiece ? (
                    <Disc
                      color={shownPiece.color}
                      king={shownPiece.king}
                      className={cn(
                        "relative size-full",
                        willCapture && "opacity-50",
                        previewRole === "from" && "opacity-30",
                        previewRole === "to" && "opacity-60",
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
        <div className="short-land:col-start-2 short-land:row-start-3">
          <GameStatus
            line={status}
            headlineRef={statusRef}
            turn={{ message, activeSeat: live ? view.turn : null, nameOf }}
            actions={
              preview ? (
                <>
                  <Button data-testid="move-submit" disabled={pending} onClick={submitPreview}>
                    {t.submit}
                  </Button>
                  <Button variant="secondary" data-testid="move-cancel" onClick={cancelPreview}>
                    {t.cancel}
                  </Button>
                </>
              ) : askingDraw ? (
                <>
                  <Button
                    data-testid="dama-confirm-draw"
                    disabled={pending}
                    onClick={() => {
                      setConfirmDraw(false);
                      onAction({ type: "offerDraw" });
                    }}
                  >
                    {t.offer}
                  </Button>
                  <Button
                    variant="secondary"
                    data-testid="dama-cancel-draw"
                    onClick={() => {
                      statusRef.current?.focus();
                      setConfirmDraw(false);
                    }}
                  >
                    {t.cancel}
                  </Button>
                </>
              ) : null
            }
          />
        </div>
        {view.result ? (
          <p className="text-sm text-secondary short-land:col-start-2 short-land:row-start-4" data-testid="dama-status">
            {view.result.winner === null
              ? t.reasons[view.result.reason]
              : t.winnerLine(nameOf(view.result.winner), t.reasons[view.result.reason])}
          </p>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-3 short-land:col-start-2 short-land:row-start-5">
        {live && mySeat !== null ? (
          <div className="flex flex-wrap items-center gap-2">
            {offerToMe ? (
              <div className="flex w-full flex-col gap-2 rounded-lg bg-surface p-3 ring-2 ring-accent">
                <span className="text-sm text-fg">{t.drawOffered(nameOf(view.drawOffer as number))}</span>
                <div className="flex gap-2">
                  <Button
                    data-testid="dama-accept-draw"
                    aria-label={t.acceptDrawLabel}
                    disabled={pending}
                    onClick={() => onAction({ type: "respondDraw", accept: true })}
                  >
                    {t.accept}
                  </Button>
                  <Button
                    variant="secondary"
                    data-testid="dama-decline-draw"
                    aria-label={t.declineDrawLabel}
                    disabled={pending}
                    onClick={() => onAction({ type: "respondDraw", accept: false })}
                  >
                    {t.decline}
                  </Button>
                </div>
              </div>
            ) : offerFromMe ? (
              <span className="text-sm text-muted">{t.drawPending}</span>
            ) : (
              <Button
                variant="secondary"
                data-testid="dama-offer-draw"
                aria-label={t.offerDraw}
                disabled={pending || view.drawOffer !== null || askingDraw}
                onClick={() => setConfirmDraw(true)}
              >
                {t.offerDraw}
              </Button>
            )}
            {confirmResign ? (
              <>
                <Button
                  variant="danger"
                  data-testid="dama-confirm-resign"
                  aria-label={t.confirmResignLabel}
                  disabled={pending}
                  onClick={() => {
                    setConfirmResign(false);
                    onAction({ type: "resign" });
                  }}
                >
                  {t.yesResign}
                </Button>
                <Button variant="ghost" aria-label={t.cancelResignLabel} onClick={() => setConfirmResign(false)}>
                  {t.cancel}
                </Button>
              </>
            ) : (
              <Button
                variant="danger"
                data-testid="dama-resign"
                aria-label={t.resign}
                disabled={pending}
                onClick={() => setConfirmResign(true)}
              >
                {t.resign}
              </Button>
            )}
          </div>
        ) : null}
        {live && mySeat !== null ? <ConfirmToggle /> : null}
        <ScorePanel title={t.state} summary={t.summary(count("white"), count("black"))}>
          <div className="flex flex-col gap-3 text-sm">
            <p className="tabular-nums text-secondary">
              {t.lastMove} {view.lastMove ? `${view.lastMove.path.map(damaSquareName).join(" → ")}` : t.none}
              {lastCaptured.size > 0 ? t.lastCaptured(lastCaptured.size) : ""}
            </p>
            <ProgressMeter label={t.quietCounter} value={view.quietPlies} max={100} />
            <p className="text-xs text-muted">{t.quietRule}</p>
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
