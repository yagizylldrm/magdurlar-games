import {
  allowedCapacities,
  type GameListItem,
  ROOM_CODE_LENGTH,
  RoomCodeSchema,
  type RoomListItem,
  type RoomSnapshot,
  type RoomVisibility,
} from "@magdurlar/shared";
import { Users } from "lucide-react";
import { type FormEvent, Suspense, useEffect, useId, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, inputClass } from "@/components/ui/field.tsx";
import { Notice } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { BoardBoundary } from "@/games/common/board-boundary.tsx";
import { optionsFor } from "@/games/options.ts";
import { useMe } from "@/lib/auth.ts";
import { describeError } from "@/lib/errors.ts";
import { findGame, playerRange, useGames } from "@/lib/games.ts";
import { usePageTitle } from "@/lib/page-title.ts";
import { emitAck, useSocket, useSocketEvent } from "@/lib/socket.tsx";

export function LobbyPage() {
  usePageTitle("Lobi");
  const { socket, status } = useSocket();
  const games = useGames();
  const [rooms, setRooms] = useState<RoomListItem[] | null>(null);
  const [current, setCurrent] = useState<RoomSnapshot | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  useSocketEvent("lobby:rooms", setRooms);

  useEffect(() => {
    if (status !== "connected") return;
    let active = true;
    emitAck(socket, "lobby:subscribe", {})
      .then((list) => {
        if (active) {
          setRooms(list);
          setListError(null);
        }
      })
      .catch((e: unknown) => active && setListError(describeError(e)));
    emitAck(socket, "room:sync", {})
      .then((snapshot) => active && setCurrent(snapshot))
      .catch(() => undefined);
    return () => {
      active = false;
      emitAck(socket, "lobby:unsubscribe", {}).catch(() => undefined);
    };
  }, [socket, status]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl text-cream-50">Lobi</h1>
        <p className="text-cream-300">Açık masalara katıl, kodla özel bir masaya otur ya da kendi masanı kur.</p>
      </div>
      {current ? (
        <Notice className="flex flex-wrap items-center justify-between gap-3">
          <span>
            Şu an <strong className="text-cream-50">{current.name}</strong> masasındasın.
          </span>
          <Link to={`/oda/${current.code}`} className="font-medium text-brass-300 underline underline-offset-4">
            Masaya dön
          </Link>
        </Notice>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Panel aria-labelledby="acik-masalar">
          <PanelTitle id="acik-masalar">Açık masalar</PanelTitle>
          <div className="mt-4">
            {listError ? <Notice tone="error">{listError}</Notice> : null}
            {rooms === null && !listError ? <p className="text-cream-500">Masalar yükleniyor…</p> : null}
            {rooms && rooms.length === 0 ? (
              <p className="rounded-md border border-dashed border-line px-4 py-8 text-center text-cream-500">
                Şu an açık masa yok. İlk masayı sen kur.
              </p>
            ) : null}
            {rooms && rooms.length > 0 ? (
              <ul className="divide-y divide-line" aria-live="polite">
                {rooms.map((room) => (
                  <RoomRow
                    key={room.id}
                    room={room}
                    game={findGame(games.data, room.gameId)}
                    disabled={Boolean(current)}
                  />
                ))}
              </ul>
            ) : null}
          </div>
        </Panel>
        <div className="flex flex-col gap-6">
          <JoinByCode disabled={Boolean(current)} />
          <CreateRoom games={games.data} disabled={Boolean(current)} />
        </div>
      </div>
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
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-cream-50">{room.name}</p>
        <p className="text-sm text-cream-500">
          {game?.name ?? room.gameId} · {room.ownerName}
        </p>
      </div>
      <span className="flex items-center gap-1.5 text-sm text-cream-300">
        <Users className="size-4" aria-hidden="true" />
        <span>
          {room.memberCount}/{room.capacity}
          <span className="sr-only"> oyuncu</span>
        </span>
      </span>
      {room.status === "IN_GAME" ? <Badge tone="brass">Oyunda</Badge> : null}
      <Button
        size="sm"
        variant="secondary"
        onClick={join}
        busy={busy}
        disabled={disabled || full || room.status !== "WAITING"}
      >
        {full ? "Dolu" : "Katıl"}
      </Button>
      {error ? (
        <p role="alert" className="w-full text-sm text-danger-300">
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
    <Panel aria-labelledby="kodla-katil">
      <PanelTitle id="kodla-katil">Kodla katıl</PanelTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3" noValidate>
        <Field
          label="Oda kodu"
          name="code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={ROOM_CODE_LENGTH}
          className="font-mono tracking-[0.3em] uppercase"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ""))}
          error={error}
          placeholder="ABC234"
        />
        <Button type="submit" variant="secondary" busy={busy} disabled={disabled}>
          Masaya otur
        </Button>
      </form>
    </Panel>
  );
}

function CreateRoom({ games, disabled }: { games: GameListItem[] | undefined; disabled: boolean }) {
  const { socket } = useSocket();
  const me = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ids = { game: useId(), visibility: useId(), capacity: useId() };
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
    <Panel aria-labelledby="masa-kur">
      <PanelTitle id="masa-kur">Masa kur</PanelTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.game} className="text-sm font-medium">
            Oyun
          </label>
          <select
            id={ids.game}
            className={inputClass}
            value={game?.id ?? ""}
            onChange={(e) => setGameId(e.target.value)}
          >
            {games?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.available ? "" : " (yakında)"}
              </option>
            ))}
          </select>
          {game && !game.available ? (
            <p className="text-xs text-cream-500">Bu oyun henüz başlatılamaz; masayı kurup oyuncu toplayabilirsin.</p>
          ) : null}
        </div>
        <Field
          label="Masa adı"
          name="roomName"
          maxLength={32}
          placeholder={`${me.data?.displayName ?? ""} masası`}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium" id={ids.visibility}>
            Görünürlük
          </legend>
          {(
            [
              ["PUBLIC", "Herkese açık", "Lobide listelenir."],
              ["PRIVATE", "Özel", "Yalnızca kodu bilenler katılabilir."],
            ] as const
          ).map(([value, label, help]) => (
            <label key={value} className="flex items-start gap-2.5 text-sm">
              <input
                type="radio"
                name="visibility"
                value={value}
                checked={visibility === value}
                onChange={() => setVisibility(value)}
                className="mt-1 accent-brass-400"
              />
              <span>
                <span className="text-cream-50">{label}</span>
                <span className="block text-xs text-cream-500">{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {game && game.minPlayers !== game.maxPlayers ? (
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
              {allowedCapacities(game).map((n) => (
                <option key={n} value={n}>
                  {n} oyuncu
                </option>
              ))}
            </select>
          </div>
        ) : game ? (
          <p className="text-sm text-cream-500">{playerRange(game.minPlayers, game.maxPlayers)}</p>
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
        <Button type="submit" busy={busy} disabled={disabled || !game}>
          Masayı kur
        </Button>
      </form>
    </Panel>
  );
}
