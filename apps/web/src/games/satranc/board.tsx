import type { GameStateMessage } from "@magdurlar/shared";
import {
  isSatrancView,
  pieceColor,
  SATRANC_PROMOTIONS,
  type SatrancPiece,
  type SatrancPromotion,
  type SatrancPublicView,
  seatOfColor,
  squareIndex,
  squareName,
} from "@magdurlar/shared/games/satranc";
import { type JSX, useEffect, useRef, useState } from "react";
import { PieceEffects, useConfirmedEvents } from "@/components/game/feedback.tsx";
import { ScorePanel } from "@/components/game/score-panel.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { useT } from "@/i18n/index.ts";
import { chessPieceLabel, chessPromotionLabel, chessResultLabel } from "@/lib/chess-label.ts";
import { cn } from "@/lib/cn.ts";
import { usePrefs } from "@/lib/prefs.ts";
import { ConfirmToggle } from "../common/confirm-toggle.tsx";
import { GameStatus, useGameStatus } from "../common/game-status.tsx";
import type { BoardProps } from "../common/types.ts";
import { useResetOn } from "../common/use-reset.ts";
import { PieceDefs, PieceIcon } from "./pieces.tsx";
import { PlayerPlate } from "./player-plate.tsx";
import { satrancStatus } from "./status.ts";

export default function SatrancBoard(props: BoardProps): JSX.Element {
  const view = props.message.view;
  const t = useT().chess;
  if (!isSatrancView(view)) return <p className="text-secondary">{t.loadFailed}</p>;
  return <ChessTable {...props} view={view} />;
}

type Confirm = "resign" | "draw" | null;
type Move = { from: string; to: string; promotion?: SatrancPromotion };

/** Board artwork colours. Fixed (not theme tokens) so piece contrast never depends on the theme. */
const BOARD_VARS = {
  "--sq-light": "#e6d8bb",
  "--sq-dark": "#5e7f9d",
  "--sq-frame": "#2b3d50",
} as React.CSSProperties;

const START_COUNT: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const CAPTURE_ORDER = ["q", "r", "b", "n", "p"] as const;

/** Pieces of `color` that are off the board, derived from the position and the promotions in the history. */
function capturedOf(view: SatrancPublicView, color: "w" | "b"): string[] {
  const onBoard: Record<string, number> = {};
  for (const piece of view.board) {
    if (piece && pieceColor(piece) === color) {
      const t = piece.toLowerCase();
      onBoard[t] = (onBoard[t] ?? 0) + 1;
    }
  }
  const promoted: Record<string, number> = {};
  view.history.forEach((entry, i) => {
    const mover = i % 2 === 0 ? "w" : "b";
    const m = entry.san.match(/=([QRBN])/);
    if (m && mover === color) {
      const t = (m[1] ?? "").toLowerCase();
      promoted[t] = (promoted[t] ?? 0) + 1;
      // The pawn that promoted left the board without being captured.
      promoted.p = (promoted.p ?? 0) - 1;
    }
  });
  const out: string[] = [];
  for (const t of CAPTURE_ORDER) {
    const missing = (START_COUNT[t] ?? 0) + (promoted[t] ?? 0) - (onBoard[t] ?? 0);
    for (let i = 0; i < missing; i++) out.push(t);
  }
  return out;
}

function Captured({ pieces, color, advantage }: { pieces: string[]; color: "w" | "b"; advantage: number }) {
  const c = useT().chess;
  if (pieces.length === 0) return null;
  const groups = CAPTURE_ORDER.map((t) => [t, pieces.filter((p) => p === t).length] as const).filter(([, n]) => n > 0);
  return (
    <span className="flex shrink-0 items-center gap-1.5" data-testid="captured">
      <span className="sr-only">
        {c.captured}{" "}
        {groups
          .map(([t, n]) => c.capturedItem(n, chessPieceLabel((color === "w" ? t.toUpperCase() : t) as SatrancPiece)))
          .join(", ")}
      </span>
      <span aria-hidden="true" className="flex items-center gap-1">
        {groups.map(([t, n]) => (
          <span key={t} className="flex items-center rounded-md bg-(--sq-dark) px-0.5" style={BOARD_VARS}>
            <span className="inline-block size-5">
              <PieceIcon piece={(color === "w" ? t.toUpperCase() : t) as SatrancPiece} />
            </span>
            {n > 1 ? <span className="pr-0.5 text-[0.65rem] font-bold tabular-nums text-paper">{n}</span> : null}
          </span>
        ))}
      </span>
      {advantage > 0 ? <span className="text-xs font-medium tabular-nums text-secondary">+{advantage}</span> : null}
    </span>
  );
}

