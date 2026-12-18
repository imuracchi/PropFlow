import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ getDb: vi.fn(), getUserById: vi.fn() }));
vi.mock("./_core/auth", () => ({ hashPassword: vi.fn().mockResolvedValue("new-hash"), verifyPassword: vi.fn().mockResolvedValue(true) }));
vi.mock("./_core/abuseRateLimit", () => ({ enforceAbuseLimit: vi.fn() }));
vi.mock("./_core/mail", () => ({ sendMail: vi.fn().mockResolvedValue(true) }));
import { MySqlDialect } from "drizzle-orm/mysql-core";
import * as db from "./db";
import { verifyPassword } from "./_core/auth";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
const user = { id: 7, openId: "test", role: "user", status: "active", email: "test@example.invalid", passwordHash: "old-hash", sessionVersion: 2, resetTokenExpiresAt: new Date(Date.now() + 3600000) } as any;
describe("password changes atomically revoke all prior logins", () => {
  const where = vi.fn();
  const set = vi.fn();
  const clearCookie = vi.fn();
  const context = { user, req: { protocol: "https", headers: {} }, res: { clearCookie } } as unknown as TrpcContext;
  beforeEach(() => {
    vi.clearAllMocks();
    where.mockResolvedValue([{ affectedRows: 1 }]);
    set.mockReturnValue({ where });
    vi.mocked(verifyPassword).mockResolvedValue(true);
    vi.mocked(db.getUserById).mockResolvedValue({ ...user });
    vi.mocked(db.getDb).mockResolvedValue({ update: () => ({ set }), select: () => ({ from: () => ({ where: () => ({ limit: async () => [user] }) }) }) } as any);
  });
  function expectRevocation() {
    const values = set.mock.calls[0][0];
    expect(values.passwordHash).toBe("new-hash");
    expect(values.resetToken).toBeNull();
    expect(values.resetTokenExpiresAt).toBeNull();
    expect(new MySqlDialect().sqlToQuery(values.sessionVersion).sql).toMatch(/sessionVersion.*\+ 1/);
  }
  it("revokes sessions and clears the current cookie after a password change", async () => {
    expect(await appRouter.createCaller(context).auth.changePassword({ currentPassword: "old-password", newPassword: "new-password" })).toEqual({ success: true });
    expectRevocation(); expect(clearCookie).toHaveBeenCalled();
    expect(new MySqlDialect().sqlToQuery(where.mock.calls[0][0]).params).toContain("old-hash");
  });
  it("does not modify the account when the current password is wrong", async () => {
    vi.mocked(verifyPassword).mockResolvedValue(false);
    expect(await appRouter.createCaller(context).auth.changePassword({ currentPassword: "wrong-password", newPassword: "new-password" })).toMatchObject({ success: false });
    expect(set).not.toHaveBeenCalled(); expect(clearCookie).not.toHaveBeenCalled();
  });
  it("revokes sessions when a password reset link is redeemed", async () => {
    expect(await appRouter.createCaller({ ...context, user: null }).auth.resetPassword({ token: "synthetic-token", password: "new-password" })).toEqual({ success: true });
    expectRevocation();
    const query = new MySqlDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.params).toContain("synthetic-token");
    expect(query.sql).toContain("resetTokenExpiresAt");
  });
  it("rejects a reset link that was consumed concurrently", async () => {
    where.mockResolvedValue([{ affectedRows: 0 }]);
    expect(await appRouter.createCaller({ ...context, user: null }).auth.resetPassword({ token: "synthetic-token", password: "new-password" })).toMatchObject({ success: false });
  });
  it("revokes sessions when an administrator reissues a password", async () => {
    expect(await appRouter.createCaller({ ...context, user: { ...user, role: "admin" } }).admin.resendWelcomeEmail({ userId: 7, password: "new-password" })).toMatchObject({ success: true });
    expectRevocation();
  });
});
