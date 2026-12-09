import { createPrismaClient } from "@magdurlar/database";
import { createAppServer } from "./app.ts";
import { deprecatedEnvWarnings, legalLaunchWarnings, loadEnv } from "./env.ts";
import { createRedis } from "./infra/redis.ts";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const redis = createRedis(env.REDIS_URL);
await redis.connect();

const server = await createAppServer({ env, prisma, redis });
for (const warning of deprecatedEnvWarnings()) server.app.log.warn(warning);
for (const warning of legalLaunchWarnings(env)) server.app.log.warn(warning);

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  server.app.log.info({ signal }, "shutting down");
  const force = setTimeout(() => {
    server.app.log.error("graceful shutdown timed out");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  force.unref();
  try {
    await server.close();
    await prisma.$disconnect();
    await redis.quit();
    server.app.log.info("shutdown complete");
    process.exit(0);
  } catch (error) {
    server.app.log.error({ err: error }, "shutdown failed");
    process.exit(1);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

try {
  await server.listen();
} catch (error) {
  server.app.log.error({ err: error }, "failed to start");
  process.exit(1);
}
