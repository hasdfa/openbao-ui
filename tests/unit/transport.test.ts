import { afterEach, describe, expect, it, vi } from "vitest";

import { isCrossSiteRequest } from "@/lib/csrf";
import { AttemptLimiter } from "@/lib/rate-limit";
import { oidcOrigin } from "@/lib/request-origin";
import { invasiveMode } from "@/lib/transport";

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

  it("uses validated forwarded host and scheme in compatibility mode", () => {
    vi.stubEnv("OPENBAO_UI_PUBLIC_URL", "");
    vi.stubEnv("OPENBAO_UI_TRANSPORT", "compatibility");
    const headers = { host: "internal:3000", "x-forwarded-host": "ui.example:8443", "x-forwarded-proto": "https" };
    const request = (extra = {}) => new Request("http://internal", { headers: { ...headers, ...extra } });
    expect(oidcOrigin(request())).toBe("https://ui.example:8443");
    expect(isCrossSiteRequest(request({ origin: "https://ui.example:8443" }))).toBe(false);
    expect(isCrossSiteRequest(request({ origin: "http://ui.example:8443" }))).toBe(true);
    const chained = { "x-forwarded-host": "ui.example:8443, edge.internal", "x-forwarded-proto": "https, http" };
    expect(oidcOrigin(request(chained))).toBe("https://ui.example:8443");
    expect(isCrossSiteRequest(request({ ...chained, origin: "https://ui.example:8443" }))).toBe(false);
    for (const host of ["evil@ui.example", "ui.example/path", "bad/host, edge.internal"]) {
      expect(() => oidcOrigin(request({ "x-forwarded-host": host }))).toThrow();
    }
    expect(() => oidcOrigin(request({ "x-forwarded-proto": "file, https" }))).toThrow();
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

describe("invasive mode", () => {
  it("defaults to managed and rejects unknown values", () => {
    vi.stubEnv("OPENBAO_UI_INVASIVE_MODE", undefined);
    expect(invasiveMode()).toBe("managed");
    vi.stubEnv("OPENBAO_UI_INVASIVE_MODE", "raw");
    expect(invasiveMode()).toBe("raw");
    vi.stubEnv("OPENBAO_UI_INVASIVE_MODE", "readonly");
    expect(() => invasiveMode()).toThrow("OPENBAO_UI_INVASIVE_MODE");
  });
});
