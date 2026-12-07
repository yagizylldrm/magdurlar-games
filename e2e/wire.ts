import type { Page, WebSocketRoute } from "@playwright/test";

/**
 * Test control over one page's realtime connection: cut and restore it, hold back server frames, or add one
 * before the server's answer. Install before the page opens its socket (any full navigation after this call).
 */
export interface Wire {
  /** Frames this page sent over its WebSocket. */
  sent: string[];
  /** Frames the server delivered (or tried to). */
  received: string[];
  /** True once the current connection has moved from long-polling to WebSocket. */
  upgraded(): boolean;
  cut(): Promise<void>;
  restore(): void;
  /** Queues matching server frames instead of delivering them, until `release`. */
  hold(match: (frame: string) => boolean): void;
  release(): void;
  /** Delivers `frame` to the page just before the server's next matching packet, on either transport. */
  injectBefore(match: (packet: string) => boolean, frame: string): void;
  injected(): boolean;
}

export async function wire(page: Page): Promise<Wire> {
  let offline = false;
  let upgraded = false;
  let holding: ((frame: string) => boolean) | null = null;
  let injection: { match: (packet: string) => boolean; frame: string } | null = null;
  let injected = false;
  const queue: (() => void)[] = [];
  const open: WebSocketRoute[] = [];
  const sent: string[] = [];
  const received: string[] = [];

  await page.routeWebSocket(/socket\.io/, (ws) => {
    if (offline) return void ws.close();
    upgraded = false;
    const server = ws.connectToServer();
    open.push(ws);
    server.onMessage((message) => {
      const text = String(message);
      received.push(text);
      if (injection?.match(text)) {
        ws.send(injection.frame);
        injection = null;
        injected = true;
      }
      if (holding?.(text)) queue.push(() => ws.send(message));
      else ws.send(message);
    });
    ws.onMessage((message) => {
      const text = String(message);
      sent.push(text);
      if (text === "5") upgraded = true;
      server.send(message);
    });
  });
  await page.route("**/socket.io/**", async (route) => {
    if (offline) return route.abort();
    if (!injection || route.request().method() !== "GET") return route.continue();
    // A same-origin polling GET has no Origin, and the replay loses the browser's Fetch Metadata that the server
    // accepts instead; name the origin explicitly.
    const origin = new URL(route.request().url()).origin;
    const response = await route.fetch({ headers: { ...(await route.request().allHeaders()), origin } });
    // Long-polling bodies carry several packets, separated by the record separator.
    const packets = (await response.text()).split("\x1e");
    const at = packets.findIndex((p) => injection?.match(p));
    if (at >= 0 && injection) {
      packets.splice(at, 0, injection.frame);
      injection = null;
      injected = true;
    }
    return route.fulfill({ response, body: packets.join("\x1e") });
  });

  return {
    sent,
    received,
    upgraded: () => upgraded,
    async cut() {
      offline = true;
      upgraded = false;
      for (const ws of open.splice(0)) await ws.close();
    },
    restore() {
      offline = false;
    },
    hold(match) {
      holding = match;
    },
    release() {
      holding = null;
      for (const deliver of queue.splice(0)) deliver();
    },
    injectBefore(match, frame) {
      injection = { match, frame };
    },
    injected: () => injected,
  };
}