function ChessTable(props: BoardProps & { view: SatrancPublicView }) {
  const t = useT().chess;
  const { message, nameOf, onAction, pending, view, connected = true } = props;
  const { confirmMoves } = usePrefs();
  const mySeat = message.seat;
  const live = message.status === "ACTIVE" && view.result === null;
  const activeSeat = live ? seatOfColor(view.white, view.turn) : null;
  const myTurn = live && mySeat !== null && activeSeat === mySeat;
  const flipped = mySeat !== null && mySeat !== view.white;
  const [selected, setSelected] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  /** A complete move waiting for "Gönder" (only with the confirm preference). Never sent on its own. */
  const [preview, setPreview] = useState<Move | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const captured = useConfirmedEvents(message).events.some((e) => e.type === "capture");

  // A new projection, session, connection state or preference invalidates any unsent move.
  useResetOn(`${message.gameSessionId}:${message.version}:${connected}:${confirmMoves}`, () => {
    setSelected(null);
    setPromotion(null);
    setPreview(null);
  });
  // Focus would drop to the page when the destination square becomes disabled; park it on the instruction.
  useEffect(() => {
    if (preview) statusRef.current?.focus();
  }, [preview]);

  // An incoming offer supersedes a draw confirmation this player had open.
  useEffect(() => {
    if (view.drawOffer !== null) setConfirm((c) => (c === "draw" ? null : c));
  }, [view.drawOffer]);

  const targets = new Set(
    selected === null
      ? []
      : view.legalMoves.filter((m) => m.from === squareName(selected)).map((m) => squareIndex(m.to)),
  );
  const movable = new Set(view.legalMoves.map((m) => squareIndex(m.from)));
  const last = view.lastMove ? [squareIndex(view.lastMove.from), squareIndex(view.lastMove.to)] : [];
  const checkedKing = view.check ? view.board.indexOf(view.turn === "w" ? "K" : "k") : -1;

  function clickSquare(index: number) {
    if (!myTurn || pending) return;
    if (selected !== null && targets.has(index)) {
      const from = squareName(selected);
      const to = squareName(index);
      if (view.legalMoves.some((m) => m.from === from && m.to === to && m.promotion)) {
        setPromotion({ from, to });
        return;
      }
      setSelected(null);
      propose({ from, to });
      return;
    }
    setPreview(null);
    setSelected(movable.has(index) && index !== selected ? index : null);
  }

  function propose(move: Move) {
    if (confirmMoves) setPreview(move);
    else onAction({ type: "move", ...move });
  }

  function submitPreview() {
    if (!preview || pending) return;
    statusRef.current?.focus();
    setPreview(null);
    onAction({ type: "move", ...preview });
  }

  function promote(piece: SatrancPromotion) {
    if (!promotion) return;
    propose({ from: promotion.from, to: promotion.to, promotion: piece });
    setPromotion(null);
    setSelected(null);
  }

  const previewText = preview
    ? t.previewMove(preview.from, preview.to, preview.promotion ? chessPromotionLabel(preview.promotion) : null)
    : null;
  /** Cancels the unsent move; focus returns to the square it started from. */
  const cancelPreview = () => {
    if (!preview) return;
    tableRef.current?.querySelector<HTMLElement>(`[data-square="${preview.from}"]`)?.focus();
    setPreview(null);
  };
  const status = useGameStatus(
    props,
    satrancStatus(view, mySeat, nameOf, {
      preview: previewText,
      selected: selected === null ? null : squareName(selected),
      captured,
    }),
    activeSeat,
  );
  const previewFrom = preview ? squareIndex(preview.from) : -1;
  const previewTo = preview ? squareIndex(preview.to) : -1;
  const previewPiece = preview ? (view.board[previewFrom] ?? null) : null;
  const ghost =
    previewPiece && preview?.promotion
      ? ((view.turn === "w" ? preview.promotion.toUpperCase() : preview.promotion) as SatrancPiece)
      : previewPiece;

  const order = Array.from({ length: 64 }, (_, i) => {
    const row = Math.floor(i / 8);
    const col = i % 8;
    return flipped ? row * 8 + (7 - col) : (7 - row) * 8 + col;
  });
  const top = flipped ? view.white : 1 - view.white;
  const bottom = 1 - top;

  const material = (color: "w" | "b") =>
    view.board.reduce(
      (n, piece) => (piece && pieceColor(piece) === color ? n + (VALUE[piece.toLowerCase()] ?? 0) : n),
      0,
    );
  const capturedBy = (seat: number) => {
    // Pieces of the opponent's colour that this seat took; the badge compares material on the board, so promotions count.
    const color = seat === view.white ? "b" : "w";
    const own = color === "w" ? "b" : "w";
    return { pieces: capturedOf(view, color), color, advantage: Math.max(0, material(own) - material(color)) } as const;
  };

  const plate = (seat: number, testId: string) => {
    const taken = capturedBy(seat);
    return (
      <PlayerPlate
        testId={testId}
        name={nameOf(seat)}
        seat={seat}
        isSelf={seat === mySeat}
        isTurn={activeSeat === seat}
        swatch={
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cn(
                "inline-block size-3 rounded-full border border-paper-edge",
                seat === view.white ? "bg-paper" : "bg-ink",
              )}
            />
            {seat === view.white ? t.side.w : t.side.b}
          </span>
        }
        trailing={<Captured pieces={taken.pieces} color={taken.color} advantage={taken.advantage} />}
      />
    );
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape cancels the unsent move; "Vazgeç" is the control.
    <div
      className="grid min-w-0 gap-3 short-land:grid-cols-[minmax(0,1fr)_17rem] short-land:items-start short-land:gap-y-2 xl:grid-cols-[minmax(0,1fr)_15rem] xl:items-start"
      data-testid="satranc-table"
      ref={tableRef}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelPreview();
      }}
    >
      <PieceDefs />
      <div className="flex min-w-0 flex-col gap-2 short-land:contents">
        <div className="short-land:col-start-2 short-land:row-start-1">{plate(top, "chess-player")}</div>
        <div
          className="short-land:col-start-1 short-land:row-span-6 short-land:row-start-1 short-land:max-w-[min(100%,calc(100svh-5rem))] mx-auto w-full max-w-[min(100%,calc(100svh-18rem))] max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none rounded-xl bg-(--sq-frame) p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.5)] sm:p-1.5"
          style={BOARD_VARS}
        >
          <section
            className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-md"
            data-testid="chess-board"
            data-orientation={flipped ? "black" : "white"}
            aria-label={t.board}
          >
            <PieceEffects />
            {order.map((index) => {
              const piece = view.board[index] ?? null;
              const name = squareName(index);
              const dark = ((index & 7) + (index >> 3)) % 2 === 0;
              const isTarget = targets.has(index);
              const isLast = last.includes(index);
              const label = [
                name,
                piece ? chessPieceLabel(piece) : t.square.empty,
                selected === index ? t.square.selected : "",
                isTarget ? t.square.legal : "",
                index === previewFrom ? t.square.from : "",
                index === previewTo ? t.square.to : "",
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <button
                  key={name}
                  type="button"
                  data-testid="square"
                  data-square={name}
                  data-piece={piece ?? ""}
                  data-legal={isTarget ? "true" : undefined}
                  data-selected={selected === index ? "true" : undefined}
                  data-last={isLast ? "true" : undefined}
                  data-check={index === checkedKing ? "true" : undefined}
                  data-preview={index === previewFrom ? "from" : index === previewTo ? "to" : undefined}
                  aria-label={label}
                  aria-pressed={selected === index}
                  disabled={!myTurn || pending || (!movable.has(index) && !isTarget)}
                  onClick={() => clickSquare(index)}
                  className={cn(
                    "relative flex aspect-square items-center justify-center p-[5%] disabled:cursor-default enabled:cursor-pointer focus-visible:z-10 focus-visible:outline-offset-[-3px]",
                    dark ? "bg-(--sq-dark)" : "bg-(--sq-light)",
                  )}
                >
                  {isLast ? <span aria-hidden="true" className="absolute inset-0 bg-accent/45" /> : null}
                  {index === checkedKing ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 bg-[radial-gradient(circle,var(--color-check)_0%,var(--color-check)_35%,transparent_75%)]"
                    />
                  ) : null}
                  {selected === index ? (
                    <span aria-hidden="true" className="absolute inset-0 bg-accent/60 ring-4 ring-inset ring-fg" />
                  ) : null}
                  {index === previewTo && ghost ? (
                    <>
                      <PieceIcon piece={ghost} className="relative opacity-60" />
                      <span
                        aria-hidden="true"
                        className="absolute inset-[4%] rounded-md border-4 border-dashed border-ink"
                      />
                    </>
                  ) : piece ? (
                    <PieceIcon piece={piece} className={cn("relative", index === previewFrom && "opacity-30")} />
                  ) : null}
                  {isTarget ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute rounded-full",
                        piece ? "inset-[3%] ring-[5px] ring-ink/55" : "size-[28%] bg-ink/50 ring-2 ring-paper/70",
                      )}
                    />
                  ) : null}
                  <Coordinates index={index} flipped={flipped} dark={dark} />
                </button>
              );
            })}
          </section>
        </div>
        <div className="short-land:col-start-2 short-land:row-start-2">{plate(bottom, "chess-player")}</div>
        <div className="short-land:col-start-2 short-land:row-start-3">
          <GameStatus
            line={status}
            headlineRef={statusRef}
            turn={{ message, activeSeat, nameOf }}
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
              ) : view.check && live ? (
                <span className="rounded-md bg-check px-2 py-0.5 text-sm font-semibold text-paper">{t.check}</span>
              ) : null
            }
          />
        </div>
        <div className="short-land:col-start-2 short-land:row-start-4 short-land:empty:hidden">
          <ResultBanner message={message} view={view} nameOf={nameOf} />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3 short-land:col-start-2 short-land:row-start-5">
        {mySeat !== null && live ? (
          <Controls
            view={view}
            mySeat={mySeat}
            nameOf={nameOf}
            pending={pending}
            confirm={confirm}
            setConfirm={setConfirm}
            onAction={onAction}
          />
        ) : null}
        {mySeat !== null && live ? <ConfirmToggle /> : null}
        <MoveList view={view} />
      </div>

      {promotion ? (
        <PromotionDialog
          color={view.turn}
          pending={pending}
          onPick={promote}
          onCancel={() => {
            setPromotion(null);
            setSelected(null);
          }}
        />
      ) : null}
    </div>
  );
}

