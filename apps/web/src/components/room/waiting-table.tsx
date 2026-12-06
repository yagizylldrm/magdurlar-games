import type { GameListItem, RoomMemberView, RoomSnapshot } from "@magdurlar/shared";
import { cn } from "@/lib/cn.ts";
import { Avatar } from "../ui/avatar.tsx";
import { CheckIcon, CrownIcon } from "../ui/icons.tsx";
import { StatusLabel } from "../ui/status.tsx";

/** Seats that play as partners (opposite seats) in a game that is always played in teams. */
export function teamOfSeat(game: GameListItem | undefined, seat: number): number | null {
  return game?.id === "esli-batak" ? seat % 2 : null;
}

/** Team 1 draws a square, team 2 a diamond: the pair is recognisable without colour. */
function TeamMark({ team }: { team: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-secondary">
      <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
        {team === 0 ? (
          <rect x="1.500" y="1.500" width="9" height="9" rx="1.500" className="fill-accent" />
        ) : (
          <path d="M6 1 11 6 6 11 1 6Z" className="fill-none stroke-accent" strokeWidth="1.800" />
        )}
      </svg>
      Takım {team + 1}
    </span>
  );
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
            aria-label="Oda sahibi"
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
      <p className="max-w-full truncate text-sm font-semibold text-fg">
        {member.displayName}
        {isSelf ? <span className="font-normal text-muted"> (sen)</span> : null}
      </p>
      <p className="hidden max-w-full truncate text-xs text-muted sm:block">@{member.username}</p>
      {member.online ? (
        member.ready ? (
          <StatusLabel tone="success" className="text-xs">
            Hazır
          </StatusLabel>
        ) : (
          <span className="text-xs text-secondary">Bekliyor</span>
        )
      ) : (
        <StatusLabel tone="danger" className="text-xs">
          <span className="sr-only sm:not-sr-only">bağlantı koptu</span>
          <span className="sm:hidden" aria-hidden="true">
            koptu
          </span>
        </StatusLabel>
      )}
      {team !== null ? <TeamMark team={team} /> : null}
    </div>
  );
}

function EmptySeat() {
  return (
    <div className="flex w-24 flex-col items-center gap-1 text-center sm:w-32" data-testid="empty-seat">
      <span
        aria-hidden="true"
        className="grid size-14 place-items-center rounded-lg border-2 border-dashed border-edge text-muted sm:size-16"
      >
        +
      </span>
      <p className="text-sm text-muted">Boş koltuk</p>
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
        team={teamOfSeat(game, seat)}
      />
    ) : (
      <EmptySeat />
    );
  };
  const order = Array.from({ length: n }, (_, k) => (mySeat + k) % n);

  const centre = (
    <div className="flex flex-col items-center gap-0.5 text-center">
      <p className="max-w-40 truncate text-xs text-muted">{game?.name ?? room.gameId}</p>
      <p className="tabular-nums text-3xl font-black tracking-tight">
        {room.members.length}/{room.capacity}
      </p>
      <p className="text-xs text-secondary">oyuncu</p>
    </div>
  );

  if (n <= 2) {
    const [me, other] = order;
    return (
      <section aria-label={heading} className="mx-auto flex w-full max-w-md flex-col items-center gap-3 py-2">
        {other !== undefined ? seatNode(other) : null}
        <div className="grid w-full place-items-center rounded-full bg-table py-4">{centre}</div>
        {me !== undefined ? seatNode(me) : null}
      </section>
    );
  }

  return (
    <section aria-label={heading} className="relative mx-auto mb-4 aspect-5/6 w-full max-w-2xl sm:aspect-7/5">
      <div className="absolute inset-x-[15%] inset-y-[18%] grid place-items-center rounded-[50%] bg-table sm:inset-x-[18%]">
        {centre}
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

/** Slim seat row kept under a running game: same test attributes, one line per player. */
export function SeatStrip({
  room,
  game,
  myId,
}: {
  room: RoomSnapshot;
  game: GameListItem | undefined;
  myId: string | undefined;
}) {
  return (
    <ul aria-label="Oyuncular" className="flex flex-wrap gap-x-5 gap-y-2">
      {[...room.members]
        .sort((a, b) => a.seat - b.seat)
        .map((m) => {
          const team = teamOfSeat(game, m.seat);
          return (
            <li
              key={m.userId}
              className="flex min-w-0 items-center gap-2"
              data-testid="seat"
              data-user={m.username}
              data-ready={m.ready}
              data-online={m.online}
              data-seat={m.seat}
            >
              <Avatar name={m.displayName} size="sm" className={cn(!m.online && "opacity-60")} />
              <span className="min-w-0">
                <span className="block max-w-32 truncate text-sm font-medium">
                  {m.displayName}
                  {m.userId === myId ? <span className="font-normal text-muted"> (sen)</span> : null}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  {m.online ? "çevrim içi" : "bağlantı koptu"}
                  {team !== null ? <TeamMark team={team} /> : null}
                </span>
              </span>
            </li>
          );
        })}
    </ul>
  );
}
