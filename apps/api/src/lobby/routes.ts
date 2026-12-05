import type { GameListItem, RoomListItem } from "@magdurlar/shared";
import type { FastifyInstance } from "fastify";
import type { SessionResolver } from "../auth/session.ts";
import type { GameLauncher } from "../games/launcher.ts";
import type { RoomService } from "./room-service.ts";

export function registerLobbyRoutes(
  app: FastifyInstance,
  deps: { sessions: SessionResolver; rooms: RoomService; games: GameLauncher },
): void {
  app.get("/api/games", async (): Promise<{ games: GameListItem[] }> => ({ games: deps.games.listGames() }));

  app.get(
    "/api/rooms",
    { preHandler: [deps.sessions.requireSession] },
    async (): Promise<{ rooms: RoomListItem[] }> => ({ rooms: await deps.rooms.listPublic() }),
  );
}
