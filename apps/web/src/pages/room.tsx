import {
  allowedCapacities,
  type GameListItem,
  type GameStateMessage,
  RoomCodeSchema,
  type RoomMemberView,
  type RoomSnapshot,
  type RoomVisibility,
  type UpdateRoomSettingsInput,
} from "@magdurlar/shared";
import { Check, Copy, LogOut } from "lucide-react";
import { type FormEvent, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { FixtureTable, isFixtureView } from "@/components/fixture-table.tsx";
import { PlayerStrip } from "@/components/game/player-seat.tsx";
import { WaitingTable } from "@/components/room/waiting-table.tsx";
import { useImmersive } from "@/components/shell-context.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Checkbox, Field, inputClass, selectClass } from "@/components/ui/field.tsx";
import { ChevronIcon } from "@/components/ui/icons.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { boardFor } from "@/games/boards.ts";
import { BoardBoundary } from "@/games/common/board-boundary.tsx";
import type { BoardProps } from "@/games/common/types.ts";
import { useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { describeError, errorCode } from "@/lib/errors.ts";
import { canAct, newerGame, tableMode } from "@/lib/game-session.ts";
import { findGame, playerRange, useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";
import { emitAck, useSocket, useSocketEvent } from "@/lib/socket.tsx";
import { uuid } from "@/lib/uuid.ts";

type Load =
  | { kind: "loading" }
  | { kind: "room"; room: RoomSnapshot }
  | { kind: "elsewhere"; room: RoomSnapshot }
  | { kind: "lost"; message: string }
  | { kind: "closed"; message: string }
  | { kind: "error"; message: string };

const CLOSED_TEXT: Record<string, string> = {
  left: "Masadan ayrıldın.",
  closed: "Masa kapandı.",
  expired: "Bağlantın uzun süre koptuğu için masadan çıkarıldın.",
  removed: "Masadan çıkarıldın.",
};

const LOST_TEXT = {
  default: "Bu masadaki koltuğun artık senin değil (masadan ayrıldın ya da bağlantın uzun süre koptu).",
  left: "Bu masadan başka bir sekmede ya da cihazda ayrıldın.",
  expired: "Bağlantın uzun süre koptuğu için koltuğun boşaltıldı.",
  removed: "Masadan çıkarıldın.",
} as const;

/** Keep the newer of two snapshots of the same room (acks and pushes can arrive out of order). */
function withSnapshot(prev: Load, snapshot: RoomSnapshot): Load {
  if (prev.kind === "room" && prev.room.id === snapshot.id && prev.room.version > snapshot.version) return prev;
  return { kind: "room", room: snapshot };
}

export function RoomPage() {
  const params = useParams();
  const code = (params.code ?? "").toUpperCase();
  const validCode = RoomCodeSchema.safeParse(code).success;
  const { socket, status } = useSocket();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  /** True once the room has been resynced on the current connection; commands wait for it. */
  const [synced, setSynced] = useState(false);
  const [rejoinBusy, setRejoinBusy] = useState(false);
  const hadSeat = useRef(false);
  /** Set when this account leaves a room (e.g. in another tab) while this page is still attaching. */
  const leftWhileAttaching = useRef(false);
  /** Newest push for this room received while still attaching; applied when the sync ack lands. */
  const early = useRef<RoomSnapshot | null>(null);
  const attach = useCallback((snapshot: RoomSnapshot) => {
    const pushed = early.current;
    early.current = null;
    setLoad((prev) => {
      const next = withSnapshot(prev, snapshot);
      return pushed && pushed.id === snapshot.id ? withSnapshot(next, pushed) : next;
    });
    setSynced(true);
  }, []);
  const room = load.kind === "room" ? load.room : null;
  usePageTitle(room ? room.name : "Masa");

  useEffect(() => {
    if (load.kind === "room") hadSeat.current = true;
  }, [load.kind]);

  // (Re)attach to the room whenever the connection is (re)established.
  useEffect(() => {
    setSynced(false);
    if (status !== "connected" || !validCode) return;
    let active = true;
    (async () => {
      try {
        const current = await emitAck(socket, "room:sync", {});
        if (!active) return;
        if (current && current.code === code) return attach(current);
        if (current) return setLoad({ kind: "elsewhere", room: current });
        // Joining from a link happens once; a seat lost later (left elsewhere, grace expired) needs an explicit rejoin.
        if (hadSeat.current || leftWhileAttaching.current) return setLoad({ kind: "lost", message: LOST_TEXT.default });
        const joined = await emitAck(socket, "room:join", { code });
        if (active) attach(joined);
      } catch (e) {
        if (active) setLoad({ kind: "error", message: describeError(e) });
      }
    })();
    return () => {
      active = false;
    };
  }, [socket, status, code, validCode, attach]);

  useSocketEvent("room:state", (snapshot) => {
    if (snapshot.code === code && (!early.current || snapshot.version > early.current.version))
      early.current = snapshot;
    setLoad((prev) => (prev.kind === "room" && prev.room.id === snapshot.id ? withSnapshot(prev, snapshot) : prev));
  });
  useSocketEvent("room:closed", ({ roomId, reason }) => {
    if (!synced) leftWhileAttaching.current = true;
    setLoad((prev) => {
      if (prev.kind !== "room" || prev.room.id !== roomId) return prev;
      // The room may still be open (left in another tab, grace expired): offer an explicit rejoin.
      if (reason === "left" || reason === "expired" || reason === "removed")
        return { kind: "lost", message: LOST_TEXT[reason] };
      return { kind: "closed", message: CLOSED_TEXT[reason] ?? "Masa kapandı." };
    });
  });

  const rejoin = async () => {
    setRejoinBusy(true);
    try {
      attach(await emitAck(socket, "room:join", { code }));
    } catch (e) {
      setLoad({ kind: "error", message: describeError(e) });
    } finally {
      setRejoinBusy(false);
    }
  };

  if (!validCode) return <Notice tone="error">Geçersiz oda kodu.</Notice>;
  if (load.kind === "loading") return <Spinner label="Masaya bağlanılıyor" />;
  if (load.kind === "error" || load.kind === "closed") {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice tone={load.kind === "error" ? "error" : "info"}>{load.message}</Notice>
        <Link to="/lobi" className="text-accent underline underline-offset-4">
          Lobiye dön
        </Link>
      </div>
    );
  }
  if (load.kind === "lost") {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice>{load.message}</Notice>
        <div className="flex flex-wrap gap-3">
          <Button onClick={rejoin} busy={rejoinBusy} disabled={status !== "connected"}>
            Tekrar otur
          </Button>
          <Link to="/lobi" className="inline-flex h-10 items-center text-accent underline underline-offset-4">
            Lobiye dön
          </Link>
        </div>
      </div>
    );
  }
  if (load.kind === "elsewhere") {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice>
          Zaten <strong className="text-fg">{load.room.name}</strong> masasındasın. Bu masaya oturmak için önce oradan
          ayrılmalısın.
        </Notice>
        <Link to={`/oda/${load.room.code}`} className="text-accent underline underline-offset-4">
          Kendi masana dön
        </Link>
      </div>
    );
  }
  return <RoomView room={load.room} live={synced && status === "connected"} />;
}

