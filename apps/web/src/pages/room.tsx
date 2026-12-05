import {
  type GameListItem,
  type GameStateMessage,
  RoomCodeSchema,
  type RoomMemberView,
  type RoomSnapshot,
  type RoomVisibility,
} from "@magdurlar/shared";
import { Check, Copy, Crown, LogOut } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { FixtureTable, isFixtureView } from "@/components/fixture-table.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, inputClass } from "@/components/ui/field.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { describeError, errorCode } from "@/lib/errors.ts";
import { findGame, playerRange, useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";
import { emitAck, useSocket, useSocketEvent } from "@/lib/socket.tsx";
import { uuid } from "@/lib/uuid.ts";

type Load =
  | { kind: "loading" }
  | { kind: "room"; room: RoomSnapshot }
  | { kind: "elsewhere"; room: RoomSnapshot }
  | { kind: "closed"; message: string }
  | { kind: "error"; message: string };

const CLOSED_TEXT: Record<string, string> = {
  left: "Masadan ayrıldın.",
  closed: "Masa kapandı.",
  expired: "Bağlantın uzun süre koptuğu için masadan çıkarıldın.",
  removed: "Masadan çıkarıldın.",
};

export function RoomPage() {
  const params = useParams();
  const code = (params.code ?? "").toUpperCase();
  const validCode = RoomCodeSchema.safeParse(code).success;
  const { socket, status } = useSocket();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const room = load.kind === "room" ? load.room : null;
  usePageTitle(room ? room.name : "Masa");

  // (Re)attach to the room whenever the connection is (re)established.
  useEffect(() => {
    if (status !== "connected" || !validCode) return;
    let active = true;
    (async () => {
      try {
        const current = await emitAck(socket, "room:sync", {});
        if (!active) return;
        if (current && current.code === code) return setLoad({ kind: "room", room: current });
        if (current) return setLoad({ kind: "elsewhere", room: current });
        const joined = await emitAck(socket, "room:join", { code });
        if (active) setLoad({ kind: "room", room: joined });
      } catch (e) {
        if (active) setLoad({ kind: "error", message: describeError(e) });
      }
    })();
    return () => {
      active = false;
    };
  }, [socket, status, code, validCode]);

  useSocketEvent("room:state", (snapshot) => {
    setLoad((prev) =>
      prev.kind === "room" && prev.room.id === snapshot.id && snapshot.version >= prev.room.version
        ? { kind: "room", room: snapshot }
        : prev,
    );
  });
  useSocketEvent("room:closed", ({ roomId, reason }) => {
    setLoad((prev) =>
      prev.kind === "room" && prev.room.id === roomId
        ? { kind: "closed", message: CLOSED_TEXT[reason] ?? "Masa kapandı." }
        : prev,
    );
  });

  if (!validCode) return <Notice tone="error">Geçersiz oda kodu.</Notice>;
  if (load.kind === "loading") return <Spinner label="Masaya bağlanılıyor" />;
  if (load.kind === "error" || load.kind === "closed") {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice tone={load.kind === "error" ? "error" : "info"}>{load.message}</Notice>
        <Link to="/lobi" className="text-brass-300 underline underline-offset-4">
          Lobiye dön
        </Link>
      </div>
    );
  }
  if (load.kind === "elsewhere") {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice>
          Zaten <strong className="text-cream-50">{load.room.name}</strong> masasındasın. Bu masaya oturmak için önce
          oradan ayrılmalısın.
        </Notice>
        <Link to={`/oda/${load.room.code}`} className="text-brass-300 underline underline-offset-4">
          Kendi masana dön
        </Link>
      </div>
    );
  }
  return <RoomView room={load.room} />;
}

