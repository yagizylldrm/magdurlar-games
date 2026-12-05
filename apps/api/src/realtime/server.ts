import type { ClientToServerEvents, ServerToClientEvents } from "@magdurlar/shared";
import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";
import type { Env } from "../env.ts";
import { isAllowedSocketOrigin } from "./origin.ts";

export interface SocketData {
  userId: string;
  sessionId: string;
}

export type IoServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export interface Realtime {
  io: IoServer;
  close(): Promise<void>;
}

export function createRealtime({ app, env }: { app: FastifyInstance; env: Env }): Realtime {
  const io: IoServer = new Server(app.server, {
    path: "/socket.io/",
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    cors: undefined,
    allowRequest: (req, callback) => {
      callback(null, isAllowedSocketOrigin(req.headers, env.PUBLIC_ORIGIN));
    },
  });

  return {
    io,
    async close() {
      io.disconnectSockets(true);
      // io.close() also closes the shared HTTP server; Fastify closes it afterwards and tolerates that.
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