function RoomView({ room, live }: { room: RoomSnapshot; live: boolean }) {
  const me = useMe();
  const games = useGames();
  const game = findGame(games.data, room.gameId);
  const myId = me.data?.id;
  const self = room.members.find((m) => m.userId === myId);
  const isOwner = room.ownerId === myId;
  const announcement = useAnnouncements(room, myId);
  const { message, act, pending, actionError } = useGame(room, live);

  // A finished game stays on the table (read-only) until a rematch starts or the player leaves.
  const mode = tableMode(room, message);
  const playing = mode !== "hidden" && message !== null;
  useImmersive(playing);
  const nameOf = (seat: number) => {
    const userId = message?.players.find((p) => p.seat === seat)?.userId;
    return room.members.find((m) => m.userId === userId)?.displayName ?? "Ayrılan oyuncu";
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <RoomHeader room={room} game={game} compact={playing} />
      {message && message.status !== "ACTIVE" && room.status === "WAITING" ? (
        <GameResult message={message} nameOf={nameOf} />
      ) : null}
      {playing && message ? (
        <>
          <section aria-labelledby="oyun-masasi" data-testid="game-table" data-mode={mode}>
            <h2 id="oyun-masasi" className="sr-only">
              {game?.name ?? "Oyun"}
            </h2>
            <GameBoard message={message} nameOf={nameOf} onAction={act} pending={pending || !live || mode !== "live"} />
            {actionError ? (
              <Notice tone="error" className="mt-4">
                {actionError}
              </Notice>
            ) : null}
          </section>
          <PlayerStrip room={room} myId={myId} />
        </>
      ) : (
        <WaitingTable room={room} game={game} myId={myId} heading="Masa" />
      )}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Controls room={room} game={game} self={self} isOwner={isOwner} live={live} />
        {isOwner && room.status === "WAITING" ? <Settings room={room} game={game} live={live} /> : null}
      </div>
    </div>
  );
}

