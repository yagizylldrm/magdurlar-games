/**
 * Manual retention run. Dry-run unless policies are named:
 *   bun apps/api/src/retention/cli.ts
 *   bun apps/api/src/retention/cli.ts --execute expired_sessions,closed_rooms
 */
import { createPrismaClient } from "@magdurlar/database";
import { z } from "zod";
import { EXECUTABLE_POLICIES } from "./policies.ts";
import { runRetention } from "./runner.ts";

const args = process.argv.slice(2);
let execute: (typeof EXECUTABLE_POLICIES)[number][] = [];
if (args.length > 0) {
  if (args.length !== 2 || args[0] !== "--execute") {
    console.error(`usage: cli.ts [--execute ${EXECUTABLE_POLICIES.join(",")}]`);
    process.exit(2);
  }
  execute = z.array(z.enum(EXECUTABLE_POLICIES)).parse((args[1] ?? "").split(","));
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const prisma = createPrismaClient(url);
try {
  console.log(JSON.stringify(await runRetention(prisma, { execute }), null, 2));
} finally {
  await prisma.$disconnect();
}
