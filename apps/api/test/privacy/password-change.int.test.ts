import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { connectSocket, createUser, http, resetState, startTestServer, type TestContext } from "../helpers/server.ts";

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

describe("password change and open sockets", () => {
  test("the tab that changed the password is not told its session ended; other devices are", async () => {
    const user = await createUser(ctx, "keeper");
    const second = await http(ctx, "POST", "/api/login", {
      body: { username: user.username, password: "correct-horse-battery" },
    });
    const mine = await connectSocket(ctx, user.cookie);
    const other = await connectSocket(ctx, second.cookies.map((c) => c.split(";")[0]).join("; "));
    const ended = { mine: 0, other: 0 };
    mine.on("session:ended", () => ended.mine++);
    other.on("session:ended", () => ended.other++);
    const dropped: string[] = [];
    mine.on("disconnect", (reason) => dropped.push(reason));

    const res = await http(ctx, "POST", "/api/me/password", {
      cookie: user.cookie,
      body: { currentPassword: "correct-horse-battery", newPassword: "another-long-password" },
    });
    expect(res.status).toBe(204);
    await Bun.sleep(300);

    expect(ended).toEqual({ mine: 0, other: 1 });
    // A transport close, which the browser client answers by reconnecting with its new cookie.
    expect(dropped).toEqual(["transport close"]);
    mine.close();
    other.close();
  });
});
