/**
 * Test data and probes for infrastructure/scripts/recovery-rehearsal.sh. Talks to a running isolated stack over
 * HTTP and Socket.IO only. Usage:
 *   bun recovery-seed.ts <base-url> <state-file> seed
 *   bun recovery-seed.ts <base-url> <state-file> delete <name>
 *   bun recovery-seed.ts <base-url> <state-file> login <name>      prints the HTTP status
 *   bun recovery-seed.ts <base-url> <state-file> register-probe    prints the HTTP status of a registration
 */
import { connectSocket, cookieHeader, emit, emitOk, freshIp, LEGAL_OK } from "../../../apps/api/test/helpers/server.ts";

const [baseUrl = "", stateFile = "", command = "", arg] = process.argv.slice(2);
const PASSWORD = "correct-horse-battery";
// The stack's PUBLIC_ORIGIN uses "localhost"; requests go to 127.0.0.1.
const ORIGIN = baseUrl.replace("127.0.0.1", "localhost");

interface TestUser {
  id: string;
  username: string;
  cookie: string;
}

async function http(path: string, options: { method?: string; body?: unknown; cookie?: string; ip?: string }) {
  const headers: Record<string, string> = { origin: ORIGIN, "x-forwarded-for": options.ip ?? freshIp() };
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "POST",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  // A proxy error page is not JSON; the status is still what the caller wants.
  let body: { user?: { id: string } } | null = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body, cookies: res.headers.getSetCookie() };
}

async function createUser(prefix: string): Promise<TestUser> {
  const username = `${prefix}${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const res = await http("/api/register", {
    body: { username, displayName: `Oyuncu ${prefix}`, password: PASSWORD, ...LEGAL_OK },
  });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body?.user?.id ?? "", username, cookie: cookieHeader(res.cookies) };
}

interface State {
  users: Record<string, { id: string; username: string; cookie: string }>;
  gameId?: string;
}
const load = async (): Promise<State> => JSON.parse(await Bun.file(stateFile).text()) as State;
const user = (state: State, name: string) => {
  const u = state.users[name];
  if (!u) throw new Error(`unknown user ${name}`);
  return u;
};

if (command === "seed") {
  const suffix = Math.random().toString(36).slice(2, 6);
  const names = ["alice", "bob", "carol", "dave", "erin"];
  const users: Record<string, TestUser> = {};
  for (const n of names) users[n] = await createUser(`${n}${suffix}_`);
  const a = await connectSocket({ baseUrl }, users.alice?.cookie, { origin: ORIGIN });
  const b = await connectSocket({ baseUrl }, users.bob?.cookie, { origin: ORIGIN });
  const states: { gameSessionId: string; version: number; seat: number }[] = [];
  a.on("game:state", (m) => (states[0] = m as never));
  b.on("game:state", (m) => (states[1] = m as never));
  const room = await emitOk<{ code: string }>(a, "room:create", {
    name: "Rehearsal",
    gameId: "dama",
    visibility: "PRIVATE",
    capacity: 2,
    gameConfig: {},
  });
  await emitOk(b, "room:join", { code: room.code });
  await emitOk(a, "room:setReady", { ready: true });
  await emitOk(b, "room:setReady", { ready: true });
  const { gameSessionId } = await emitOk<{ gameSessionId: string }>(a, "room:start", {});
  for (let i = 0; i < 100 && !(states[0] && states[1]); i++) await Bun.sleep(50);
  const first = states[0];
  if (!first) throw new Error("no game state arrived");
  const res = await emit(a, "game:action", {
    gameSessionId,
    actionId: crypto.randomUUID(),
    expectedVersion: first.version,
    action: { type: "resign" },
  });
  if (!res.ok) throw new Error(`resign rejected: ${res.error.code}`);
  await Bun.sleep(300);
  await emitOk(a, "room:leave", {}).catch(() => undefined);
  await emitOk(b, "room:leave", {}).catch(() => undefined);
  a.close();
  b.close();
  const state: State = {
    users: Object.fromEntries(
      Object.entries(users).map(([k, u]) => [k, { id: u.id, username: u.username, cookie: u.cookie }]),
    ),
    gameId: gameSessionId,
  };
  await Bun.write(stateFile, JSON.stringify(state));
  console.log(JSON.stringify({ users: Object.keys(users).length, gameSessionId }));
} else if (command === "delete") {
  const state = await load();
  const u = user(state, arg ?? "");
  const res = await http("/api/me/delete", {
    cookie: u.cookie,
    body: { password: PASSWORD, confirmation: u.username },
  });
  console.log(res.status);
  if (res.status !== 200) process.exit(1);
} else if (command === "login") {
  const state = await load();
  const u = user(state, arg ?? "");
  const res = await http("/api/login", { body: { username: u.username, password: PASSWORD } });
  console.log(res.status);
} else if (command === "register-probe") {
  const res = await http("/api/register", {
    body: { username: "probe_user_1", displayName: "Probe", password: PASSWORD, ...LEGAL_OK },
  });
  console.log(res.status);
} else {
  console.error("usage: recovery-seed.ts <base-url> <state-file> seed|delete <name>|login <name>|register-probe");
  process.exit(2);
}