/** The board for the session's game (lazy chunk), or the test-only fixture table. */
function GameBoard(props: BoardProps) {
  const Board = boardFor(props.message.gameId);
  if (Board) {
    return (
      <BoardBoundary key={props.message.gameId}>
        <Suspense fallback={<Spinner label="Masa hazırlanıyor" />}>
          <Board {...props} />
        </Suspense>
      </BoardBoundary>
    );
  }
  if (isFixtureView(props.message.view)) return <FixtureTable {...props} view={props.message.view} />;
  return <p className="text-secondary">Bu oyunun masası henüz hazır değil.</p>;
}

function RoomHeader({ room, game, compact }: { room: RoomSnapshot; game: GameListItem | undefined; compact: boolean }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const inviteUrl = `${window.location.origin}/oda/${room.code}`;
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopy("copied");
      window.setTimeout(() => setCopy("idle"), 2_000);
    } catch {
      setCopy("failed");
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-sm text-muted">
            {game?.name ?? room.gameId} · {room.visibility === "PUBLIC" ? "Herkese açık" : "Özel"}
          </p>
          <h1 className={cn("truncate", compact ? "text-xl" : "text-2xl sm:text-3xl")}>{room.name}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="text-right">
            <p className="text-xs text-muted">Oda kodu</p>
            <p className="tabular-nums text-lg tracking-[0.2em] text-accent sm:text-xl" data-testid="room-code">
              {room.code}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onCopy} aria-label="Bağlantıyı kopyala">
            {copy === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            <span className="max-sm:sr-only">{copy === "copied" ? "Kopyalandı" : "Bağlantıyı kopyala"}</span>
          </Button>
        </div>
      </div>
      {copy === "failed" ? (
        <div role="alert" className="flex flex-col gap-1.5 text-sm text-secondary">
          <span>Kopyalanamadı. Davet bağlantısını elle kopyalayabilirsin:</span>
          <input
            readOnly
            aria-label="Davet bağlantısı"
            value={inviteUrl}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(inputClass, "tabular-nums text-sm")}
          />
        </div>
      ) : null}
    </div>
  );
}

