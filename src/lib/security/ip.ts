// 每日次數用的「對象」：IPv4 用單一位址；IPv6 用 /64 網段（一般家用、手機網路會分到一整段 /64，
// 只看完整位址的話換個位址就能繞過次數限制）。純函式，有單元測試。
export function rateLimitSubject(ip: string): string {
  const addr = ip.trim().replace(/%.*$/, ""); // 去掉 zone id
  if (!addr.includes(":")) return addr;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(addr);
  if (mapped) return mapped[1];
  const parts = addr.split("::");
  if (parts.length > 2) return addr;
  const head = parts[0] ? parts[0].split(":") : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const groups = parts.length === 2 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return addr;
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}
