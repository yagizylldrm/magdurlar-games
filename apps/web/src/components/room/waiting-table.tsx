import type { GameListItem, RoomMemberView, RoomSnapshot } from "@magdurlar/shared";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { gameName } from "@/lib/games.ts";
import { TeamMark } from "../game/team-mark.tsx";
import { Avatar } from "../ui/avatar.tsx";
import { CheckIcon, CrownIcon } from "../ui/icons.tsx";
import { StatusLabel } from "../ui/status.tsx";

/** What the table looks like: decoration only, chosen from the game id. Seats, teams and readiness come from the room. */
type TableKind = "cards" | "square" | "backgammon" | "tiles" | "plain";
export function tableKind(gameId: string): TableKind {
  if (["pisti", "ihaleli-batak", "esli-batak"].includes(gameId)) return "cards";
  if (gameId === "satranc" || gameId === "dama") return "square";
  if (gameId === "tavla") return "backgammon";
  if (gameId === "okey" || gameId === "okey-101") return "tiles";
  return "plain";
}

const DECOR = "pointer-events-none absolute inset-0";

/** Framed oval felt with a deck and a few cards lying about. */
function CardsSurface() {
  return (
    <div aria-hidden="true" className="absolute inset-0 rounded-[50%] border-4 border-line bg-table">
      <div className="absolute inset-2 rounded-[50%] border border-edge/60" />
      <svg
        aria-hidden="true"
        viewBox="0 0 100 60"
        className={cn(DECOR, "size-full")}
        preserveAspectRatio="xMidYMid meet"
        focusable="false"
      >
        <g transform="translate(15 22) rotate(-12)">
          <rect width="9" height="13" rx="1.200" className="fill-surface stroke-accent-dim" strokeWidth="0.500" />
          <rect
            x="1.200"
            y="1.200"
            width="6.600"
            height="10.600"
            rx="0.600"
            className="fill-none stroke-accent-dim"
            strokeWidth="0.300"
          />
        </g>
        <g transform="translate(17 21.500) rotate(-6)">
          <rect width="9" height="13" rx="1.200" className="fill-surface stroke-accent-dim" strokeWidth="0.500" />
          <path d="M4.500 3.500 6.800 6.500 4.500 9.500 2.200 6.500Z" className="fill-accent-dim" />
        </g>
        <g transform="translate(76 25) rotate(10)">
          <rect width="9" height="13" rx="1.200" className="fill-paper stroke-paper-edge" strokeWidth="0.400" />
          <path d="M4.500 3.500 6.800 6.500 4.500 9.500 2.200 6.500Z" className="fill-ink-soft" />
        </g>
      </svg>
    </div>
  );
}

/** Eight-by-eight board seen from above (chess and draughts). */
function SquareSurface() {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 rounded-lg border-4 border-line"
      style={{
        background: "repeating-conic-gradient(var(--color-paper-dim) 0 25%, var(--color-table) 0 50%) 0 0 / 25% 25%",
        opacity: 0.55,
      }}
    />
  );
}

/** Backgammon board: two halves of six points each around a centre bar. */
function BackgammonSurface() {
  const point = (i: number) => (i < 6 ? 2 + i * 9 : 64 + (i - 6) * 9);
  return (
    <svg viewBox="0 0 120 80" aria-hidden="true" focusable="false" className="absolute inset-0 size-full">
      <rect x="0.500" y="0.500" width="119" height="79" rx="4" className="fill-table stroke-line" strokeWidth="1" />
      <rect x="56" y="1" width="8" height="78" className="fill-surface" />
      {Array.from({ length: 12 }, (_, i) => (
        <g key={point(i)}>
          <path
            d={`M${point(i)} 2h9l-4.500 32Z`}
            className={i % 2 === 0 ? "fill-edge" : "fill-paper-dim"}
            opacity="0.7"
          />
          <path
            d={`M${point(i)} 78h9l-4.500 -32Z`}
            className={i % 2 === 0 ? "fill-paper-dim" : "fill-edge"}
            opacity="0.7"
          />
        </g>
      ))}
    </svg>
  );
}

