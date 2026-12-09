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
import { LogOut } from "lucide-react";
import { type FormEvent, lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { FeedbackProvider } from "@/components/game/feedback.tsx";
import { GameHeader, InviteCode } from "@/components/game/game-header.tsx";
import { GameResult } from "@/components/game/game-result.tsx";
import { GameStage } from "@/components/game/game-stage.tsx";
import { PlayerStrip } from "@/components/game/player-seat.tsx";
import { PresenceProvider } from "@/components/game/presence.tsx";
import { ReconnectNotice } from "@/components/room/reconnect-notice.tsx";
import { WaitingTable } from "@/components/room/waiting-table.tsx";
import { useImmersive } from "@/components/shell-context.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Checkbox, Field, selectClass } from "@/components/ui/field.tsx";
import { ChevronIcon } from "@/components/ui/icons.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { boardFor } from "@/games/boards.ts";
import { BoardBoundary } from "@/games/common/board-boundary.tsx";
import type { BoardProps } from "@/games/common/types.ts";
import { useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { describeError, errorCode } from "@/lib/errors.ts";
import { isFixtureView } from "@/lib/fixture-view.ts";
import { canAct, isEarlyPush, isSettled, markSynced, newerGame, tableMode } from "@/lib/game-session.ts";
import { findGame, playerRange, useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";
import { isOlderSnapshot } from "@/lib/room-snapshot.ts";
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
  timeout: "Bağlantı süresi dolduğu için masa kapatıldı.",
};

const LOST_TEXT = {
  default: "Bu masadaki koltuğun artık senin değil (masadan ayrıldın ya da bağlantın uzun süre koptu).",
  left: "Bu masadan başka bir sekmede ya da cihazda ayrıldın.",
  expired: "Bağlantın uzun süre koptuğu için koltuğun boşaltıldı.",
  removed: "Masadan çıkarıldın.",
} as const;

/** Keep the newer of two snapshots of the same room (acks and pushes can arrive out of order). */
function withSnapshot(prev: Load, snapshot: RoomSnapshot): Load {
  if (prev.kind === "room" && prev.room.id === snapshot.id && isOlderSnapshot(snapshot, prev.room)) return prev;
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
  /** The room this page last held a seat in, to ask the server why the seat is gone. */
  const lastRoom = useRef<{ id: string; code: string } | null>(null);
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
    if (load.kind !== "room") return;
    hadSeat.current = true;
    lastRoom.current = { id: load.room.id, code: load.room.code };
  }, [load]);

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
        const held = lastRoom.current?.code === code ? lastRoom.current.id : null;
        // Asked even when a notice arrived during this attach: that notice may be the timeout closure itself.
        if (held) {
          // Asked whatever phase this tab last saw: the game may have started while it was offline.
          // An unanswered question falls back to the lost-seat view below.
          const why = await emitAck(socket, "room:closure", { roomId: held }).catch(() => null);
          if (!active) return;
          if (why === "timeout") return setLoad({ kind: "closed", message: CLOSED_TEXT.timeout as string });
        }
        // A closed table named by that notice stays closed; there is no seat to offer.
        if (hadSeat.current || leftWhileAttaching.current)
          return setLoad((prev) => (prev.kind === "closed" ? prev : { kind: "lost", message: LOST_TEXT.default }));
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
    if (snapshot.code === code && (!early.current || !isOlderSnapshot(snapshot, early.current)))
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
  const { message, act, pending, actionError, fresh } = useGame(room, live);
  const ready = live && fresh;

  // A finished game stays on the table (read-only) until a rematch starts or the player leaves.
  const mode = tableMode(room, message);
  const playing = mode !== "hidden" && message !== null;
  useImmersive(playing);
  const showResult = message !== null && message.status !== "ACTIVE" && room.status === "WAITING";
  const onlineOf = (seat: number) => {
    const userId = message?.players.find((p) => p.seat === seat)?.userId;
    return room.members.find((m) => m.userId === userId)?.online ?? false;
  };
  const nameOf = (seat: number) => {
    const userId = message?.players.find((p) => p.seat === seat)?.userId;
    return room.members.find((m) => m.userId === userId)?.displayName ?? "Ayrılan oyuncu";
  };

  return (
    <FeedbackProvider message={message} mySeat={message?.seat ?? null} actionError={actionError}>
      <div className="flex flex-col gap-5">
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
        {playing ? <GameHeader room={room} game={game} /> : <RoomHeader room={room} game={game} />}
        {/* While this browser is offline its snapshot is stale, so no countdown is shown. */}
        {live ? <ReconnectNotice room={room} /> : null}
        {showResult && message ? (
          <GameResult message={message} nameOf={nameOf} room={room}>
            <Controls room={room} game={game} self={self} isOwner={isOwner} live={live} />
          </GameResult>
        ) : null}
        {playing && message ? (
          <GameStage
            board={
              <PresenceProvider online={onlineOf}>
                <section aria-labelledby="oyun-masasi" data-testid="game-table" data-mode={mode}>
                  <h2 id="oyun-masasi" className="sr-only">
                    {game?.name ?? "Oyun"}
                  </h2>
                  <GameBoard
                    message={message}
                    nameOf={nameOf}
                    onAction={act}
                    pending={pending || !ready || mode !== "live"}
                    sending={pending}
                    connected={ready}
                  />
                  {actionError ? (
                    <Notice tone="error" className="mt-4">
                      {actionError}
                    </Notice>
                  ) : null}
                </section>
              </PresenceProvider>
            }
            aside={boardFor(message.gameId) ? undefined : <PlayerStrip room={room} myId={myId} />}
          />
        ) : (
          <WaitingTable room={room} game={game} myId={myId} heading="Masa" />
        )}
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          {showResult ? null : <Controls room={room} game={game} self={self} isOwner={isOwner} live={live} />}
          {isOwner && room.status === "WAITING" ? <Settings room={room} game={game} live={live} /> : null}
        </div>
      </div>
    </FeedbackProvider>
  );
}

