import {
  allowedCapacities,
  type GameCategory,
  type GameListItem,
  ROOM_CODE_LENGTH,
  RoomCodeSchema,
  type RoomListItem,
  type RoomSnapshot,
  type RoomVisibility,
} from "@magdurlar/shared";
import { type FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { GameArt, hasGameArt } from "@/components/art/game-art.tsx";
import { EmptyTableArt } from "@/components/art/hero-art.tsx";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field, Radio, SelectField } from "@/components/ui/field.tsx";
import { Notice } from "@/components/ui/notice.tsx";
import { EmptyState, Skeleton } from "@/components/ui/states.tsx";
import { StatusLabel } from "@/components/ui/status.tsx";
import { BoardBoundary } from "@/games/common/board-boundary.tsx";
import { optionsFor } from "@/games/options.ts";
import { useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { describeError } from "@/lib/errors.ts";
import { CATEGORY_LABEL, findGame, playerRange, useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";
import { emitAck, useSocket, useSocketEvent } from "@/lib/socket.tsx";

type Filter = "all" | GameCategory;

export function LobbyPage() {
  usePageTitle("Lobi");
  const { socket, status } = useSocket();
  const games = useGames();
  const [params, setParams] = useSearchParams();
  const [rooms, setRooms] = useState<RoomListItem[] | null>(null);
  const [current, setCurrent] = useState<RoomSnapshot | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [createOpen, setCreateOpen] = useState(params.has("oyun"));
  const [joinOpen, setJoinOpen] = useState(false);

  useSocketEvent("lobby:rooms", setRooms);
  /** Rooms closed to this account, so a sync reply that was already on its way cannot bring one back. */
  const gone = useRef(new Set<string>());
  useSocketEvent("room:closed", ({ roomId }) => {
    gone.current.add(roomId);
    setCurrent((room) => (room?.id === roomId ? null : room));
  });

  useEffect(() => {
    if (status !== "connected") return;
    let active = true;
    gone.current.clear();
    emitAck(socket, "lobby:subscribe", {})
      .then((list) => {
        if (active) {
          setRooms(list);
          setListError(null);
        }
      })
      .catch((e: unknown) => active && setListError(describeError(e)));
    emitAck(socket, "room:sync", {})
      .then((snapshot) => active && setCurrent(snapshot && !gone.current.has(snapshot.id) ? snapshot : null))
      .catch(() => undefined);
    return () => {
      active = false;
      emitAck(socket, "lobby:unsubscribe", {}).catch(() => undefined);
    };
  }, [socket, status]);

  const categories = [...new Set((games.data ?? []).filter((g) => !g.testOnly).map((g) => g.category))];
  const visible = (rooms ?? []).filter((room) => {
    if (filter === "all") return true;
    return findGame(games.data, room.gameId)?.category === filter;
  });
  const closeCreate = () => {
    setCreateOpen(false);
    if (params.has("oyun")) setParams({}, { replace: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Lobi</h1>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setJoinOpen(true)} disabled={Boolean(current)}>
            Kodla katıl
          </Button>
          <Button onClick={() => setCreateOpen(true)} disabled={Boolean(current)}>
            Masa kur
          </Button>
        </div>
      </div>

      {current ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-table px-5 py-4">
          <div className="min-w-0">
            <p className="text-sm text-secondary">Şu an bir masadasın</p>
            <p className="truncate text-lg font-semibold" data-testid="current-room">
              {current.name}
            </p>
          </div>
          <Link to={`/oda/${current.code}`} className={buttonVariants({ size: "md" })}>
            Masaya dön
          </Link>
        </div>
      ) : null}

      <section aria-labelledby="acik-masalar" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="acik-masalar" className="text-xl">
            Açık masalar
          </h2>
          {categories.length > 1 ? (
            <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
              <legend className="sr-only">Tür filtresi</legend>
              {(["all", ...categories] as Filter[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    "h-9 rounded-md px-3 text-sm font-medium",
                    filter === value
                      ? "bg-accent text-canvas"
                      : "bg-surface text-secondary hover:bg-table hover:text-fg",
                  )}
                >
                  {value === "all" ? "Tümü" : CATEGORY_LABEL[value]}
                </button>
              ))}
            </fieldset>
          ) : null}
        </div>
        {listError ? <Notice tone="error">{listError}</Notice> : null}
        {rooms === null && !listError ? (
          <div className="flex flex-col gap-3" aria-busy="true" role="status">
            <span className="sr-only">Masalar yükleniyor</span>
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : null}
        {rooms && visible.length === 0 ? (
          <EmptyState
            art={<EmptyTableArt className="w-full" />}
            title={rooms.length === 0 ? "Şu an açık masa yok" : "Bu türde açık masa yok"}
            action={
              rooms.length === 0 ? (
                <Button onClick={() => setCreateOpen(true)} disabled={Boolean(current)}>
                  Masa aç
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setFilter("all")}>
                  Tümünü göster
                </Button>
              )
            }
          >
            {rooms.length === 0
              ? "Masa kur, arkadaşların kodla ya da buradan katılsın."
              : "Başka bir türü seç ya da kendi masanı kur."}
          </EmptyState>
        ) : null}
        {visible.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line" aria-live="polite">
            {visible.map((room) => (
              <RoomRow key={room.id} room={room} game={findGame(games.data, room.gameId)} disabled={Boolean(current)} />
            ))}
          </ul>
        ) : null}
      </section>

      <Dialog variant="sheet" open={createOpen} onClose={closeCreate} title="Masa kur">
        <CreateRoom games={games.data} disabled={Boolean(current)} />
      </Dialog>
      <Dialog
        variant="sheet"
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title="Kodla katıl"
        description={`Arkadaşının paylaştığı ${ROOM_CODE_LENGTH} karakterlik kodu gir.`}
      >
        <JoinByCode disabled={Boolean(current)} />
      </Dialog>
    </div>
  );
}

