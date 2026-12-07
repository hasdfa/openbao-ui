import { afterEach, describe, expect, it, vi } from "vitest";

import { isCrossSiteRequest } from "@/lib/csrf";
import { AttemptLimiter } from "@/lib/rate-limit";
import { oidcOrigin } from "@/lib/request-origin";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("authentication attempts", () => {
  it("isolates identities, releases successful attempts and bounds the number of buckets", () => {
    const limiter = new AttemptLimiter(1, 2);
    const success = limiter.reserve(["token", "first"]);
    expect(limiter.reserve(["token", "first"])).toBeUndefined();
    expect(limiter.reserve(["token", "other"])).toBeTypeOf("function");
    success?.();
    expect(limiter.reserve(["token", "first"])).toBeTypeOf("function");
    expect(limiter.reserve(["token", "third"])).toBeTypeOf("function");
    expect(limiter.reserve(["token", "other"])).toBeTypeOf("function");
  });

  it("expires failed attempts", () => {
    vi.useFakeTimers();
    const limiter = new AttemptLimiter(1);
    limiter.reserve(["userpass", "team", "test"]);
    vi.advanceTimersByTime(60_000);
    expect(limiter.reserve(["userpass", "team", "test"])).toBeTypeOf("function");
  });
});

describe("public origin", () => {
  it("checks scheme, host and port even alongside same-origin fetch metadata", () => {
    vi.stubEnv("OPENBAO_UI_PUBLIC_URL", "https://bao.example");
    for (const origin of ["http://bao.example", "https://bao.example:8080", "null"]) {
      expect(isCrossSiteRequest(new Request("http://internal", {
        headers: { origin, "sec-fetch-site": "same-origin" },
      }))).toBe(true);
    }
    expect(isCrossSiteRequest(new Request("http://internal", {
      headers: { origin: "https://bao.example" },
    }))).toBe(false);
  });

  it("requires the configured origin for hardened OIDC", () => {
    vi.stubEnv("OPENBAO_UI_TRANSPORT", "hardened");
    vi.stubEnv("OPENBAO_UI_PUBLIC_URL", "");
    const req = new Request("http://internal", { headers: { "x-forwarded-host": "forwarded.example" } });
    expect(() => oidcOrigin(req)).toThrow("OPENBAO_UI_PUBLIC_URL");
    vi.stubEnv("OPENBAO_UI_PUBLIC_URL", "https://bao.example/ui2");
    expect(oidcOrigin(req)).toBe("https://bao.example");
  });

  it("requires browser provenance for cookie-backed mutations", () => {
    expect(isCrossSiteRequest(new Request("http://localhost", { headers: { cookie: "session=fixture" } }))).toBe(true);
  });
});