function Coordinates({ index, flipped, dark }: { index: number; flipped: boolean; dark: boolean }) {
  const file = index & 7;
  const rank = index >> 3;
  const showFile = rank === (flipped ? 7 : 0);
  const showRank = file === (flipped ? 7 : 0);
  const tone = dark ? "text-paper" : "text-ink-soft";
  return (
    <>
      {showRank ? (
        <span aria-hidden="true" className={cn("absolute top-0.5 left-1 text-[0.65rem] font-bold leading-none", tone)}>
          {rank + 1}
        </span>
      ) : null}
      {showFile ? (
        <span
          aria-hidden="true"
          className={cn("absolute right-1 bottom-0.5 text-[0.65rem] font-bold leading-none", tone)}
        >
          {"abcdefgh"[file]}
        </span>
      ) : null}
    </>
  );
}

function MoveList({ view }: { view: SatrancPublicView }) {
  const t = useT().chess;
  const rows: { no: number; white?: string; black?: string }[] = [];
  // History may start with Black only in imported positions; live games always start with White.
  view.history.forEach((entry, i) => {
    if (i % 2 === 0) rows.push({ no: i / 2 + 1, white: entry.san });
    else {
      const row = rows.at(-1);
      if (row) row.black = entry.san;
    }
  });
  const lastSan = view.history.at(-1)?.san;
  const wide = typeof window !== "undefined" && window.matchMedia?.("(min-width: 1280px)").matches === true;
  return (
    <ScorePanel title={t.moves} summary={lastSan ? t.lastMove(lastSan) : undefined} defaultOpen={wide}>
      <ol className="max-h-64 overflow-y-auto tabular-nums text-sm" data-testid="move-list">
        {rows.length === 0 ? <li className="text-muted">{t.noMoves}</li> : null}
        {rows.map((row) => (
          <li
            key={row.no}
            className="grid grid-cols-[2.5rem_1fr_1fr] gap-1 tabular-nums text-fg"
            data-testid="move-row"
          >
            <span className="text-muted">{row.no}.</span>
            <span>{row.white}</span>
            <span>{row.black ?? ""}</span>
          </li>
        ))}
      </ol>
    </ScorePanel>
  );
}

