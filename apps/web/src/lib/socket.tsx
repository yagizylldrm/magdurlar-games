import type { Ack, AckFn, ClientToServerEvents, ServerToClientEvents } from "@magdurlar/shared";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { io, type Socket } from "socket.io-client";
import { ME_KEY } from "./auth.ts";
import { AppError } from "./errors.ts";

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "offline";

type ClientEvent = keyof ClientToServerEvents;
type PayloadOf<E extends ClientEvent> = Parameters<ClientToServerEvents[E]>[0];
type AckOf<E extends ClientEvent> = Parameters<ClientToServerEvents[E]>[1] extends AckFn<infer T> ? T : never;

interface SocketContextValue {
  socket: AppSocket;
  status: ConnectionStatus;
  reconnect(): void;
}

const SocketContext = createContext<SocketContextValue | null>(null);

/** One Socket.IO connection for the signed-in part of the app (same origin, cookie auth). */
export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket] = useState<AppSocket>(() => io({ autoConnect: false, reconnectionDelayMax: 5_000 }));
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let retried = false;
    const onConnect = () => {
      retried = false;
      setStatus("connected");
    };
    const onDisconnect = (reason: Socket.DisconnectReason) => {
      if (reason === "io client disconnect") return;
      if (reason === "io server disconnect") {
        // The server ended the connection (e.g. the session ended): re-check who we are.
        setStatus("offline");
        void queryClient.invalidateQueries({ queryKey: ME_KEY });
        return;
      }
      setStatus("reconnecting");
    };
    const onConnectError = (error: Error) => {
      setStatus("reconnecting");
      if (error.message === "UNAUTHENTICATED") {
        socket.disconnect();
        setStatus("offline");
        void queryClient.invalidateQueries({ queryKey: ME_KEY }).then(() => {
          // A password change swaps the cookie: the refusal may be for the old one. Try once more.
          if (!mounted.current || retried || !queryClient.getQueryData(ME_KEY)) return;
          retried = true;
          socket.connect();
        });
      }
    };
    const onSessionEnded = ({ reason }: { reason: "signed_out" | "expired" }) => {
      // Drop every cached query so nothing from this account survives into the next sign-in.
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
      void navigate(`/giris?neden=${reason === "expired" ? "sure" : "cikis"}`, { replace: true });
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("session:ended", onSessionEnded);
    socket.connect();
    return () => {
      mounted.current = false;
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("session:ended", onSessionEnded);
      socket.disconnect();
    };
  }, [socket, queryClient, navigate]);

  const value: SocketContextValue = {
    socket,
    status,
    reconnect: () => {
      // A late request callback must not reopen the connection after the signed-in area is gone.
      if (!mounted.current) return;
      setStatus("connecting");
      socket.connect();
    },
  };
  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket(): SocketContextValue {
  const value = useContext(SocketContext);
  if (!value) throw new Error("useSocket must be used inside <SocketProvider>");
  return value;
}

/** Emit a client event and resolve with the acknowledged data, or reject with an AppError. */
export function emitAck<E extends ClientEvent>(
  socket: AppSocket,
  event: E,
  payload: PayloadOf<E>,
  timeoutMs = 10_000,
): Promise<AckOf<E>> {
  if (!socket.connected) {
    // Socket.IO would buffer the command and flush it after reconnecting, before the UI has resynced.
    return Promise.reject(new AppError("INTERNAL", "Sunucuya bağlı değilsiniz. Bağlantı kurulunca tekrar deneyin."));
  }
  return new Promise((resolve, reject) => {
    // socket.io's timeout() typing does not compose with generic event maps; the shape is fixed by ClientToServerEvents.
    const emitter = socket.timeout(timeoutMs) as unknown as {
      emit(event: E, payload: PayloadOf<E>, callback: (error: Error | null, response: Ack<AckOf<E>>) => void): void;
    };
    const buffered = socket.sendBuffer.length;
    emitter.emit(event, payload, (error, response) => {
      if (error) {
        reject(new AppError("INTERNAL", "Sunucu yanıt vermedi. Bağlantınızı kontrol edin."));
      } else if (response.ok) {
        resolve(response.data);
      } else {
        reject(new AppError(response.error.code, response.error.message, 0, response.error.details));
      }
    });
    // Socket.IO buffers instead of sending when the heartbeat has expired; such a packet would be
    // flushed after a reconnect, before the UI resyncs. Drop it and fail now instead.
    if (socket.sendBuffer.length > buffered) {
      socket.sendBuffer.splice(buffered);
      reject(new AppError("INTERNAL", "Sunucuya bağlı değilsiniz. Bağlantı kurulunca tekrar deneyin."));
    }
  });
}

/** Subscribe to a server event for the lifetime of the component; the latest handler is always used. */
export function useSocketEvent<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]): void {
  const { socket } = useSocket();
  const ref = useRef(handler);
  useLayoutEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const listener = (...args: Parameters<ServerToClientEvents[E]>) =>
      (ref.current as (...a: Parameters<ServerToClientEvents[E]>) => void)(...args);
    socket.on(event, listener as never);
    return () => {
      socket.off(event, listener as never);
    };
  }, [socket, event]);
}