/** The test-only fixture table is its own lazy chunk: production never fetches it (the server never starts that game). */
const FixtureTable = lazy(async () => ({ default: (await import("@/components/fixture-table.tsx")).FixtureTable }));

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
  if (isFixtureView(props.message.view)) {
    return (
      <Suspense fallback={<Spinner label="Masa hazırlanıyor" />}>
        <FixtureTable {...props} view={props.message.view} />
      </Suspense>
    );
  }
  return <p className="text-secondary">Bu oyunun masası henüz hazır değil.</p>;
}

function RoomHeader({ room, game }: { room: RoomSnapshot; game: GameListItem | undefined }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="truncate text-sm text-muted">
          {game?.name ?? room.gameId} · {room.visibility === "PUBLIC" ? "Herkese açık" : "Özel"}
        </p>
        <h1 className="truncate text-2xl sm:text-3xl" title={room.name}>
          {room.name}
        </h1>
      </div>
      <InviteCode code={room.code} />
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
  // `teams` is optional at runtime: a snapshot from a pre-Phase-4 API (rollback) has none.
  const partner =
    self && room.teams?.[self.seat] != null
      ? room.members.find((m) => m.seat !== self.seat && room.teams?.[m.seat] === room.teams?.[self.seat])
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
  // Spoken once, then dropped: names must not linger in the page after someone has left.
  useEffect(() => {
    if (!text) return;
    const timer = setTimeout(() => setText(""), 5_000);
    return () => clearTimeout(timer);
  }, [text]);
  return text;
}

/**
 * Latest game projection for this room, kept in sync across reconnects. Pushes and sync replies go
 * through the same ordering rule, so a delayed message from an earlier game never replaces a rematch.
 */
function useGame(room: RoomSnapshot, live: boolean) {
  const { socket } = useSocket();
  const [message, setMessage] = useState<GameStateMessage | null>(null);
  const [sending, setSending] = useState(false);
  /** The state version the last accepted action produced; the ack arrives before its broadcast. */
  const [sent, setSent] = useState<{ gameSessionId: string; version: number } | null>(null);
  /** The game has been re-read on the current connection. */
  const [fresh, setFresh] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeSession = useRef(room.gameSessionId);
  activeSession.current = room.gameSessionId;
  const shown = useRef(message);
  shown.current = message;
  /** An opening projection that beat the room snapshot naming its session. */
  const early = useRef<GameStateMessage | null>(null);

  const sync = useCallback(async () => {
    try {
      const latest = await emitAck(socket, "game:sync", {});
      if (latest) {
        // A push held back while this reply was in flight may be the newer of the two (a renamed participant).
        const held = early.current?.gameSessionId === latest.gameSessionId ? early.current : null;
        const synced = markSynced(latest);
        const next = held ? newerGame(synced, held, activeSession.current) : synced;
        setMessage((prev) => newerGame(prev, next, activeSession.current));
      }
      return true;
    } catch {
      // Keep the last known state; the next broadcast, retry or reconnect refreshes it.
      return false;
    }
  }, [socket]);

  useEffect(() => {
    const held = early.current;
    early.current = null;
    if (held && held.gameSessionId === room.gameSessionId) {
      setMessage((prev) => newerGame(prev, held, activeSession.current));
    }
    if (!live) {
      setFresh(false);
      return;
    }
    let active = true;
    let retry: number | undefined;
    const read = async () => {
      const ok = await sync();
      if (!active) return;
      if (ok) setFresh(true);
      else retry = window.setTimeout(read, 2_000);
    };
    void read();
    return () => {
      active = false;
      window.clearTimeout(retry);
    };
  }, [live, sync, room.gameSessionId]);

  const settled = isSettled(sent, message);
  // The broadcast normally follows the ack at once; ask for the state if it does not.
  useEffect(() => {
    if (settled) return;
    const timer = window.setInterval(() => void sync(), 2_000);
    return () => window.clearInterval(timer);
  }, [settled, sync]);
  const pending = sending || !settled;

  useSocketEvent("game:state", (next) => {
    if (isEarlyPush(shown.current, activeSession.current)) {
      // Keep the newer of two held pushes: a delayed older one must not replace a refreshed one.
      const held = early.current;
      early.current = held?.gameSessionId === next.gameSessionId ? newerGame(held, next, null) : next;
      return;
    }
    setMessage((prev) => newerGame(prev, next, activeSession.current));
    setActionError(null);
  });

  const act = useCallback(
    async (action: Record<string, unknown>) => {
      if (!canAct(message) || pending) return;
      setSending(true);
      setActionError(null);
      try {
        const result = await emitAck(socket, "game:action", {
          gameSessionId: message.gameSessionId,
          actionId: uuid(),
          expectedVersion: message.version,
          action,
        });
        setSent({ gameSessionId: message.gameSessionId, version: result.version });
      } catch (e) {
        if (errorCode(e) === "STALE_VERSION") void sync();
        setActionError(describeError(e));
      } finally {
        setSending(false);
      }
    },
    [message, pending, socket, sync],
  );

  return { message, act, pending, actionError, fresh };
}