function Controls({
  view,
  mySeat,
  nameOf,
  pending,
  confirm,
  setConfirm,
  onAction,
}: {
  view: SatrancPublicView;
  mySeat: number;
  nameOf: (seat: number) => string;
  pending: boolean;
  confirm: Confirm;
  setConfirm: (c: Confirm) => void;
  onAction: (action: Record<string, unknown>) => void;
}) {
  const t = useT().chess;
  const send = (action: Record<string, unknown>) => {
    setConfirm(null);
    onAction(action);
  };
  const offerBy = view.drawOffer;
  // A draw confirmation opened before an offer arrived is no longer valid once one is pending.
  const step: Confirm = confirm === "draw" && offerBy !== null ? null : confirm;
  return (
    <section className="flex flex-col gap-3" aria-label={t.controls}>
      {offerBy !== null && offerBy !== mySeat ? (
        <div className="flex flex-col gap-2 rounded-lg bg-surface p-3 ring-2 ring-accent" data-testid="draw-offer">
          <p className="text-sm text-fg">{t.drawOffered(nameOf(offerBy))}</p>
          <div className="flex gap-2">
            <Button disabled={pending} onClick={() => send({ type: "respondDraw", accept: true })}>
              {t.accept}
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => send({ type: "respondDraw", accept: false })}>
              {t.decline}
            </Button>
          </div>
        </div>
      ) : null}
      {offerBy === mySeat ? <p className="text-sm text-secondary">{t.drawPending}</p> : null}

      {step === null ? (
        <div className="flex flex-wrap gap-2">
          {offerBy === null ? (
            <Button variant="secondary" disabled={pending} onClick={() => setConfirm("draw")}>
              {t.offerDraw}
            </Button>
          ) : null}
          <Button variant="danger" disabled={pending} onClick={() => setConfirm("resign")}>
            {t.resign}
          </Button>
        </div>
      ) : (
        <fieldset className="flex flex-col gap-2 rounded-lg bg-surface p-3" data-testid="confirm">
          <legend className="sr-only">{t.confirm}</legend>
          <p className="text-sm text-fg">{step === "resign" ? t.confirmResign : t.confirmDraw}</p>
          <div className="flex gap-2">
            <Button
              variant={step === "resign" ? "danger" : "primary"}
              disabled={pending}
              onClick={() => send(step === "resign" ? { type: "resign" } : { type: "offerDraw" })}
            >
              {step === "resign" ? t.yesResign : t.offer}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              {t.cancel}
            </Button>
          </div>
        </fieldset>
      )}
    </section>
  );
}