function RoomRow({ room, game, disabled }: { room: RoomListItem; game: GameListItem | undefined; disabled: boolean }) {
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = room.memberCount >= room.capacity;

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const joined = await emitAck(socket, "room:join", { code: room.code });
      void navigate(`/oda/${joined.code}`);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="lobby-room">
      <div className="w-20 shrink-0 rounded-md bg-surface p-1 sm:w-24">
        {hasGameArt(room.gameId) ? <GameArt id={room.gameId} className="w-full" /> : <div className="aspect-4/3" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-fg" title={room.name}>
          {room.name}
        </p>
        <p className="truncate text-sm text-muted" title={`${game?.name ?? room.gameId} · ${room.ownerName}`}>
          {game?.name ?? room.gameId} · {room.ownerName}
        </p>
        <p className="mt-0.5 flex items-center gap-3 text-sm text-secondary">
          <span className="flex items-center gap-2 tabular-nums">
            <span aria-hidden="true" className="flex gap-0.5">
              {Array.from({ length: room.capacity }, (_, i) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length decorative dots
                  key={i}
                  className={cn("size-2 rounded-full", i < room.memberCount ? "bg-accent" : "border border-edge")}
                />
              ))}
            </span>
            <span>
              {room.memberCount}/{room.capacity}
              <span className="sr-only"> oyuncu</span>
            </span>
          </span>
          {room.status === "IN_GAME" ? (
            <StatusLabel tone="warning" className="text-xs">
              Oyunda
            </StatusLabel>
          ) : null}
        </p>
      </div>
      <Button
        size="md"
        variant="secondary"
        onClick={join}
        busy={busy}
        disabled={disabled || full || room.status !== "WAITING"}
      >
        {full ? "Dolu" : "Katıl"}
      </Button>
      {error ? (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function JoinByCode({ disabled }: { disabled: boolean }) {
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = RoomCodeSchema.safeParse(code);
    if (!parsed.success) {
      setError(`Oda kodu ${ROOM_CODE_LENGTH} karakterdir (harf ve rakam).`);
      return;
    }
    setBusy(true);
    try {
      const joined = await emitAck(socket, "room:join", { code: parsed.data });
      void navigate(`/oda/${joined.code}`);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field
        label="Oda kodu"
        name="code"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={ROOM_CODE_LENGTH}
        className="tabular-nums tracking-[0.3em] uppercase"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ""))}
        error={error}
        placeholder="ABC234"
      />
      <Button type="submit" size="lg" busy={busy} disabled={disabled}>
        Masaya otur
      </Button>
    </form>
  );
}

