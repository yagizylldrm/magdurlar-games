/**
 * Deletion journal: an append-only file next to (not inside) the database, so that a deletion survives the
 * restore of an older database, and can be replayed against it. See docs/phase6/BACKUP-RUNBOOK.md.
 *
 * Every line is authenticated with a key derived from DELETION_LEDGER_KEY, so a line that was edited, cut or
 * written with another key is detected, not trusted. Lines hold the same pseudonymous HMAC the database
 * ledger holds (never a user id, name or address). Written after the erasure commits; whatever a crash loses
 * between the commit and the write is added again from the database ledger at the next start (`syncFrom`).
 *
 * The same directory holds the RESTORE_PENDING marker. It is a plain file, so restoring a database cannot
 * remove it; only a completed reconciliation does.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";

export const JOURNAL_FILE = "deletions.jsonl";
export const RESTORE_MARKER = "RESTORE_PENDING";

export interface JournalEntry {
  userIdHmac: string;
  deletedAt: string;
}

export interface JournalRead {
  entries: JournalEntry[];
  /** Latest heartbeat the API wrote: the journal is known to be complete up to here. */
  checkpoint: string | null;
  /** Lines that were not valid, not authentic, or written with another key. */
  invalid: number;
  /** The last line was cut short (a crash while writing). */
  incompleteTail: boolean;
  /** Every authenticated-looking line failed: this is not the key the journal was written with. */
  keyMismatch: boolean;
}

export function macKey(ledgerKey: string): Buffer {
  return createHmac("sha256", ledgerKey).update("magdurlar:ledger-file-mac:v1").digest();
}

export function mac(ledgerKey: string, text: string): string {
  return createHmac("sha256", macKey(ledgerKey)).update(text).digest("hex");
}

export function macMatches(ledgerKey: string, text: string, given: string): boolean {
  const want = Buffer.from(mac(ledgerKey, text), "hex");
  const have = Buffer.from(given, "hex");
  return have.length === want.length && timingSafeEqual(have, want);
}

const entryText = (e: JournalEntry) => `d|${e.userIdHmac}|${e.deletedAt}`;
const checkpointText = (at: string) => `c|${at}`;

/** Pure: parse and authenticate journal text. */
export function parseJournal(text: string, ledgerKey: string): JournalRead {
  const out: JournalRead = { entries: [], checkpoint: null, invalid: 0, incompleteTail: false, keyMismatch: false };
  const lines = text.split("\n");
  const endsClean = text === "" || text.endsWith("\n");
  if (lines.at(-1) === "") lines.pop();
  let authentic = 0;
  lines.forEach((line, index) => {
    if (!line) return;
    try {
      const row = JSON.parse(line) as {
        v?: number;
        t?: string;
        userIdHmac?: string;
        deletedAt?: string;
        at?: string;
        mac?: string;
      };
      if (row.v !== 1 || typeof row.mac !== "string" || !/^[0-9a-f]{64}$/.test(row.mac)) throw new Error("shape");
      if (row.t === "checkpoint" && typeof row.at === "string") {
        if (!macMatches(ledgerKey, checkpointText(row.at), row.mac)) throw new Error("mac");
        if (!out.checkpoint || row.at > out.checkpoint) out.checkpoint = row.at;
      } else if (
        row.t === "deletion" &&
        typeof row.userIdHmac === "string" &&
        /^[0-9a-f]{64}$/.test(row.userIdHmac) &&
        typeof row.deletedAt === "string"
      ) {
        const entry = { userIdHmac: row.userIdHmac, deletedAt: row.deletedAt };
        if (!macMatches(ledgerKey, entryText(entry), row.mac)) throw new Error("mac");
        out.entries.push(entry);
      } else {
        throw new Error("shape");
      }
      authentic++;
    } catch {
      if (index === lines.length - 1 && !endsClean) out.incompleteTail = true;
      else out.invalid++;
    }
  });
  out.keyMismatch = authentic === 0 && out.invalid + (out.incompleteTail ? 1 : 0) > 0;
  return out;
}

export class LedgerJournal {
  constructor(
    readonly dir: string,
    private readonly ledgerKey: string,
  ) {}

  private get file(): string {
    return join(this.dir, JOURNAL_FILE);
  }

  private appendLine(row: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const fd = openSync(this.file, "a", 0o600);
    try {
      writeSync(fd, `${JSON.stringify(row)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  append(entry: JournalEntry): void {
    this.appendLine({ v: 1, t: "deletion", ...entry, mac: mac(this.ledgerKey, entryText(entry)) });
  }

  checkpoint(at: Date = new Date()): void {
    const iso = at.toISOString();
    this.appendLine({ v: 1, t: "checkpoint", at: iso, mac: mac(this.ledgerKey, checkpointText(iso)) });
  }

  read(): JournalRead {
    const text = existsSync(this.file) ? readFileSync(this.file, "utf8") : "";
    return parseJournal(text, this.ledgerKey);
  }

  /** Adds the entries the journal lacks; returns how many were added. */
  syncFrom(entries: readonly JournalEntry[]): number {
    const have = new Set(this.read().entries.map((e) => e.userIdHmac));
    let added = 0;
    for (const entry of entries) {
      if (have.has(entry.userIdHmac)) continue;
      this.append(entry);
      have.add(entry.userIdHmac);
      added++;
    }
    return added;
  }

  restorePending(): { at: string; reason: string } | null {
    const path = join(this.dir, RESTORE_MARKER);
    if (!existsSync(path)) return null;
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as { at?: string; reason?: string };
      return { at: parsed.at ?? "unknown", reason: parsed.reason ?? "unknown" };
    } catch {
      return { at: "unknown", reason: "unreadable marker" };
    }
  }

  markRestorePending(reason: string, at: Date = new Date()): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = join(this.dir, `.${RESTORE_MARKER}.tmp`);
    writeFileSync(tmp, JSON.stringify({ at: at.toISOString(), reason }), { mode: 0o600 });
    renameSync(tmp, join(this.dir, RESTORE_MARKER));
  }

  clearRestorePending(): void {
    rmSync(join(this.dir, RESTORE_MARKER), { force: true });
  }
}
