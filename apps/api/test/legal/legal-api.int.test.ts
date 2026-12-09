import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AccountExportSchema,
  type LegalStatus,
  type OperatorResponse,
  type PolicyRegistry,
  type PolicyVersion,
} from "@magdurlar/shared";
import { startGame } from "../helpers/game-flow.ts";
import { approvedRegistry, fictionalOperator } from "../helpers/legal.ts";
import {
  connectSocket,
  createUser,
  emit,
  emitOk,
  http,
  LEGAL_OK,
  resetState,
  startTestServer,
  type TestContext,
} from "../helpers/server.ts";
import { dumpDatabase } from "../privacy/helpers.ts";

const PASSWORD = "correct-horse-battery";
type ErrorBody = { error: { code: string; message: string; details?: Record<string, unknown> } };
const NEW_TABLE = { name: "Yeni masa", gameId: "pisti", visibility: "PRIVATE", capacity: 2, gameConfig: {} };

const approvedVersion = (version: string, reacceptance: boolean, effectiveAt: string): PolicyVersion => ({
  version,
  status: "approved",
  approvedAt: effectiveAt,
  publishedAt: effectiveAt,
  effectiveAt,
  reacceptance,
  contentHash: "c".repeat(64),
  summary: { tr: "Test", en: "Test" },
});

