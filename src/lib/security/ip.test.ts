import { describe, expect, it } from "vitest";
import { rateLimitSubject } from "./ip";

describe("rateLimitSubject", () => {
  it("IPv4 原樣使用", () => {
    expect(rateLimitSubject("203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitSubject("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("IPv6 取 /64 網段：同一段的不同位址算同一個人", () => {
    const a = rateLimitSubject("2001:db8:1234:5678:aaaa:bbbb:cccc:dddd");
    const b = rateLimitSubject("2001:0db8:1234:5678::1");
    expect(a).toBe("2001:db8:1234:5678::/64");
    expect(b).toBe(a);
    expect(rateLimitSubject("2001:db8:1234:5679::1")).not.toBe(a);
    expect(rateLimitSubject("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(rateLimitSubject("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("看不懂的格式原樣使用", () => {
    expect(rateLimitSubject("unknown")).toBe("unknown");
    expect(rateLimitSubject("1::2::3")).toBe("1::2::3");
  });
});
