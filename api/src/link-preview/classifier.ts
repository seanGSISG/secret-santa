/**
 * The rules of the address of a link that a person gives. The fetch of a link is a door to
 * the private network of the server, so every address passes two checks before a connection
 * opens: the host must be a name that a public shop can own (rule 1), and every address
 * that the name resolves to must be public (rule 2). Pure functions, no I/O.
 */

/** True when the host is a literal address: dotted-decimal IPv4, or IPv6 in brackets. */
export function isLiteralIpAddress(host: string): boolean {
  if (host.startsWith("[")) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

/** True for `localhost` and each name under `.localhost`, `.local`, or `.internal`. */
export function isRefusedHostName(host: string): boolean {
  const name = host.toLowerCase();
  return (
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name.endsWith(".local") ||
    name.endsWith(".internal")
  );
}

/**
 * Rule 1: the address as the URL parser reads it. It must use `https`, carry no user
 * information, and name a host that a public shop can own. The answer is the parsed URL,
 * or null when the address is refused. The URL parser writes a dotted-decimal form for
 * every way of writing a literal IPv4 address, so the dotted check catches them all.
 */
export function checkUrl(text: string): URL | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (isLiteralIpAddress(url.hostname) || isRefusedHostName(url.hostname)) return null;
  return url;
}

/** An IPv4 address as one number, or null when the text is not one. */
function ipv4Number(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

/**
 * Each IPv4 range that the fetch of a link refuses, as an inclusive span of the 32 bits:
 * the reserved block 0/8, the private blocks 10/8, 172.16/12, and 192.168/16, the shared
 * block 100.64/10, the loopback block 127/8, the link-local block 169.254/16, the block of
 * benchmarks 198.18/15, and the reserved block 240/4 (with 255.255.255.255, broadcast).
 */
const refusedIpv4Ranges: ReadonlyArray<readonly [start: number, end: number]> = [
  [0x00000000, 0x00ffffff],
  [0x0a000000, 0x0affffff],
  [0x64400000, 0x647fffff],
  [0x7f000000, 0x7fffffff],
  [0xa9fe0000, 0xa9feffff],
  [0xac100000, 0xac1fffff],
  [0xc0a80000, 0xc0a8ffff],
  [0xc6120000, 0xc613ffff],
  [0xf0000000, 0xffffffff],
];

function isPublicIpv4Number(value: number): boolean {
  return refusedIpv4Ranges.every(([start, end]) => value < start || value > end);
}

/** One side of an IPv6 address (before or after `::`) as 16-bit groups, or null. */
function groupsOfIpv6(part: string): number[] | null {
  if (part === "") return [];
  const pieces = part.split(":");
  const groups: number[] = [];
  for (const [index, piece] of pieces.entries()) {
    if (piece.includes(".")) {
      // An IPv4 address can stand at the end, as in `::ffff:192.0.2.1`. It fills two groups.
      if (index !== pieces.length - 1) return null;
      const value = ipv4Number(piece);
      if (value === null) return null;
      groups.push(value >>> 16, value & 0xffff);
    } else if (/^[0-9a-fA-F]{1,4}$/.test(piece)) {
      groups.push(Number.parseInt(piece, 16));
    } else {
      return null;
    }
  }
  return groups;
}

/** An IPv6 address as its eight 16-bit groups, or null when the text is not one. */
export function parseIpv6Address(text: string): number[] | null {
  const sides = text.split("::");
  if (sides.length > 2) return null;
  const head = groupsOfIpv6(sides[0] ?? "");
  const tail = sides.length === 2 ? groupsOfIpv6(sides[1] ?? "") : [];
  if (head === null || tail === null) return null;
  if (sides.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  return [...head, ...Array.from({ length: missing }, () => 0), ...tail];
}

/**
 * Rule 2: an address that a name resolved to must be public. Refused: the loopback
 * addresses, the private blocks, the link-local blocks, the unspecified address, the blocks
 * of carriers and of benchmarks, the reserved blocks — and each IPv6 address that carries
 * an IPv4 address of these blocks at its end (`::1`, `::ffff:10.0.0.1`). An address that
 * the reader cannot parse counts as refused.
 */
export function isPublicAddress(address: string): boolean {
  if (address.includes(":")) {
    // A dotted tail names an IPv4 address inside the IPv6 address, in any wrapper form.
    const tail = address.replaceAll(/[[\]]/g, "").split(":").at(-1) ?? "";
    if (tail.includes(".")) {
      const value = ipv4Number(tail);
      if (value === null || !isPublicIpv4Number(value)) return false;
    }
    const groups = parseIpv6Address(address.replaceAll(/[[\]]/g, ""));
    if (groups === null) return false;
    const first = groups[0] ?? 0;
    if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7, the unique-local block
    if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10, the link-local block
    // An address with six zero groups carries an IPv4 address at its end: `::` and `::1`
    // directly, and the mapped block `::ffff:0:0/96` with the marker in the sixth group.
    const head = groups.slice(0, 6);
    const mapped = head.slice(0, 5).every((group) => group === 0) && (groups[5] ?? 0) === 0xffff;
    if (head.every((group) => group === 0) || mapped) {
      return isPublicIpv4Number((((groups[6] ?? 0) << 16) | (groups[7] ?? 0)) >>> 0);
    }
    return true;
  }
  const value = ipv4Number(address);
  if (value === null) return false;
  return isPublicIpv4Number(value);
}