/** Four-player tile table: a rack on every side and a few tiles in the middle. */
function TilesSurface() {
  const rack = "absolute rounded-sm border border-paper-edge/70 bg-paper-dim/25";
  const row = "repeating-linear-gradient(90deg, var(--color-paper) 0 9px, transparent 9px 12px)";
  const col = "repeating-linear-gradient(180deg, var(--color-paper) 0 9px, transparent 9px 12px)";
  return (
    <div aria-hidden="true" className="absolute inset-0 rounded-3xl border-4 border-line bg-table">
      <div className={cn(rack, "inset-x-[22%] top-2 h-3")} style={{ backgroundImage: row }} />
      <div className={cn(rack, "inset-x-[22%] bottom-2 h-3")} style={{ backgroundImage: row }} />
      <div className={cn(rack, "inset-y-[22%] left-2 w-3")} style={{ backgroundImage: col }} />
      <div className={cn(rack, "inset-y-[22%] right-2 w-3")} style={{ backgroundImage: col }} />
      <svg
        aria-hidden="true"
        viewBox="0 0 100 60"
        className={cn(DECOR, "size-full")}
        preserveAspectRatio="xMidYMid meet"
        focusable="false"
      >
        {[0, 1, 2].map((i) => (
          <rect
            key={i}
            x={72 + i * 4}
            y={40 - i * 1.5}
            width="6"
            height="8.500"
            rx="1"
            className="fill-paper stroke-paper-edge"
            strokeWidth="0.300"
            transform={`rotate(${-8 + i * 8} 75 44)`}
          />
        ))}
      </svg>
    </div>
  );
}

function TableSurface({ kind }: { kind: TableKind }) {
  switch (kind) {
    case "cards":
      return <CardsSurface />;
    case "square":
      return <SquareSurface />;
    case "backgammon":
      return <BackgammonSurface />;
    case "tiles":
      return <TilesSurface />;
    default:
      return <div aria-hidden="true" className="absolute inset-0 rounded-[50%] bg-table" />;
  }
}

export function SeatChip({
  member,
  isOwner,
  isSelf,
  team,
}: {
  member: RoomMemberView;
  isOwner: boolean;
  isSelf: boolean;
  team: number | null;
}) {
  const t = useT().room.seat;
  return (
    <div
      className="flex w-24 flex-col items-center gap-1 text-center sm:w-32"
      data-testid="seat"
      data-user={member.username}
      data-ready={member.ready}
      data-online={member.online}
      data-seat={member.seat}
    >
      <div className="relative">
        <Avatar
          name={member.displayName}
          size="lg"
          className={cn(
            "size-14 sm:size-16",
            !member.online && "opacity-60",
            isSelf && "ring-2 ring-accent ring-offset-2 ring-offset-table",
          )}
        />
        {isOwner ? (
          <span
            role="img"
            aria-label={t.owner}
            className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-accent text-canvas"
          >
            <CrownIcon className="size-3.5" />
          </span>
        ) : null}
        {member.ready ? (
          <span
            aria-hidden="true"
            className="absolute -right-1.5 -bottom-1.5 grid size-6 place-items-center rounded-full bg-success text-canvas"
          >
            <CheckIcon className="size-3.5" strokeWidth={3} />
          </span>
        ) : null}
      </div>
      <p className="max-w-full truncate text-sm font-semibold text-fg" title={member.displayName}>
        {member.displayName}
        {isSelf ? <span className="font-normal text-muted"> {t.you}</span> : null}
      </p>
      <p className="hidden max-w-full truncate text-xs text-muted sm:block">@{member.username}</p>
      {member.online ? (
        member.ready ? (
          <StatusLabel tone="success" className="text-xs">
            {t.ready}
          </StatusLabel>
        ) : (
          <span className="text-xs text-secondary">{t.waiting}</span>
        )
      ) : (
        <StatusLabel tone="danger" className="text-xs">
          <span className="sr-only sm:not-sr-only">{t.offline}</span>
          <span className="sm:hidden" aria-hidden="true">
            {t.offlineShort}
          </span>
        </StatusLabel>
      )}
      {team !== null ? <TeamMark team={team} /> : null}
    </div>
  );
}

