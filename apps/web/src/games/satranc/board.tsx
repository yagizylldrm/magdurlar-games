import type { GameStateMessage } from "@magdurlar/shared";
import {
  isSatrancView,
  pieceLabel,
  promotionLabel,
  RESULT_LABELS,
  SATRANC_PROMOTIONS,
  type SatrancPiece,
  type SatrancPromotion,
  type SatrancPublicView,
  seatOfColor,
  squareIndex,
  squareName,
} from "@magdurlar/shared/games/satranc";
import { type JSX, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/cn.ts";
import { TurnIndicator } from "../common/turn-indicator.tsx";
import type { BoardProps } from "../common/types.ts";
import { PieceIcon } from "./pieces.tsx";

export default function SatrancBoard(props: BoardProps): JSX.Element {
  const view = props.message.view;
  if (!isSatrancView(view)) return <p className="text-cream-300">Satranç masası yüklenemedi.</p>;
  return <ChessTable {...props} view={view} />;
}

type Confirm = "resign" | "draw" | null;

function ChessTable({ message, nameOf, onAction, pending, view }: BoardProps & { view: SatrancPublicView }) {
  const mySeat = message.seat;
  const live = message.status === "ACTIVE" && view.result === null;
  const activeSeat = live ? seatOfColor(view.white, view.turn) : null;
  const myTurn = live && mySeat !== null && activeSeat === mySeat;
  const flipped = mySeat !== null && mySeat !== view.white;
  const [selected, setSelected] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);

  // A new projection invalidates any half-made move.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every new version only
  useEffect(() => {
    setSelected(null);
    setPromotion(null);
  }, [message.version]);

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
      onAction({ type: "move", from, to });
      return;
    }
    setSelected(movable.has(index) && index !== selected ? index : null);
  }

  function promote(piece: SatrancPromotion) {
    if (!promotion) return;
    onAction({ type: "move", from: promotion.from, to: promotion.to, promotion: piece });
    setPromotion(null);
    setSelected(null);
  }

  const order = Array.from({ length: 64 }, (_, i) => {
    const row = Math.floor(i / 8);
    const col = i % 8;
    return flipped ? row * 8 + (7 - col) : (7 - row) * 8 + col;
  });
  const top = flipped ? view.white : 1 - view.white;
  const bottom = 1 - top;

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start" data-testid="satranc-table">
      <div className="flex w-full max-w-lg flex-col gap-2">
        <div className="flex items-center justify-between text-sm text-cream-300">
          <PlayerLabel seat={top} white={view.white} nameOf={nameOf} mySeat={mySeat} active={activeSeat === top} />
          <TurnIndicator message={message} activeSeat={activeSeat} nameOf={nameOf} />
        </div>
        <section
          className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-md border border-line"
          data-testid="chess-board"
          data-orientation={flipped ? "black" : "white"}
          aria-label="Satranç tahtası"
        >
          {order.map((index) => {
            const piece = view.board[index] ?? null;
            const name = squareName(index);
            const dark = ((index & 7) + (index >> 3)) % 2 === 0;
            const isTarget = targets.has(index);
            const label = [
              name,
              piece ? pieceLabel(piece) : "boş",
              selected === index ? "seçili" : "",
              isTarget ? "hamle yapılabilir" : "",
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
                aria-label={label}
                aria-pressed={selected === index}
                disabled={!myTurn || pending || (!movable.has(index) && !isTarget)}
                onClick={() => clickSquare(index)}
                className={cn(
                  "relative flex aspect-square items-center justify-center p-[6%] disabled:cursor-default motion-safe:transition-colors",
                  dark ? "bg-felt-600" : "bg-cream-300",
                  last.includes(index) && (dark ? "bg-brass-500" : "bg-brass-300"),
                  index === checkedKing && "bg-danger-500",
                  selected === index && "ring-4 ring-inset ring-brass-400",
                )}
              >
                {piece ? <PieceIcon piece={piece} /> : null}
                {isTarget ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute rounded-full bg-felt-950/40",
                      piece ? "inset-1 bg-transparent ring-4 ring-felt-950/40" : "size-1/4",
                    )}
                  />
                ) : null}
                <Coordinates index={index} flipped={flipped} dark={dark} />
              </button>
            );
          })}
        </section>
        <div className="flex items-center justify-between text-sm text-cream-300">
          <PlayerLabel
            seat={bottom}
            white={view.white}
            nameOf={nameOf}
            mySeat={mySeat}
            active={activeSeat === bottom}
          />
          {view.check && live ? <span className="font-medium text-danger-300">Şah!</span> : null}
        </div>
        <ResultBanner message={message} view={view} nameOf={nameOf} />
      </div>

      <div className="flex w-full flex-col gap-4 lg:max-w-xs">
        <MoveList view={view} />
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

function PlayerLabel({
  seat,
  white,
  nameOf,
  mySeat,
  active,
}: {
  seat: number;
  white: number;
  nameOf: (seat: number) => string;
  mySeat: number | null;
  active: boolean;
}) {
  return (
    <span className={active ? "font-medium text-brass-300" : "text-cream-100"} data-testid="chess-player">
      {seat === white ? "Beyaz" : "Siyah"}: {nameOf(seat)}
      {seat === mySeat ? " (sen)" : ""}
    </span>
  );
}

