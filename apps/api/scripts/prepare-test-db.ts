/**
 * Creates the integration-test database (if missing) and applies migrations.
 * Refuses to run unless TEST_DATABASE_URL is set, so dev data is never touched.
 */
import { SQL } from "bun";

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error("TEST_DATABASE_URL is not set");
  process.exit(1);
}
const target = new URL(url);
const dbName = decodeURIComponent(target.pathname.slice(1));
if (!/^[a-z0-9_]+_test$/.test(dbName)) {
  console.error(`refusing unexpected database name: ${dbName}`);
  process.exit(1);
}
const admin = new URL(url);
admin.pathname = "/postgres";
const sql = new SQL(admin.toString());
const rows = await sql`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
if (rows.length === 0) {
  await sql.unsafe(`CREATE DATABASE "${dbName}"`);
  console.log(`created database ${dbName}`);
}
await sql.close();

const proc = Bun.spawn(["bun", "run", "migrate:deploy"], {
  cwd: new URL("../../../packages/database", import.meta.url).pathname,
  env: { ...process.env, DATABASE_URL: url },
  stdout: "ignore",
  stderr: "inherit",
});
const code = await proc.exited;
if (code !== 0) process.exit(code);
console.log("test database ready");