function PromotionDialog({
  color,
  pending,
  onPick,
  onCancel,
}: {
  color: "w" | "b";
  pending: boolean;
  onPick: (p: SatrancPromotion) => void;
  onCancel: () => void;
}) {
  const t = useT().chess;
  // The shared native <dialog> traps focus and handles Escape; focus goes back to the square the move started from.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <Dialog open onClose={onCancel} title={t.promoteTitle}>
      <div data-testid="promotion-dialog" className="flex flex-col gap-3">
        <div className="grid grid-cols-4 gap-2" style={BOARD_VARS}>
          {SATRANC_PROMOTIONS.map((p, i) => {
            const piece = (color === "w" ? p.toUpperCase() : p) as SatrancPiece;
            return (
              <button
                key={p}
                type="button"
                data-autofocus={i === 0 ? "" : undefined}
                disabled={pending}
                aria-label={t.promoteTo(chessPromotionLabel(p))}
                data-testid={`promote-${p}`}
                onClick={() => onPick(p)}
                className="aspect-square min-h-16 rounded-lg bg-(--sq-light) p-1.5 hover:bg-accent focus-visible:outline-offset-2"
              >
                <PieceIcon piece={piece} />
              </button>
            );
          })}
        </div>
        <Button variant="ghost" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </Dialog>
  );
}

function ResultBanner({
  message,
  view,
  nameOf,
}: {
  message: GameStateMessage;
  view: SatrancPublicView;
  nameOf: (seat: number) => string;
}) {
  const t = useT().chess;
  if (!view.result) return null;
  const { winner, reason } = view.result;
  const text =
    winner === null
      ? t.resultDraw(chessResultLabel(reason))
      : winner === message.seat
        ? t.resultWon(chessResultLabel(reason))
        : t.resultLost(chessResultLabel(reason), nameOf(winner));
  return (
    <p
      role="status"
      data-testid="chess-result"
      data-reason={reason}
      className="rounded-md border border-accent/60 bg-surface px-3 py-2 text-fg"
    >
      {text}
    </p>
  );
}