function Coordinates({ index, flipped, dark }: { index: number; flipped: boolean; dark: boolean }) {
  const file = index & 7;
  const rank = index >> 3;
  const showFile = rank === (flipped ? 7 : 0);
  const showRank = file === (flipped ? 7 : 0);
  const tone = dark ? "text-cream-300" : "text-felt-700";
  return (
    <>
      {showRank ? (
        <span aria-hidden="true" className={cn("absolute top-0.5 left-1 text-[0.6rem] font-medium", tone)}>
          {rank + 1}
        </span>
      ) : null}
      {showFile ? (
        <span aria-hidden="true" className={cn("absolute right-1 bottom-0.5 text-[0.6rem] font-medium", tone)}>
          {"abcdefgh"[file]}
        </span>
      ) : null}
    </>
  );
}

function MoveList({ view }: { view: SatrancPublicView }) {
  const rows: { no: number; white?: string; black?: string }[] = [];
  // History may start with Black only in imported positions; live games always start with White.
  view.history.forEach((entry, i) => {
    if (i % 2 === 0) rows.push({ no: i / 2 + 1, white: entry.san });
    else {
      const row = rows.at(-1);
      if (row) row.black = entry.san;
    }
  });
  return (
    <section className="rounded-lg border border-line bg-felt-950 p-3" aria-labelledby="satranc-hamleler">
      <h3 id="satranc-hamleler" className="text-sm text-cream-500">
        Hamleler
      </h3>
      <ol className="mt-2 max-h-64 overflow-y-auto font-mono text-sm" data-testid="move-list">
        {rows.length === 0 ? <li className="text-cream-500">Henüz hamle yok.</li> : null}
        {rows.map((row) => (
          <li key={row.no} className="grid grid-cols-[2.5rem_1fr_1fr] gap-1 text-cream-100" data-testid="move-row">
            <span className="text-cream-500">{row.no}.</span>
            <span>{row.white}</span>
            <span>{row.black ?? ""}</span>
          </li>
        ))}
      </ol>
    </section>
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
  const send = (action: Record<string, unknown>) => {
    setConfirm(null);
    onAction(action);
  };
  const offerBy = view.drawOffer;
  // A draw confirmation opened before an offer arrived is no longer valid once one is pending.
  const step: Confirm = confirm === "draw" && offerBy !== null ? null : confirm;
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-line bg-felt-900 p-3"
      aria-label="Oyun kontrolleri"
    >
      {offerBy !== null && offerBy !== mySeat ? (
        <div className="flex flex-col gap-2" data-testid="draw-offer">
          <p className="text-sm text-cream-100">{nameOf(offerBy)} beraberlik teklif ediyor.</p>
          <div className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={() => send({ type: "respondDraw", accept: true })}>
              Kabul et
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => send({ type: "respondDraw", accept: false })}
            >
              Reddet
            </Button>
          </div>
        </div>
      ) : null}
      {offerBy === mySeat ? <p className="text-sm text-cream-300">Beraberlik teklifin yanıt bekliyor.</p> : null}

      {step === null ? (
        <div className="flex flex-wrap gap-2">
          {offerBy === null ? (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setConfirm("draw")}>
              Beraberlik teklif et
            </Button>
          ) : null}
          <Button size="sm" variant="danger" disabled={pending} onClick={() => setConfirm("resign")}>
            Teslim ol
          </Button>
        </div>
      ) : (
        <fieldset className="flex flex-col gap-2" data-testid="confirm">
          <legend className="text-sm text-cream-100">
            {step === "resign" ? "Teslim olmak istediğine emin misin?" : "Rakibine beraberlik teklif edilsin mi?"}
          </legend>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={step === "resign" ? "danger" : "primary"}
              disabled={pending}
              onClick={() => send(step === "resign" ? { type: "resign" } : { type: "offerDraw" })}
            >
              {step === "resign" ? "Evet, teslim ol" : "Teklif et"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              Vazgeç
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
  const titleId = useId();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-felt-950/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="promotion-dialog"
        className="flex flex-col gap-3 rounded-lg border border-line bg-felt-800 p-4"
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      >
        <h3 id={titleId} className="text-cream-50">
          Piyon hangi taşa terfi etsin?
        </h3>
        <div className="flex gap-2">
          {SATRANC_PROMOTIONS.map((p, i) => {
            const piece = (color === "w" ? p.toUpperCase() : p) as SatrancPiece;
            return (
              <button
                key={p}
                ref={i === 0 ? first : undefined}
                type="button"
                disabled={pending}
                aria-label={`${promotionLabel(p)} seç`}
                data-testid={`promote-${p}`}
                onClick={() => onPick(p)}
                className="flex size-16 flex-col items-center justify-center rounded-md border border-line bg-cream-300 p-1 hover:bg-brass-300"
              >
                <PieceIcon piece={piece} />
              </button>
            );
          })}
        </div>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Vazgeç
        </Button>
      </div>
    </div>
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
  if (!view.result) return null;
  const { winner, reason } = view.result;
  const text =
    winner === null
      ? `${RESULT_LABELS[reason]}: berabere.`
      : winner === message.seat
        ? `${RESULT_LABELS[reason]}: kazandın!`
        : `${RESULT_LABELS[reason]}: ${nameOf(winner)} kazandı.`;
  return (
    <p
      role="status"
      data-testid="chess-result"
      data-reason={reason}
      className="rounded-md border border-brass-500/60 bg-felt-800 px-3 py-2 text-cream-50"
    >
      {text}
    </p>
  );
}