function RoomView({ room }: { room: RoomSnapshot }) {
  const me = useMe();
  const games = useGames();
  const game = findGame(games.data, room.gameId);
  const myId = me.data?.id;
  const self = room.members.find((m) => m.userId === myId);
  const isOwner = room.ownerId === myId;
  const announcement = useAnnouncements(room, myId);
  const { message, act, pending, actionError } = useGame(room);

  const showTable = message && (room.status === "IN_GAME" || message.status === "ACTIVE");
  const nameOf = (seat: number) => {
    const userId = message?.players.find((p) => p.seat === seat)?.userId;
    return room.members.find((m) => m.userId === userId)?.displayName ?? "Ayrılan oyuncu";
  };

  return (
    <div className="flex flex-col gap-6">
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <RoomHeader room={room} game={game} />
      {message && message.status !== "ACTIVE" && room.status === "WAITING" ? (
        <GameResult message={message} nameOf={nameOf} />
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          {showTable && message ? (
            <Panel aria-labelledby="oyun-masasi">
              <PanelTitle id="oyun-masasi">{game?.name ?? "Oyun"}</PanelTitle>
              <div className="mt-4">
                {isFixtureView(message.view) ? (
                  <FixtureTable
                    message={message}
                    view={message.view}
                    nameOf={nameOf}
                    onAction={act}
                    pending={pending}
                  />
                ) : (
                  <p className="text-cream-300">Bu oyunun masası henüz hazır değil.</p>
                )}
                {actionError ? (
                  <Notice tone="error" className="mt-4">
                    {actionError}
                  </Notice>
                ) : null}
              </div>
            </Panel>
          ) : null}
          <Seats room={room} myId={myId} />
        </div>
        <div className="flex flex-col gap-6">
          <Controls room={room} game={game} self={self} isOwner={isOwner} />
          {isOwner && room.status === "WAITING" ? <Settings room={room} game={game} /> : null}
        </div>
      </div>
    </div>
  );
}

function RoomHeader({ room, game }: { room: RoomSnapshot; game: GameListItem | undefined }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/oda/${room.code}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-cream-500">
          {game?.name ?? room.gameId} · {room.visibility === "PUBLIC" ? "Herkese açık" : "Özel"}
        </p>
        <h1 className="font-display text-3xl text-cream-50">{room.name}</h1>
      </div>
      <div className="flex items-center gap-3">
        <div className="text-right">
          <p className="text-xs text-cream-500">Oda kodu</p>
          <p className="font-mono text-xl tracking-[0.25em] text-brass-300" data-testid="room-code">
            {room.code}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? "Kopyalandı" : "Bağlantıyı kopyala"}
        </Button>
      </div>
    </div>
  );
}

