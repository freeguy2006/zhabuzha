import { describe, expect, it } from "vitest";
import { safeNextPath, sameOrigin } from "./next-path";

describe("safeNextPath", () => {
  it("站內路徑照用", () => {
    expect(safeNextPath("/history")).toBe("/history");
    expect(safeNextPath("/?shared=1")).toBe("/?shared=1");
  });
  it("站外、協定相對、反斜線、控制字元都改回預設", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "evil", "", null, "/a\nb"]) {
      expect(safeNextPath(bad)).toBe("/history");
    }
  });
});

describe("sameOrigin", () => {
  const req = (origin?: string) =>
    new Request("https://zhabuzha.vercel.app/api/account", { method: "DELETE", headers: origin ? { origin } : {} });
  it("同站或沒帶 Origin：接受；其他網站：拒絕", () => {
    expect(sameOrigin(req("https://zhabuzha.vercel.app"))).toBe(true);
    expect(sameOrigin(req())).toBe(true);
    expect(sameOrigin(req("https://evil.example"))).toBe(false);
    expect(sameOrigin(req("null"))).toBe(false);
  });
});
