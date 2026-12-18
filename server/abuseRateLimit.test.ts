import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ getDb: vi.fn() }));
import { getDb } from "./db";
import { abuseLimits, enforceAbuseLimit, sourceAddress } from "./_core/abuseRateLimit";
describe("persistent abuse limits", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.unstubAllEnvs());
  it("uses the Railway ingress IP and refuses invalid header values", () => {
    vi.stubEnv("RAILWAY_PROJECT_ID", "test-project");
    expect(sourceAddress({ headers: { "x-real-ip": "192.0.2.5" }, ip: "192.0.2.9" })).toBe("192.0.2.5");
    expect(sourceAddress({ headers: { "x-real-ip": "fake, 192.0.2.5" }, ip: "192.0.2.9" })).toBe("192.0.2.9");
    vi.stubEnv("RAILWAY_PROJECT_ID", "");
    expect(sourceAddress({ headers: { "x-real-ip": "192.0.2.5" }, ip: "192.0.2.9" })).toBe("192.0.2.9");
  });
  it("normalizes IPv4 and ignores untrusted forwarded headers", () => {
    expect(sourceAddress({ ip: "::ffff:192.0.2.1", headers: { "x-forwarded-for": "fake" } } as any)).toBe("192.0.2.1");
    expect(sourceAddress({ socket: { remoteAddress: "192.0.2.2" }, headers: { "x-forwarded-for": "fake" } } as any)).toBe("192.0.2.2");
  });
  it("shares normalized account and recipient limits across different IPs and endpoints", () => {
    const first = abuseLimits("login", { ip: "192.0.2.1" }, " A@Example.com ");
    const other = abuseLimits("login", { ip: "192.0.2.2" }, "a@example.com");
    expect(first[1]).toEqual(other[1]);
    expect(first[0].key).not.toBe(other[0].key);
    expect(first.map(x => x.max)).toEqual([30, 10]);
    expect(first.every(x => /^[a-f0-9]{64}$/.test(x.key))).toBe(true);
  });
  it("applies a daily AI ceiling even across unrelated IPs", () => {
    expect(abuseLimits("card", { ip: "192.0.2.1" })[1]).toEqual(abuseLimits("card", { ip: "192.0.2.2" })[1]);
  });
  it("fails closed when the database is unavailable", async () => {
    vi.mocked(getDb).mockResolvedValue(null);
    await expect(enforceAbuseLimit("card", {})).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
  it("allows exactly the boundary and blocks the next attempt", async () => {
    const execute = vi.fn().mockResolvedValue([[]]);
    const transaction = vi.fn(async (fn: any) => fn({ execute }));
    vi.mocked(getDb).mockResolvedValue({ transaction } as any);
    // login without email has one IP dimension: 30 attempts per 15 minutes.
    execute.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ hits: 30 }]]);
    await expect(enforceAbuseLimit("login", {})).resolves.toBeUndefined();
    execute.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ hits: 31 }]]);
    await expect(enforceAbuseLimit("login", {})).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(transaction).toHaveBeenCalledTimes(2);
  });
  it("fails closed on SQL or migration errors", async () => {
    vi.mocked(getDb).mockResolvedValue({ transaction: vi.fn().mockRejectedValue(new Error("SQL unavailable")) } as any);
    await expect(enforceAbuseLimit("email", {}, "a@example.com")).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
});