describe("registration declarations (shipped registry: every document is a draft)", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestServer();
  });
  afterAll(async () => {
    await ctx.stop();
  });
  beforeEach(async () => {
    await resetState(ctx);
  });

  const body = (extra: Record<string, unknown> = {}, username = "decl_user") => ({
    username,
    displayName: "D",
    password: PASSWORD,
    ...LEGAL_OK,
    ...extra,
  });
  const register = (b: unknown) =>
    http<ErrorBody & { user: { id: string } }>(ctx, "POST", "/api/register", { body: b });

  test("/api/config tells the form which versions it presents", async () => {
    const res = await http<{ registrationMode: string; legal: Record<string, string> }>(ctx, "GET", "/api/config");
    expect(res.body.legal).toEqual({ terms: "2026-12-09", privacy: "2026-12-09", kvkk: "2026-12-09" });
  });

  test("a valid registration stores minimal acceptance evidence with the server's clock", async () => {
    const before = Date.now();
    const res = await register(body());
    expect(res.status).toBe(201);
    const rows = await ctx.prisma.legalAcceptance.findMany();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      userId: res.body.user.id,
      termsVersion: "2026-12-09",
      adultDeclared: true,
      privacyNoticeVersion: "2026-12-09",
      kvkkNoticeVersion: "2026-12-09",
      locale: "tr",
      context: "registration",
    });
    expect(row?.acceptedAt.getTime()).toBeGreaterThanOrEqual(before - 2_000);
    expect(row?.acceptedAt.getTime()).toBeLessThanOrEqual(Date.now() + 2_000);
    // No date of birth, no extra address: the table holds exactly these columns.
    const columns = await ctx.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'legal_acceptance' ORDER BY 1`;
    expect(columns.map((c) => c.column_name)).toEqual([
      "acceptedAt",
      "adultDeclared",
      "context",
      "id",
      "kvkkNoticeVersion",
      "locale",
      "privacyNoticeVersion",
      "termsVersion",
      "userId",
    ]);
  });

  test("missing or false declarations are refused before any account exists", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ acceptedTermsVersion: undefined }, "TERMS_NOT_ACCEPTED"],
      [{ acceptedTermsVersion: "" }, "VALIDATION_ERROR"],
      [{ adultConfirmed: false }, "ADULT_DECLARATION_REQUIRED"],
      [{ adultConfirmed: undefined }, "ADULT_DECLARATION_REQUIRED"],
      [{ adultConfirmed: "yes" }, "VALIDATION_ERROR"],
    ];
    for (const [extra, code] of cases) {
      const res = await register(body(extra));
      expect(res.body.error.code).toBe(code);
      expect(res.status).toBeGreaterThanOrEqual(400);
    }
    expect(await ctx.prisma.user.count()).toBe(0);
    expect(await ctx.prisma.legalAcceptance.count()).toBe(0);
  });

  test("stale, future and unknown versions are refused and the current ones are returned", async () => {
    for (const extra of [
      { acceptedTermsVersion: "2020-01-01" },
      { acceptedTermsVersion: "2099-01-01" },
      { privacyNoticeVersion: "2020-01-01" },
      { kvkkNoticeVersion: "2020-01-01" },
      { privacyNoticeVersion: undefined },
      { kvkkNoticeVersion: undefined },
    ]) {
      const res = await register(body(extra));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("POLICY_VERSION_MISMATCH");
      expect(res.body.error.details).toEqual({
        current: { terms: "2026-12-09", privacy: "2026-12-09", kvkk: "2026-12-09" },
      });
    }
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  test("the client cannot supply the timestamp, an identifier or extra fields", async () => {
    for (const extra of [
      { acceptedAt: "2000-01-01T00:00:00.000Z" },
      { userId: "someone-else" },
      { dateOfBirth: "1990-01-01" },
    ]) {
      const res = await register(body(extra));
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  test("a closed registration is refused whatever the declarations say", async () => {
    const closed = await startTestServer({ REGISTRATION_MODE: "closed" });
    try {
      const res = await http<ErrorBody>(closed, "POST", "/api/register", { body: body() });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("REGISTRATION_CLOSED");
      const operator = await http<OperatorResponse>(closed, "GET", "/api/legal/operator");
      expect(operator.status).toBe(200);
    } finally {
      await closed.stop();
    }
  });

  test("the account export lists the acceptance and the row goes with the account", async () => {
    const user = await createUser(ctx, "exp");
    const res = await http(ctx, "POST", "/api/me/export", { cookie: user.cookie, body: { password: PASSWORD } });
    const parsed = AccountExportSchema.parse(res.body);
    expect(parsed.legalAcceptances).toEqual([
      expect.objectContaining({ termsVersion: "2026-12-09", adultDeclared: true, context: "registration" }),
    ]);
    const gone = await http(ctx, "POST", "/api/me/delete", {
      cookie: user.cookie,
      body: { password: PASSWORD, confirmation: user.username },
    });
    expect(gone.status).toBeLessThan(300);
    expect(await ctx.prisma.legalAcceptance.count()).toBe(0);
  });
});

describe("existing accounts while every document is a draft", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestServer();
  });
  afterAll(async () => {
    await ctx.stop();
  });
  beforeEach(async () => {
    await resetState(ctx);
  });

  test("nothing is required, nothing is invented and tables work", async () => {
    const user = await createUser(ctx, "old");
    await ctx.prisma.legalAcceptance.deleteMany(); // an account from before the acceptance existed
    const before = await dumpDatabase(ctx.prisma);
    const status = await http<LegalStatus>(ctx, "GET", "/api/me/legal", { cookie: user.cookie });
    expect(status.body).toMatchObject({
      requiredTermsVersion: null,
      currentTermsVersion: null,
      termsSatisfied: true,
      acceptedTermsVersion: null,
      acceptedAt: null,
      adultDeclared: false,
    });
    expect(await dumpDatabase(ctx.prisma)).toEqual(before);
    expect(await ctx.prisma.legalAcceptance.count()).toBe(0);
    const socket = await connectSocket(ctx, user.cookie);
    await emitOk(socket, "room:create", NEW_TABLE);
    socket.close();
  });

  test("accepting a draft is refused: it would be evidence of nothing", async () => {
    const user = await createUser(ctx, "draft");
    const res = await http<ErrorBody>(ctx, "POST", "/api/me/legal/accept", {
      cookie: user.cookie,
      body: { acceptedTermsVersion: "2026-12-09", adultConfirmed: true },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TERMS_NOT_EFFECTIVE");
    expect((await http(ctx, "POST", "/api/me/legal/accept", { body: {} })).status).toBe(401);
  });
});

describe("existing accounts when approved terms take effect", () => {
  const registry: PolicyRegistry = approvedRegistry("2026-01-01T00:00:00.000Z", {
    terms: [approvedVersion("2026-01-01", true, "2026-01-01T00:00:00.000Z")],
  });
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestServer({}, { legalRegistry: registry });
  });
  afterAll(async () => {
    await ctx.stop();
  });
  beforeEach(async () => {
    await resetState(ctx);
  });

  async function oldUser(prefix: string) {
    const user = await createUser(ctx, prefix);
    await ctx.prisma.legalAcceptance.deleteMany({ where: { userId: user.id } });
    return user;
  }
  const accept = (cookie: string, extra: Record<string, unknown> = {}) =>
    http<LegalStatus & ErrorBody>(ctx, "POST", "/api/me/legal/accept", {
      cookie,
      body: { acceptedTermsVersion: "2026-01-01", adultConfirmed: true, ...extra },
    });

  test("the status names the required version and does not claim anything about age", async () => {
    const user = await oldUser("req");
    const status = await http<LegalStatus>(ctx, "GET", "/api/me/legal", { cookie: user.cookie });
    expect(status.body).toMatchObject({
      requiredTermsVersion: "2026-01-01",
      currentTermsVersion: "2026-01-01",
      termsSatisfied: false,
      adultDeclared: false,
      acceptedTermsVersion: null,
    });
  });

  test("tables cannot be created or joined until accepted; privacy controls never wait", async () => {
    const owner = await createUser(ctx, "owner");
    const old = await oldUser("pending");
    const socketOwner = await connectSocket(ctx, owner.cookie);
    const room = await emitOk<{ code: string }>(socketOwner, "room:create", NEW_TABLE);
    const socket = await connectSocket(ctx, old.cookie);
    expect((await emit(socket, "room:create", NEW_TABLE)).ok).toBe(false);
    const join = await emit(socket, "room:join", { code: room.code });
    expect(join.ok ? null : join.error.code).toBe("TERMS_REQUIRED");

    // Export, sessions, preview, username, password change, sign-out and deletion stay available.
    expect((await http(ctx, "GET", "/api/me/sessions", { cookie: old.cookie })).status).toBe(200);
    expect((await http(ctx, "GET", "/api/me/deletion-preview", { cookie: old.cookie })).status).toBe(200);
    const exported = await http(ctx, "POST", "/api/me/export", { cookie: old.cookie, body: { password: PASSWORD } });
    expect(exported.status).toBe(200);
    expect(AccountExportSchema.parse(exported.body).legalAcceptances).toEqual([]);
    const changed = await http(ctx, "POST", "/api/me/password", {
      cookie: old.cookie,
      body: { currentPassword: PASSWORD, newPassword: "another-long-password-1" },
    });
    expect(changed.status).toBeLessThan(300);
    socket.close();
    socketOwner.close();
  });

  test("a pending account can still delete itself", async () => {
    const old = await oldUser("leaver");
    const res = await http(ctx, "POST", "/api/me/delete", {
      cookie: old.cookie,
      body: { password: PASSWORD, confirmation: old.username },
    });
    expect(res.status).toBeLessThan(300);
    expect(await ctx.prisma.user.count({ where: { id: old.id } })).toBe(0);
  });

  test("a running game is not interrupted for a pending account", async () => {
    const table = await startGame<unknown>(ctx, "pisti", 2);
    try {
      await ctx.prisma.legalAcceptance.deleteMany();
      const turn = (table.seats[0]?.latest?.view as { turn?: number } | undefined)?.turn ?? 0;
      const view = table.seats[turn]?.latest?.view as { hand?: unknown[] } | undefined;
      expect(view).toBeDefined();
      const result = await table.act(turn, { type: "play", cardIndex: 0 });
      expect(result.ok || result.error.code !== "TERMS_REQUIRED").toBe(true);
      const sync = await table.sync(turn);
      expect(sync).not.toBeNull();
    } finally {
      table.close();
    }
  });

  test("accepting needs both declarations and the current version, then unlocks tables", async () => {
    const user = await oldUser("acc");
    expect((await accept(user.cookie, { acceptedTermsVersion: undefined })).body.error.code).toBe("TERMS_NOT_ACCEPTED");
    expect((await accept(user.cookie, { adultConfirmed: false })).body.error.code).toBe("ADULT_DECLARATION_REQUIRED");
    expect((await accept(user.cookie, { acceptedTermsVersion: "2020-01-01" })).body.error.code).toBe(
      "POLICY_VERSION_MISMATCH",
    );
    expect((await accept(user.cookie, { acceptedAt: "2000-01-01" })).body.error.code).toBe("VALIDATION_ERROR");
    expect(await ctx.prisma.legalAcceptance.count({ where: { userId: user.id } })).toBe(0);

    const ok = await accept(user.cookie, { privacyNoticeVersion: "2026-01-01", kvkkNoticeVersion: "2026-01-01" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ termsSatisfied: true, acceptedTermsVersion: "2026-01-01", adultDeclared: true });
    const [row] = await ctx.prisma.legalAcceptance.findMany({ where: { userId: user.id } });
    expect(row).toMatchObject({ context: "later", adultDeclared: true, termsVersion: "2026-01-01" });
    const socket = await connectSocket(ctx, user.cookie);
    await emitOk(socket, "room:create", NEW_TABLE);
    socket.close();

    // A second tab or a retry keeps the first acceptance.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await accept(user.cookie)).status).toBe(200);
    const rows = await ctx.prisma.legalAcceptance.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.acceptedAt.getTime()).toBe(row?.acceptedAt.getTime() as number);
  });

  test("acceptance belongs to the signed-in account only", async () => {
    const a = await oldUser("a");
    const b = await oldUser("b");
    expect((await accept(a.cookie)).status).toBe(200);
    const status = await http<LegalStatus>(ctx, "GET", "/api/me/legal", { cookie: b.cookie });
    expect(status.body.termsSatisfied).toBe(false);
    expect((await http(ctx, "POST", "/api/me/legal/accept", { body: {}, origin: "https://evil.example" })).status).toBe(
      403,
    );
  });
});

describe("policy updates", () => {
  const registry = approvedRegistry("2026-01-01T00:00:00.000Z", {
    terms: [
      approvedVersion("2026-01-01", true, "2026-01-01T00:00:00.000Z"),
      approvedVersion("2026-02-01", false, "2026-02-01T00:00:00.000Z"),
      approvedVersion("2026-03-01", true, "2026-03-01T00:00:00.000Z"),
      approvedVersion("2026-04-01", false, "2026-04-01T00:00:00.000Z"),
    ],
  });
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestServer({}, { legalRegistry: registry });
  });
  afterAll(async () => {
    await ctx.stop();
  });
  beforeEach(async () => {
    await resetState(ctx);
  });

  test("only a material change asks again; an informational one does not", async () => {
    const user = await createUser(ctx, "upd");
    await ctx.prisma.legalAcceptance.deleteMany();
    await ctx.prisma.legalAcceptance.create({
      data: { userId: user.id, termsVersion: "2026-01-01", adultDeclared: true, locale: "tr", context: "later" },
    });
    const status = await http<LegalStatus>(ctx, "GET", "/api/me/legal", { cookie: user.cookie });
    expect(status.body.requiredTermsVersion).toBe("2026-03-01");
    expect(status.body.currentTermsVersion).toBe("2026-04-01");
    expect(status.body.termsSatisfied).toBe(false);
    // Accepting the informational 2026-04-01 text also covers the material 2026-03-01 change.
    const res = await http<LegalStatus>(ctx, "POST", "/api/me/legal/accept", {
      cookie: user.cookie,
      body: { acceptedTermsVersion: "2026-04-01", adultConfirmed: true },
    });
    expect(res.body.termsSatisfied).toBe(true);
    const stale = await http<ErrorBody>(ctx, "POST", "/api/me/legal/accept", {
      cookie: user.cookie,
      body: { acceptedTermsVersion: "2026-03-01", adultConfirmed: true },
    });
    expect(stale.body.error.code).toBe("POLICY_VERSION_MISMATCH");
  });

  test("registration presents the newest version, and the stale form is refused", async () => {
    const config = await http<{ legal: { terms: string } }>(ctx, "GET", "/api/config");
    expect(config.body.legal.terms).toBe("2026-04-01");
    const res = await http<ErrorBody>(ctx, "POST", "/api/register", {
      body: {
        username: "stale_form",
        displayName: "S",
        password: PASSWORD,
        ...ctx.legalOk,
        acceptedTermsVersion: "2026-03-01",
      },
    });
    expect(res.body.error.code).toBe("POLICY_VERSION_MISMATCH");
  });
});

describe("operator details", () => {
  const write = (content: unknown) => {
    const file = join(mkdtempSync(join(tmpdir(), "operator-")), "operator.json");
    writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
    return file;
  };

  afterEach(() => undefined);

  test("without a file the endpoint says so, and with one it publishes the controller but not the counsel note", async () => {
    const none = await startTestServer();
    try {
      expect((await http<OperatorResponse>(none, "GET", "/api/legal/operator")).body).toEqual({ operator: null });
    } finally {
      await none.stop();
    }
    const configured = await startTestServer({ LEGAL_CONFIG_FILE: write(fictionalOperator()) });
    try {
      const res = await http<OperatorResponse>(configured, "GET", "/api/legal/operator");
      expect(res.body.operator?.controller.legalName).toBe("Fictional Games Holding A.Ş.");
      expect(JSON.stringify(res.body)).not.toContain("fictional-reference-1");
    } finally {
      await configured.stop();
    }
  });

  test("an invalid file publishes nothing", async () => {
    const broken = await startTestServer({ LEGAL_CONFIG_FILE: write("{ nope") });
    try {
      expect((await http<OperatorResponse>(broken, "GET", "/api/legal/operator")).body).toEqual({ operator: null });
    } finally {
      await broken.stop();
    }
  });

  test("production keeps registration closed while documents are drafts, even with approval and a complete file", async () => {
    const prod = await startTestServer({
      NODE_ENV: "production",
      ENABLE_TEST_GAMES: "false",
      REGISTRATION_MODE: "open",
      COMPLIANCE_LAUNCH_APPROVED: "true",
      LEGAL_CONFIG_FILE: write(fictionalOperator()),
      REGISTER_RATE_LIMIT_MAX: "5",
    });
    try {
      expect(prod.env.LEGAL.blockers).toContain("document_not_approved:terms");
      const config = await http<{ registrationMode: string }>(prod, "GET", "/api/config");
      expect(config.body.registrationMode).toBe("closed");
      const res = await http<ErrorBody>(prod, "POST", "/api/register", {
        body: { username: "too_early", displayName: "T", password: PASSWORD, ...prod.legalOk },
      });
      expect(res.body.error.code).toBe("REGISTRATION_CLOSED");
      expect(await prod.prisma.user.count({ where: { username: "too_early" } })).toBe(0);
    } finally {
      await prod.stop();
    }
  });
});
