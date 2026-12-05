import { EmptyPayloadSchema, GameActionEnvelopeSchema } from "@magdurlar/shared";
import type { EventBinder } from "../realtime/events.ts";
import type { Realtime } from "../realtime/server.ts";
import type { GameService } from "./game-service.ts";

export function attachGameHandlers(deps: { realtime: Realtime; bind: EventBinder; games: GameService }): void {
  deps.realtime.onConnection((socket) => {
    const userId = socket.data.userId;
    deps.bind(socket, "game:action", GameActionEnvelopeSchema, (input) =>
      deps.games.handleAction(userId, socket.data.sessionId, input),
    );
    deps.bind(socket, "game:sync", EmptyPayloadSchema, () => deps.games.sync(userId), { privateReply: true });
  });
}