function Seats({ room, myId }: { room: RoomSnapshot; myId: string | undefined }) {
  const bySeat = new Map(room.members.map((m) => [m.seat, m]));
  return (
    <Panel aria-labelledby="koltuklar">
      <div className="flex items-baseline justify-between">
        <PanelTitle id="koltuklar">Koltuklar</PanelTitle>
        <span className="text-sm text-cream-500">
          {room.members.length}/{room.capacity}
        </span>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {Array.from({ length: room.capacity }, (_, seat) => {
          const member = bySeat.get(seat);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: seat numbers are the stable identity of seats
            <li key={seat}>
              {member ? (
                <SeatCard member={member} isOwner={member.userId === room.ownerId} isSelf={member.userId === myId} />
              ) : (
                <div className="flex h-full min-h-16 items-center rounded-md border border-dashed border-line px-4 text-sm text-cream-500">
                  Boş koltuk
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function SeatCard({ member, isOwner, isSelf }: { member: RoomMemberView; isOwner: boolean; isSelf: boolean }) {
  return (
    <div
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-md border px-4 py-3",
        isSelf ? "border-brass-500/60 bg-felt-700" : "border-line bg-felt-900",
      )}
      data-testid="seat"
      data-user={member.username}
      data-ready={member.ready}
      data-online={member.online}
    >
      <span
        className={cn("size-2.5 shrink-0 rounded-full", member.online ? "bg-ok-500" : "bg-cream-500/40")}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate font-medium text-cream-50">
          {member.displayName}
          {isOwner ? <Crown className="size-3.5 text-brass-300" aria-label="Oda sahibi" /> : null}
          {isSelf ? <span className="text-xs font-normal text-cream-500">(sen)</span> : null}
        </p>
        <p className="text-xs text-cream-500">
          @{member.username} · {member.online ? "çevrim içi" : "bağlantı koptu"}
        </p>
      </div>
      {member.ready ? <Badge tone="ok">Hazır</Badge> : <Badge>Bekliyor</Badge>}
    </div>
  );
}

function Controls({
  room,
  game,
  self,
  isOwner,
}: {
  room: RoomSnapshot;
  game: GameListItem | undefined;
  self: RoomMemberView | undefined;
  isOwner: boolean;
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

  return (
    <Panel aria-labelledby="masa-kontrol">
      <PanelTitle id="masa-kontrol">{waiting ? "Hazırlık" : "Oyun sürüyor"}</PanelTitle>
      <div className="mt-4 flex flex-col gap-3">
        {waiting && self ? (
          <Button
            variant={self.ready ? "secondary" : "primary"}
            busy={busy === "ready"}
            aria-pressed={self.ready}
            onClick={() => run("ready", () => emitAck(socket, "room:setReady", { ready: !self.ready }))}
          >
            {self.ready ? "Hazır değilim" : "Hazırım"}
          </Button>
        ) : null}
        {waiting && isOwner ? (
          <>
            <Button
              busy={busy === "start"}
              disabled={startBlocker !== null}
              onClick={() => run("start", () => emitAck(socket, "room:start", {}))}
            >
              Oyunu başlat
            </Button>
            {startBlocker ? <p className="text-sm text-cream-500">{startBlocker}</p> : null}
          </>
        ) : null}
        {waiting && !isOwner ? <p className="text-sm text-cream-500">Oyunu oda sahibi başlatır.</p> : null}
        {confirmLeave ? (
          <div className="flex flex-col gap-2 rounded-md border border-danger-500/50 p-3">
            <p className="text-sm text-danger-300">
              {waiting
                ? "Masadan ayrılmak istediğine emin misin?"
                : "Ayrılırsan oyun herkes için sona erer. Emin misin?"}
            </p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                size="sm"
                busy={busy === "leave"}
                onClick={() =>
                  run("leave", async () => {
                    await emitAck(socket, "room:leave", {});
                    void navigate("/lobi");
                  })
                }
              >
                Evet, ayrıl
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmLeave(false)}>
                Vazgeç
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setConfirmLeave(true)}>
            <LogOut aria-hidden="true" />
            Masadan ayrıl
          </Button>
        )}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>
    </Panel>
  );
}

function Settings({ room, game }: { room: RoomSnapshot; game: GameListItem | undefined }) {
  const { socket } = useSocket();
  const ids = { capacity: useId() };
  const [name, setName] = useState(room.name);
  const [visibility, setVisibility] = useState<RoomVisibility>(room.visibility);
  const [capacity, setCapacity] = useState(room.capacity);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const minCapacity = Math.max(game?.minPlayers ?? 2, ...room.members.map((m) => m.seat + 1));
  const maxCapacity = game?.maxPlayers ?? room.capacity;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await emitAck(socket, "room:updateSettings", { name: name.trim(), visibility, capacity });
      setSaved(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel aria-labelledby="masa-ayarlari">
      <PanelTitle id="masa-ayarlari">Masa ayarları</PanelTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <Field label="Masa adı" name="roomName" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={visibility === "PUBLIC"}
            onChange={(e) => setVisibility(e.target.checked ? "PUBLIC" : "PRIVATE")}
            className="accent-brass-400"
          />
          Lobide herkese açık listele
        </label>
        {maxCapacity > minCapacity ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.capacity} className="text-sm font-medium">
              Oyuncu sayısı
            </label>
            <select
              id={ids.capacity}
              className={inputClass}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
            >
              {Array.from({ length: maxCapacity - minCapacity + 1 }, (_, i) => minCapacity + i).map((n) => (
                <option key={n} value={n}>
                  {n} oyuncu
                </option>
              ))}
            </select>
          </div>
        ) : game ? (
          <p className="text-sm text-cream-500">{playerRange(game.minPlayers, game.maxPlayers)}</p>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {saved ? <Notice tone="success">Ayarlar kaydedildi.</Notice> : null}
        <Button type="submit" variant="secondary" busy={busy}>
          Kaydet
        </Button>
      </form>
    </Panel>
  );
}

function GameResult({ message, nameOf }: { message: GameStateMessage; nameOf: (seat: number) => string }) {
  const aborted = message.status === "ABORTED";
  const winners = message.outcome?.winnerSeats ?? [];
  const scores = message.outcome?.scores ?? {};
  return (
    <Panel aria-labelledby="oyun-sonucu" data-testid="game-result">
      <PanelTitle id="oyun-sonucu">{aborted ? "Oyun yarıda kaldı" : "Oyun bitti"}</PanelTitle>
      {aborted ? (
        <p className="mt-2 text-cream-300">Bir oyuncu ayrıldığı için oyun sona erdi.</p>
      ) : (
        <>
          <p className="mt-2 text-cream-300">
            Kazanan: <strong className="text-brass-300">{winners.map(nameOf).join(", ") || "berabere"}</strong>
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-cream-300">
            {Object.entries(scores).map(([seat, score]) => (
              <li key={seat}>
                {nameOf(Number(seat))}: {score}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-sm text-cream-500">Yeni bir el için herkes yeniden hazır olmalı.</p>
    </Panel>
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
        if (prev.ready !== m.ready && m.userId !== myId)
          messages.push(`${m.displayName} ${m.ready ? "hazır" : "hazır değil"}.`);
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

/** Latest game projection for this room, kept in sync across reconnects; submits actions with idempotency ids. */
function useGame(room: RoomSnapshot) {
  const { socket, status } = useSocket();
  const [message, setMessage] = useState<GameStateMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const sync = useCallback(async () => {
    try {
      const latest = await emitAck(socket, "game:sync", {});
      setMessage(latest);
    } catch {
      // Keep the last known state; the next broadcast or reconnect refreshes it.
    }
  }, [socket]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resync when a new game session starts in this room
  useEffect(() => {
    if (status === "connected") void sync();
  }, [status, sync, room.gameSessionId]);

  useSocketEvent("game:state", (next) => {
    setMessage((prev) => {
      if (prev && prev.gameSessionId === next.gameSessionId && next.version < prev.version) return prev;
      return next;
    });
    setActionError(null);
  });

  const act = useCallback(
    async (action: Record<string, unknown>) => {
      if (!message || pending) return;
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
