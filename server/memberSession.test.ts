import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./_core/env", () => ({ ENV: { cookieSecret: "synthetic-session-test-secret-only" } }));
vi.mock("./db", () => ({ getUserById: vi.fn(), updateLastActiveAt: vi.fn() }));
import express, { type Request } from "express";
import { createServer } from "node:http";
import { SignJWT } from "jose";
import { getUserById } from "./db";
import { createSessionToken, verifySessionToken } from "./_core/auth";
import { getAuthenticatedMember, registerMemberFileProtection } from "./_core/memberSession";
import { createContext } from "./_core/context";
const user = { id: 7, openId: "test-open-id", status: "active", sessionVersion: 0, lastActiveAt: new Date() } as any;
const request = (token: string) => ({ headers: { cookie: `app_session_id=${token}` } }) as Request;
describe("member session revocation", () => {
  beforeEach(() => { vi.resetAllMocks(); vi.mocked(getUserById).mockResolvedValue({ ...user }); });
  it("accepts active members with the matching session version", async () => {
    const req = request(await createSessionToken(7, user.openId, 0));
    expect((await getAuthenticatedMember(req))?.id).toBe(7);
    expect((await createContext({ req, res: {} } as any)).user?.id).toBe(7);
  });
  it("rejects every previously issued token after the version changes", async () => {
    const tokens = await Promise.all([createSessionToken(7, user.openId), createSessionToken(7, user.openId)]);
    vi.mocked(getUserById).mockResolvedValue({ ...user, sessionVersion: 1 });
    for (const token of tokens) expect(await getAuthenticatedMember(request(token))).toBeNull();
    expect((await getAuthenticatedMember(request(await createSessionToken(7, user.openId, 1))))?.id).toBe(7);
  });
  it("preserves legacy logins at version zero and revokes them after a password change", async () => {
    const token = await new SignJWT({ userId: 7, openId: user.openId }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode("synthetic-session-test-secret-only"));
    expect((await getAuthenticatedMember(request(token)))?.id).toBe(7);
    vi.mocked(getUserById).mockResolvedValue({ ...user, sessionVersion: 1 });
    expect(await getAuthenticatedMember(request(token))).toBeNull();
  });
  it.each(["pending", "suspended"])("rejects %s members even with a signed token", async status => {
    vi.mocked(getUserById).mockResolvedValue({ ...user, status });
    expect(await getAuthenticatedMember(request(await createSessionToken(7, user.openId)))).toBeNull();
  });
  it("rejects deleted members and mismatched identity", async () => {
    const token = await createSessionToken(7, "different-open-id");
    expect(await getAuthenticatedMember(request(token))).toBeNull();
    vi.mocked(getUserById).mockResolvedValue(undefined);
    expect(await getAuthenticatedMember(request(token))).toBeNull();
  });
  it("rejects invalid signatures and malformed revocation versions", async () => {
    expect(await verifySessionToken("invalid")).toBeNull();
    const token = await createSessionToken(7, user.openId, -1);
    expect(await verifySessionToken(token)).toBeNull();
  });
});

describe("all protected binary routes", () => {
  let server: ReturnType<typeof createServer>;
  let base: string;
  let resources: number;
  beforeEach(async () => {
    vi.resetAllMocks(); resources = 0;
    vi.mocked(getUserById).mockResolvedValue({ ...user });
    const app = express(); registerMemberFileProtection(app);
    app.use((_req, res) => { resources++; res.send("synthetic resource"); });
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterEach(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const routes = [ ["GET", "/api/dm-attachments/1"], ["GET", "/api/files/raw/1"], ["GET", "/api/properties/1/files.zip"], ["POST", "/api/generate-pdf"] ];
  it.each(routes)("blocks suspended or revoked sessions on %s %s before resource access", async (method, path) => {
    const token = await createSessionToken(7, user.openId);
    for (const fields of [{ status: "suspended" }, { sessionVersion: 1 }]) {
      vi.mocked(getUserById).mockResolvedValue({ ...user, ...fields });
      const res = await fetch(base + path, { method, headers: { cookie: `app_session_id=${token}` } });
      expect(res.status).toBe(401);
    }
    expect(resources).toBe(0);
  });
  it("allows an active current session without caching the protected response", async () => {
    const token = await createSessionToken(7, user.openId);
    const res = await fetch(base + routes[0][1], { headers: { cookie: `app_session_id=${token}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(resources).toBe(1);
  });
  it("fails closed on database errors", async () => {
    vi.mocked(getUserById).mockRejectedValue(new Error("DB unavailable"));
    const token = await createSessionToken(7, user.openId);
    expect((await fetch(base + routes[0][1], { headers: { cookie: `app_session_id=${token}` } })).status).toBe(503);
    expect(resources).toBe(0);
  });
});
