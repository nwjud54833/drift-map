import { isIP } from "node:net";

/**
 * Canonical IPv4/IPv6 parsing and public-address validation.
 * Blocks loopback, RFC1918, link-local / cloud metadata, CGNAT, documentation,
 * multicast, benchmarking, 6to4, Teredo, NAT64, ULA, and all IPv4-mapped IPv6
 * forms (including non-canonical expanded encodings).
 */
export function parseIpv4(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => {
    if (!/^\d{1,3}$/.test(p)) return -1;
    if (p.length > 1 && p.startsWith("0")) return -1;
    return Number(p);
  });
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
  return octets;
}

export function isPrivateIpv4Octets(octets: readonly number[]): boolean {
  if (octets.length !== 4) return true;
  const [a, b, c] = octets;
  return (
    a === 0 || // 0.0.0.0/8 "this" network
    a === 10 || // 10.0.0.0/8 RFC1918
    a === 127 || // 127.0.0.0/8 loopback
    a >= 224 || // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT / Alibaba IMDS
    (a === 169 && b === 254) || // 169.254.0.0/16 link-local / AWS/GCP/Azure IMDS
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 RFC1918
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24 TEST-NET-1
    (a === 192 && b === 88 && c === 99) || // 192.88.99.0/24 deprecated 6to4 relay
    (a === 192 && b === 168) || // 192.168.0.0/16 RFC1918
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 TEST-NET-2
    (a === 203 && b === 0 && c === 113) // 203.0.113.0/24 TEST-NET-3
  );
}

/** Expand any valid IPv6 literal into eight 16-bit unsigned integer hextets. */
export function parseIpv6(address: string): number[] | null {
  const bare = address.trim().toLowerCase().split("%")[0];
  if (!bare || isIP(bare) !== 6) return null;

  let working = bare;
  // Convert trailing dotted-quad IPv4 suffix (e.g. ::ffff:127.0.0.1) to two hextets.
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(working.slice(lastColon + 1));
    if (!v4) return null;
    const h1 = ((v4[0] << 8) | v4[1]).toString(16);
    const h2 = ((v4[2] << 8) | v4[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${h1}:${h2}`;
  }

  const halves = working.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const nums: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      nums.push(parseInt(token, 16));
    }
    return nums;
  };

  const left = parseSide(halves[0]);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseSide(halves[1]);
  if (!right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isPublicIpAddress(address: string): boolean {
  const bare = address.trim().replace(/^\[|\]$/g, "").split("%")[0];
  const family = isIP(bare);
  if (family === 4) {
    const v4 = parseIpv4(bare);
    return v4 !== null && !isPrivateIpv4Octets(v4);
  }
  if (family !== 6) return false;
  const h = parseIpv6(bare);
  if (!h) return false;

  const isAllZeroPrefix = (count: number) => h.slice(0, count).every((x) => x === 0);

  // ::/128 unspecified or ::1/128 loopback
  if (isAllZeroPrefix(7) && (h[7] === 0 || h[7] === 1)) return false;
  // ::/96 deprecated IPv4-compatible IPv6
  if (isAllZeroPrefix(6)) return false;
  // ::ffff:0:0/96 IPv4-mapped IPv6 (covers canonical & expanded forms)
  if (isAllZeroPrefix(5) && h[5] === 0xffff) return false;
  // ::ffff:0:0:0/96 IPv4-translated
  if (isAllZeroPrefix(4) && h[4] === 0xffff && h[5] === 0) return false;
  // 64:ff9b::/96 and 64:ff9b:1::/48 NAT64
  if (h[0] === 0x0064 && h[1] === 0xff9b) return false;
  // 100::/64 discard prefix
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return false;
  // 2001::/32 Teredo (embeds IPv4)
  if (h[0] === 0x2001 && h[1] === 0x0000) return false;
  // 2001:2::/48 benchmarking
  if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0x0000) return false;
  // 2001:10::/28 ORCHID and 2001:20::/28 ORCHIDv2
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) return false;
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0020) return false;
  // 2001:db8::/32 documentation
  if (h[0] === 0x2001 && h[1] === 0x0db8) return false;
  // 2002::/16 6to4 (embeds IPv4)
  if (h[0] === 0x2002) return false;
  // fc00::/7 unique local addresses (ULA)
  if ((h[0] & 0xfe00) === 0xfc00) return false;
  // fe80::/10 link-local & fec0::/10 deprecated site-local
  if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return false;
  // ff00::/8 multicast
  if ((h[0] & 0xff00) === 0xff00) return false;

  // Outside global unicast (2000::/3) is rejected defensively.
  if ((h[0] & 0xe000) !== 0x2000) return false;
  return true;
}

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".home.arpa",
  ".corp",
  ".intranet",
];

export function validateHttpsTargetUrl(input: string): URL | null {
  if (!input || input.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port !== "" && url.port !== "443") return null;
  if (!hostname || hostname === "localhost" || hostname === "metadata.google.internal") return null;
  if (BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) return null;
  if (isIP(hostname) !== 0 && !isPublicIpAddress(hostname)) return null;
  // Require at least one dot for non-IP hostnames so bare intranet names fail early.
  if (isIP(hostname) === 0 && !hostname.includes(".")) return null;
  return url;
}

export function sanitizeTargetHint(input: string): string {
  try {
    const url = new URL(input);
    const tail = url.pathname.length > 24 ? `/…${url.pathname.slice(-16)}` : url.pathname;
    return `${url.host}${tail}`.slice(0, 64);
  } catch {
    return "(invalid-url)";
  }
}
