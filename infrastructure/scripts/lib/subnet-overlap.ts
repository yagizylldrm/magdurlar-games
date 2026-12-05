/**
 * Exit 1 if the IPv4 CIDR given as argv[2] overlaps any CIDR read from stdin (whitespace separated),
 * printing the clashes. Used by the isolation preflight before compose creates networks.
 */
function parse(cidr: string): { start: number; end: number } | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr.trim());
  if (!m) return null;
  const octets = m.slice(1, 5).map(Number);
  const bits = Number(m[5]);
  if (octets.some((o) => o > 255) || bits > 32) return null;
  const ip = octets.reduce((acc, o) => acc * 256 + o, 0);
  const size = 2 ** (32 - bits);
  const start = Math.floor(ip / size) * size;
  return { start, end: start + size - 1 };
}

export function overlaps(a: string, b: string): boolean {
  const x = parse(a);
  const y = parse(b);
  return x !== null && y !== null && x.start <= y.end && y.start <= x.end;
}

if (import.meta.main) {
  const target = process.argv[2] ?? "";
  if (!parse(target)) {
    console.error(`invalid CIDR: ${target}`);
    process.exit(2);
  }
  const existing = (await Bun.stdin.text()).split(/\s+/).filter((s) => s.includes("/") && !s.includes(":"));
  const clashes = existing.filter((cidr) => overlaps(target, cidr));
  if (clashes.length > 0) {
    console.error(`subnet ${target} overlaps existing Docker network(s): ${clashes.join(", ")}`);
    process.exit(1);
  }
}
