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
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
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
  /** Accounts an operator knowingly left in place although the journal lists them (a legal hold). */
  acknowledged: string[];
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

/** Each line signs the previous line's MAC too, so a removed, reordered or inserted line breaks the chain. */
const GENESIS = "";
const entryText = (e: JournalEntry, prev: string) => `${prev}|d|${e.userIdHmac}|${e.deletedAt}`;
const checkpointText = (at: string, prev: string) => `${prev}|c|${at}`;
const ackText = (userIdHmac: string, at: string, prev: string) => `${prev}|a|${userIdHmac}|${at}`;

/** Pure: parse and authenticate journal text. */
export function parseJournal(text: string, ledgerKey: string): JournalRead {
  const out: JournalRead = {
    entries: [],
    acknowledged: [],
    checkpoint: null,
    invalid: 0,
    incompleteTail: false,
    keyMismatch: false,
  };
  const lines = text.split("\n");
  const endsClean = text === "" || text.endsWith("\n");
  if (lines.at(-1) === "") lines.pop();
  let authentic = 0;
  let prev = GENESIS;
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
      if (row.v !== 2 || typeof row.mac !== "string" || !/^[0-9a-f]{64}$/.test(row.mac)) throw new Error("shape");
      if (row.t === "checkpoint" && typeof row.at === "string") {
        const good = macMatches(ledgerKey, checkpointText(row.at, prev), row.mac);
        prev = row.mac; // continue the chain from what the line claims, so one bad line does not condemn the rest
        if (!good) throw new Error("mac");
        if (!out.checkpoint || row.at > out.checkpoint) out.checkpoint = row.at;
      } else if (
        row.t === "ack" &&
        typeof row.userIdHmac === "string" &&
        /^[0-9a-f]{64}$/.test(row.userIdHmac) &&
        typeof row.at === "string"
      ) {
        const good = macMatches(ledgerKey, ackText(row.userIdHmac, row.at, prev), row.mac);
        prev = row.mac;
        if (!good) throw new Error("mac");
        out.acknowledged.push(row.userIdHmac);
      } else if (
        row.t === "deletion" &&
        typeof row.userIdHmac === "string" &&
        /^[0-9a-f]{64}$/.test(row.userIdHmac) &&
        typeof row.deletedAt === "string"
      ) {
        const entry = { userIdHmac: row.userIdHmac, deletedAt: row.deletedAt };
        const good = macMatches(ledgerKey, entryText(entry, prev), row.mac);
        prev = row.mac;
        if (!good) throw new Error("mac");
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

/** write(2) may write less than asked; loop until everything is written. */
function writeAll(fd: number, text: string): void {
  const bytes = Buffer.from(text);
  let offset = 0;
  while (offset < bytes.length) offset += writeSync(fd, bytes, offset);
}

function writeDurably(path: string, text: string): void {
  const fd = openSync(path, "w", 0o600);
  try {
    writeAll(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function syncDir(dir: string): void {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export class LedgerJournal {
  constructor(
    readonly dir: string,
    private readonly ledgerKey: string,
  ) {}

  private get file(): string {
    return join(this.dir, JOURNAL_FILE);
  }

  /** Text of the file, with a torn last line (a crash mid-write, never acknowledged) cut off. */
  private readRepaired(): string {
    if (!existsSync(this.file)) return "";
    const text = readFileSync(this.file, "utf8");
    if (text === "" || text.endsWith("\n")) return text;
    // A last line that lost only its newline but still authenticates was a complete, acknowledged write:
    // keep it. Only a line that does not verify (a crash mid-write, never acknowledged) is cut off.
    const complete = !parseJournal(text, this.ledgerKey).incompleteTail;
    const kept = complete ? `${text}\n` : text.slice(0, text.lastIndexOf("\n") + 1);
    this.replaceFile(kept);
    return kept;
  }

  /** Atomically replaces the journal: written and synced under another name, renamed, directory synced. */
  private replaceFile(text: string): void {
    const tmp = `${this.file}.tmp`;
    writeDurably(tmp, text);
    renameSync(tmp, this.file);
    syncDir(this.dir);
  }

  /** MAC of the last line, which the next line signs. */
  private lastMac(text: string): string {
    const last = text.trimEnd().split("\n").at(-1);
    if (!last) return GENESIS;
    try {
      const row = JSON.parse(last) as { mac?: unknown };
      return typeof row.mac === "string" ? row.mac : GENESIS;
    } catch {
      return GENESIS;
    }
  }

  private appendLine(build: (prev: string) => Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const row = build(this.lastMac(this.readRepaired()));
    const created = !existsSync(this.file);
    const fd = openSync(this.file, "a", 0o600);
    try {
      writeAll(fd, `${JSON.stringify(row)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // A new file's directory entry is only durable once the directory itself is synced.
    if (created) syncDir(this.dir);
  }

  append(entry: JournalEntry): void {
    this.appendLine((prev) => ({
      v: 2,
      t: "deletion",
      ...entry,
      mac: mac(this.ledgerKey, entryText(entry, prev)),
    }));
  }

  /** Records that an operator knowingly left these restored accounts in place (a legal hold). */
  acknowledge(userIdHmacs: readonly string[], at: Date = new Date()): void {
    const iso = at.toISOString();
    const have = new Set(this.read().acknowledged);
    for (const id of userIdHmacs) {
      if (have.has(id)) continue;
      this.appendLine((prev) => ({
        v: 2,
        t: "ack",
        userIdHmac: id,
        at: iso,
        mac: mac(this.ledgerKey, ackText(id, iso, prev)),
      }));
      have.add(id);
    }
  }

  checkpoint(at: Date = new Date()): void {
    const iso = at.toISOString();
    this.appendLine((prev) => ({
      v: 2,
      t: "checkpoint",
      at: iso,
      mac: mac(this.ledgerKey, checkpointText(iso, prev)),
    }));
  }

  /**
   * Sets a damaged journal aside (kept for evidence, never deleted) and starts a new chain holding every line that
   * still verified. Used by the operator after deciding how to treat the damage.
   */
  quarantine(now: Date = new Date()): { moved: string | null; kept: number } {
    if (!existsSync(this.file)) return { moved: null, kept: 0 };
    const read = this.read();
    const moved = `${this.file}.damaged-${now.toISOString().replace(/[:.]/g, "")}`;
    // Evidence first (a copy, so the active file stays valid-or-damaged, never half-built), then one atomic swap.
    copyFileSync(this.file, moved);
    syncDir(this.dir);
    let prev = GENESIS;
    let text = "";
    for (const entry of read.entries) {
      const m = mac(this.ledgerKey, entryText(entry, prev));
      text += `${JSON.stringify({ v: 2, t: "deletion", ...entry, mac: m })}\n`;
      prev = m;
    }
    for (const id of read.acknowledged) {
      const at = now.toISOString();
      const m = mac(this.ledgerKey, ackText(id, at, prev));
      text += `${JSON.stringify({ v: 2, t: "ack", userIdHmac: id, at, mac: m })}\n`;
      prev = m;
    }
    this.replaceFile(text);
    return { moved, kept: read.entries.length };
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
    // Synced before the caller drops the database: a power loss must not leave a restored database without it.
    writeDurably(tmp, JSON.stringify({ at: at.toISOString(), reason }));
    renameSync(tmp, join(this.dir, RESTORE_MARKER));
    syncDir(this.dir);
  }

  clearRestorePending(): void {
    rmSync(join(this.dir, RESTORE_MARKER), { force: true });
    syncDir(this.dir);
  }

  /** True when the marker file exists; needs no key, so it also works when the key is missing. */
  static markerPresent(dir: string): boolean {
    return existsSync(join(dir, RESTORE_MARKER));
  }
}
