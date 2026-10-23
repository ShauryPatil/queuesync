import { describe, expect, it } from "vitest";
import { isAllowedWebOrigin } from "./_core/cors";

describe("API origin allowlist", () => {
  it("allows native and same-origin requests", () => {
    expect(isAllowedWebOrigin(undefined, "api.queuesync.example", [])).toBe(true);
    expect(isAllowedWebOrigin("https://api.queuesync.example", "api.queuesync.example", [])).toBe(true);
  });

  it("allows only explicitly configured cross-origin websites", () => {
    const allowed = ["https://queuesync-one.vercel.app"];
    expect(isAllowedWebOrigin("https://queuesync-one.vercel.app", "api.example.com", allowed)).toBe(true);
    expect(isAllowedWebOrigin("https://other.vercel.app", "api.example.com", allowed)).toBe(false);
    expect(isAllowedWebOrigin("https://queuesync-one.vercel.app.attacker.test", "api.example.com", allowed)).toBe(false);
  });

  it("rejects malformed and non-web origins", () => {
    expect(isAllowedWebOrigin("not an origin", "api.example.com", ["not an origin"])).toBe(false);
    expect(isAllowedWebOrigin("file://local", "api.example.com", ["file://local"])).toBe(false);
  });
});