function EmptySeat() {
  const t = useT().room.seat;
  return (
    <div className="flex w-24 flex-col items-center gap-1 text-center sm:w-32" data-testid="empty-seat">
      <span
        aria-hidden="true"
        className="grid size-14 place-items-center rounded-lg border-2 border-dashed border-edge text-muted sm:size-16"
      >
        +
      </span>
      <p className="text-sm text-muted">{t.empty}</p>
    </div>
  );
}

/**
 * The waiting room as a table seen from above. Seats follow the real seat numbers; the viewer sits at the bottom
 * and the others follow clockwise. Two-player rooms stack the seats around a table strip.
 */
export function WaitingTable({
  room,
  game,
  myId,
  heading,
}: {
  room: RoomSnapshot;
  game: GameListItem | undefined;
  myId: string | undefined;
  heading: string;
}) {
  const m = useT();
  const bySeat = new Map(room.members.map((m) => [m.seat, m]));
  const mySeat = room.members.find((m) => m.userId === myId)?.seat ?? 0;
  const n = room.capacity;
  const seatNode = (seat: number) => {
    const member = bySeat.get(seat);
    return member ? (
      <SeatChip
        member={member}
        isOwner={member.userId === room.ownerId}
        isSelf={member.userId === myId}
        team={room.teams?.[seat] ?? null}
      />
    ) : (
      <EmptySeat />
    );
  };
  const order = Array.from({ length: n }, (_, k) => (mySeat + k) % n);

  const centre = (
    <div className="flex flex-col items-center gap-0.5 text-center">
      <p className="max-w-40 truncate text-xs text-muted">{game ? gameName(m, game) : room.gameId}</p>
      <p className="tabular-nums text-3xl font-black tracking-tight">
        {room.members.length}/{room.capacity}
      </p>
      <p className="text-xs text-secondary">{m.room.players}</p>
    </div>
  );

  const kind = tableKind(room.gameId);
  const centreBox = (
    <div
      className={cn(
        "relative grid place-items-center",
        kind === "square" || kind === "backgammon" ? "m-auto rounded-lg bg-canvas/85 px-4 py-2" : "",
      )}
    >
      {centre}
    </div>
  );

  if (n <= 2) {
    const [me, other] = order;
    const shape =
      kind === "square"
        ? "aspect-square w-44 sm:w-56"
        : kind === "backgammon"
          ? "aspect-3/2 w-60 sm:w-80"
          : "w-full max-w-xs rounded-[50%] py-8 sm:py-10";
    return (
      <section aria-label={heading} className="mx-auto flex w-full max-w-md flex-col items-center gap-3 py-2">
        {other !== undefined ? seatNode(other) : null}
        <div className={cn("relative grid place-items-center", shape)}>
          <TableSurface kind={kind} />
          {centreBox}
        </div>
        {me !== undefined ? seatNode(me) : null}
      </section>
    );
  }

  return (
    <section aria-label={heading} className="relative mx-auto mb-4 aspect-5/6 w-full max-w-2xl sm:aspect-7/6">
      <div className="absolute inset-x-[27%] inset-y-[27%] grid place-items-center sm:inset-x-[25%] sm:inset-y-[29%]">
        <TableSurface kind={kind} />
        {centreBox}
      </div>
      {order.map((seat, k) => {
        const theta = Math.PI / 2 + (k * 2 * Math.PI) / n;
        const left = 50 + 36 * Math.cos(theta);
        const top = 50 + 35 * Math.sin(theta);
        return (
          <div
            key={seat}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${left}%`, top: `${top}%` }}
          >
            {seatNode(seat)}
          </div>
        );
      })}
    </section>
  );
}
