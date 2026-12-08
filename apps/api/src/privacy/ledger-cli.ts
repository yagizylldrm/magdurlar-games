/**
 * Operator tool for backups and restores (docs/phase6/MIGRATION-RECOVERY.md). Run with the API stopped for
 * `replay`:
 *   bun apps/api/src/privacy/ledger-cli.ts export > ledger.json
 *   bun apps/api/src/privacy/ledger-cli.ts replay - < ledger.json
 */
import { createPrismaClient } from "@magdurlar/database";
import { createAppServer } from "../app.ts";
import { loadEnv } from "../env.ts";
import { createRedis } from "../infra/redis.ts";
import { exportLedger, LedgerFileSchema, replayLedger } from "./ledger.ts";

const [command, path] = process.argv.slice(2);
if (!(command === "export" && !path) && !(command === "replay" && path)) {
  console.error("usage: ledger-cli.ts export | replay <file or - for stdin>");
  process.exit(2);
}
const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
if (command === "export") {
  console.log(JSON.stringify(await exportLedger(prisma, env.DELETION_LEDGER_KEY)));
  await prisma.$disconnect();
} else {
  const file = LedgerFileSchema.parse(await (path === "-" ? Bun.stdin : Bun.file(path as string)).json());
  const redis = createRedis(env.REDIS_URL);
  await redis.connect();
  // Built but never listening: reuses the same erasure path as the running API.
  const server = await createAppServer({ env, prisma, redis, logger: false });
  const result = await replayLedger(prisma, server.accounts, env.DELETION_LEDGER_KEY, file);
  console.log(JSON.stringify(result));
  // Held accounts are back and were not erased: the operator must decide before reopening the site.
  if (result.held > 0) process.exitCode = 3;
  await server.close();
  await prisma.$disconnect();
  await redis.quit();
}