function Controls({
  room,
  game,
  self,
  isOwner,
  live,
}: {
  room: RoomSnapshot;
  game: GameListItem | undefined;
  self: RoomMemberView | undefined;
  isOwner: boolean;
  live: boolean;
}) {
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"ready" | "start" | "leave" | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const run = async (kind: "ready" | "start" | "leave", task: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(describeError(e));
      setConfirmLeave(false);
    } finally {
      setBusy(null);
    }
  };

  const waiting = room.status === "WAITING";
  const allReady = room.members.every((m) => m.ready);
  const enough = game ? room.members.length >= game.minPlayers : false;
  const startBlocker = !game?.available
    ? "Bu oyun henüz oynanabilir değil."
    : !enough
      ? `En az ${game.minPlayers} oyuncu gerekiyor.`
      : !allReady
        ? "Herkesin hazır olması bekleniyor."
        : null;
  const partner =
    self && room.teams[self.seat] != null
      ? room.members.find((m) => m.seat !== self.seat && room.teams[m.seat] === room.teams[self.seat])
      : undefined;

  return (
    <div className="flex flex-col gap-3">
      {partner ? (
        <p className="text-center text-sm text-secondary">
          Ortağın: <strong className="text-fg">{partner.displayName}</strong>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-3">
        {waiting && self ? (
          <Button
            size="lg"
            variant={self.ready ? "secondary" : "primary"}
            busy={busy === "ready"}
            disabled={!live}
            aria-pressed={self.ready}
            onClick={() =>
              run("ready", () => emitAck(socket, "room:setReady", { ready: !self.ready, roomId: room.id }))
            }
          >
            {self.ready ? "Hazır değilim" : "Hazırım"}
          </Button>
        ) : null}
        {waiting && isOwner ? (
          <Button
            size="lg"
            busy={busy === "start"}
            disabled={startBlocker !== null || !live}
            onClick={() => run("start", () => emitAck(socket, "room:start", { roomId: room.id }))}
          >
            Oyunu başlat
          </Button>
        ) : null}
        <Button variant="ghost" size="lg" onClick={() => setConfirmLeave(true)}>
          <LogOut aria-hidden="true" />
          Masadan ayrıl
        </Button>
      </div>
      {waiting && isOwner && startBlocker ? <p className="text-center text-sm text-muted">{startBlocker}</p> : null}
      {waiting && !isOwner ? <p className="text-center text-sm text-muted">Oyunu oda sahibi başlatır.</p> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Dialog
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title="Masadan ayrılmak istiyor musun?"
        description={waiting ? undefined : "Ayrılırsan oyun herkes için sona erer."}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmLeave(false)}>
            Vazgeç
          </Button>
          <Button
            variant="danger"
            busy={busy === "leave"}
            disabled={!live}
            onClick={() =>
              run("leave", async () => {
                await emitAck(socket, "room:leave", { roomId: room.id });
                void navigate("/lobi");
              })
            }
          >
            Evet, ayrıl
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/**
 * Owner settings. Untouched fields follow the live snapshot, and only fields that differ from it
 * are submitted, so a stale tab cannot revert changes made elsewhere.
 */
function Settings({ room, game, live }: { room: RoomSnapshot; game: GameListItem | undefined; live: boolean }) {
  const { socket } = useSocket();
  const ids = { capacity: useId() };
  const [draft, setDraft] = useState<{ name?: string; visibility?: RoomVisibility; capacity?: number }>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const name = draft.name ?? room.name;
  const visibility = draft.visibility ?? room.visibility;
  const capacity = draft.capacity ?? room.capacity;
  const minCapacity = Math.max(game?.minPlayers ?? 2, ...room.members.map((m) => m.seat + 1));
  const maxCapacity = game?.maxPlayers ?? room.capacity;

  /** Editing a field back to its live value drops it from the draft, so it follows the snapshot again. */
  const edit = <K extends keyof typeof draft>(key: K, value: NonNullable<(typeof draft)[K]>) => {
    setSaved(false);
    setDraft((d) => {
      const next = { ...d };
      if (value === room[key]) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const changes: UpdateRoomSettingsInput = { roomId: room.id };
    if (name.trim() !== room.name) changes.name = name.trim();
    if (visibility !== room.visibility) changes.visibility = visibility;
    if (capacity !== room.capacity) changes.capacity = capacity;
    if (Object.keys(changes).length === 1) {
      setDraft({});
      return;
    }
    setBusy(true);
    try {
      await emitAck(socket, "room:updateSettings", changes);
      setDraft({});
      setSaved(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="masa-ayarlari" className="rounded-lg bg-surface">
      <h2 id="masa-ayarlari" className="text-base">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="masa-ayarlari-form"
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-12 w-full items-center justify-between rounded-lg px-5 py-3 text-left"
        >
          Masa ayarları
          <ChevronIcon className={cn("size-5 text-muted transition-transform", open && "rotate-180")} />
        </button>
      </h2>
      {open ? (
        <form id="masa-ayarlari-form" onSubmit={submit} className="flex flex-col gap-4 px-5 pb-5" noValidate>
          <Field
            label="Masa adı"
            name="roomName"
            maxLength={32}
            value={name}
            onChange={(e) => edit("name", e.target.value)}
          />
          <Checkbox
            checked={visibility === "PUBLIC"}
            onChange={(e) => edit("visibility", e.target.checked ? "PUBLIC" : "PRIVATE")}
            label="Lobide herkese açık listele"
          />
          {maxCapacity > minCapacity ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.capacity} className="text-sm font-medium">
                Oyuncu sayısı
              </label>
              <select
                id={ids.capacity}
                className={selectClass}
                value={capacity}
                onChange={(e) => edit("capacity", Number(e.target.value))}
              >
                {(game
                  ? allowedCapacities(game)
                  : Array.from({ length: maxCapacity - minCapacity + 1 }, (_, i) => minCapacity + i)
                )
                  .filter((n) => n >= minCapacity)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} oyuncu
                    </option>
                  ))}
              </select>
            </div>
          ) : game ? (
            <p className="text-sm text-muted">{playerRange(game.minPlayers, game.maxPlayers)}</p>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          {saved ? <Notice tone="success">Ayarlar kaydedildi.</Notice> : null}
          <Button type="submit" variant="secondary" busy={busy} disabled={!live}>
            Kaydet
          </Button>
        </form>
      ) : null}
    </section>
  );
}

function GameResult({ message, nameOf }: { message: GameStateMessage; nameOf: (seat: number) => string }) {
  const aborted = message.status === "ABORTED";
  const winners = message.outcome?.winnerSeats ?? [];
  const scores = message.outcome?.scores ?? {};
  return (
    <section aria-labelledby="oyun-sonucu" data-testid="game-result" className="rounded-lg bg-surface p-5">
      <h2 id="oyun-sonucu" className="text-lg">
        {aborted ? "Oyun yarıda kaldı" : "Oyun bitti"}
      </h2>
      {aborted ? (
        <p className="mt-2 text-secondary">Bir oyuncu ayrıldığı için oyun sona erdi.</p>
      ) : (
        <>
          <p className="mt-2 text-secondary">
            Kazanan: <strong className="text-accent">{winners.map(nameOf).join(", ") || "berabere"}</strong>
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-secondary">
            {Object.entries(scores).map(([seat, score]) => (
              <li key={seat}>
                {nameOf(Number(seat))}: {score}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-sm text-muted">Yeni bir el için herkes yeniden hazır olmalı.</p>
    </section>
  );
}

/** Polite screen-reader announcements for seat changes (joins, leaves, readiness, presence). */
function useAnnouncements(room: RoomSnapshot, myId: string | undefined): string {
  const previous = useRef<RoomSnapshot | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    const before = previous.current;
    previous.current = room;
    if (!before || before.id !== room.id) return;
    const old = new Map(before.members.map((m) => [m.userId, m]));
    const messages: string[] = [];
    for (const m of room.members) {
      const prev = old.get(m.userId);
      if (!prev) messages.push(`${m.displayName} masaya oturdu.`);
      else {
        if (prev.ready !== m.ready && m.userId !== myId) {
          messages.push(`${m.displayName} ${m.ready ? "hazır" : "hazır değil"}.`);
        }
        if (prev.online !== m.online)
          messages.push(`${m.displayName} ${m.online ? "geri döndü" : "bağlantısı koptu"}.`);
      }
      old.delete(m.userId);
    }
    for (const gone of old.values()) messages.push(`${gone.displayName} masadan ayrıldı.`);
    if (before.status !== room.status)
      messages.push(room.status === "IN_GAME" ? "Oyun başladı." : "Masa bekleme durumunda.");
    if (messages.length > 0) setText(messages.join(" "));
  }, [room, myId]);
  return text;
}

/**
 * Latest game projection for this room, kept in sync across reconnects. Pushes and sync replies go
 * through the same ordering rule, so a delayed message from an earlier game never replaces a rematch.
 */
function useGame(room: RoomSnapshot, live: boolean) {
  const { socket } = useSocket();
  const [message, setMessage] = useState<GameStateMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeSession = useRef(room.gameSessionId);
  activeSession.current = room.gameSessionId;

  const sync = useCallback(async () => {
    try {
      const latest = await emitAck(socket, "game:sync", {});
      if (latest) setMessage((prev) => newerGame(prev, latest, activeSession.current));
    } catch {
      // Keep the last known state; the next broadcast or reconnect refreshes it.
    }
  }, [socket]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resync when a new game session starts in this room
  useEffect(() => {
    if (live) void sync();
  }, [live, sync, room.gameSessionId]);

  useSocketEvent("game:state", (next) => {
    setMessage((prev) => newerGame(prev, next, activeSession.current));
    setActionError(null);
  });

  const act = useCallback(
    async (action: Record<string, unknown>) => {
      if (!canAct(message) || pending) return;
      setPending(true);
      setActionError(null);
      try {
        await emitAck(socket, "game:action", {
          gameSessionId: message.gameSessionId,
          actionId: uuid(),
          expectedVersion: message.version,
          action,
        });
      } catch (e) {
        if (errorCode(e) === "STALE_VERSION") void sync();
        setActionError(describeError(e));
      } finally {
        setPending(false);
      }
    },
    [message, pending, socket, sync],
  );

  return { message, act, pending, actionError };
}