function CreateRoom({ games, disabled }: { games: GameListItem[] | undefined; disabled: boolean }) {
  const { socket } = useSocket();
  const me = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [gameId, setGameId] = useState(params.get("oyun") ?? "");
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<RoomVisibility>("PUBLIC");
  const [capacity, setCapacity] = useState(4);
  const [gameConfig, setGameConfig] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const game = findGame(games, gameId) ?? games?.[0];
  useEffect(() => {
    if (game) {
      const allowed = allowedCapacities(game);
      setCapacity((c) => (allowed.includes(c) ? c : (allowed[allowed.length - 1] ?? game.maxPlayers)));
    }
  }, [game]);
  // Options belong to one game: start from the server defaults whenever the game changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the selected game id changes
  useEffect(() => {
    setGameConfig({});
  }, [game?.id]);
  const Options = game ? optionsFor(game.id) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!game) return;
    setError(null);
    setBusy(true);
    try {
      const room = await emitAck(socket, "room:create", {
        name: name.trim() || `${me.data?.displayName ?? "Yeni"} masası`.slice(0, 32),
        gameId: game.id,
        visibility,
        capacity,
        gameConfig,
      });
      void navigate(`/oda/${room.code}`);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <SelectField
        label="Oyun"
        value={game?.id ?? ""}
        onChange={(e) => setGameId(e.target.value)}
        hint={game && !game.available ? "Bu oyun henüz başlatılamaz; masayı kurup oyuncu toplayabilirsin." : undefined}
      >
        {games?.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
            {g.available ? "" : " (yakında)"}
          </option>
        ))}
      </SelectField>
      <Field
        label="Masa adı"
        name="roomName"
        maxLength={32}
        placeholder={`${me.data?.displayName ?? ""} masası`}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-medium">Görünürlük</legend>
        <Radio
          name="visibility"
          value="PUBLIC"
          checked={visibility === "PUBLIC"}
          onChange={() => setVisibility("PUBLIC")}
          label="Herkese açık"
          help="Lobide listelenir."
        />
        <Radio
          name="visibility"
          value="PRIVATE"
          checked={visibility === "PRIVATE"}
          onChange={() => setVisibility("PRIVATE")}
          label="Özel"
          help="Yalnızca kodu bilenler katılabilir."
        />
      </fieldset>
      {game && game.minPlayers !== game.maxPlayers ? (
        <SelectField label="Oyuncu sayısı" value={capacity} onChange={(e) => setCapacity(Number(e.target.value))}>
          {allowedCapacities(game).map((n) => (
            <option key={n} value={n}>
              {n} oyuncu
            </option>
          ))}
        </SelectField>
      ) : game ? (
        <p className="text-sm text-muted">{playerRange(game.minPlayers, game.maxPlayers)}</p>
      ) : null}
      {game && Options ? (
        <BoardBoundary key={game.id}>
          <Suspense fallback={null}>
            <Options
              gameId={game.id}
              capacity={capacity}
              value={gameConfig}
              onChange={setGameConfig}
              disabled={disabled || busy}
            />
          </Suspense>
        </BoardBoundary>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" size="lg" busy={busy} disabled={disabled || !game}>
        Masayı kur
      </Button>
    </form>
  );
}
