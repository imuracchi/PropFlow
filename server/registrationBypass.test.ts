import { describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ createUser: vi.fn(), getUserByEmail: vi.fn(), createRegistrationToken: vi.fn(), getRegistrationToken: vi.fn() }));
vi.mock("./_core/mail", () => ({ sendMail: vi.fn() }));
import * as db from "./db";
import { sendMail } from "./_core/mail";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
const context = { user: null, req: { headers: {}, protocol: "https" }, res: {} } as TrpcContext;
describe("registration cannot bypass business card review", () => {
  it("closes direct signup even when a card is supplied", async () => {
    for (const businessCardBase64 of [undefined, "fake-card"]) {
      expect(await appRouter.createCaller(context).auth.registerDirect({ email: "audit@example.com", password: "test-password", name: "Test", company: "Test", acceptedTerms: true, businessCardBase64 })).toMatchObject({ success: false });
    }
    expect(db.createUser).not.toHaveBeenCalled();
  });
  it("does not issue unrestricted registration emails or tokens", async () => {
    expect(await appRouter.createCaller(context).auth.sendRegistrationEmail({ email: "audit@example.com" })).toMatchObject({ success: false });
    expect(db.createRegistrationToken).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });
  it("does not redeem any legacy registration token", async () => {
    expect(await appRouter.createCaller(context).auth.register({ token: "previously-valid-token", password: "test-password", name: "Test", company: "Test", acceptedTerms: true })).toMatchObject({ success: false });
    expect(db.getRegistrationToken).not.toHaveBeenCalled();
    expect(db.createUser).not.toHaveBeenCalled();
    expect(await appRouter.createCaller(context).auth.verifyToken({ token: "previously-valid-token" })).toMatchObject({ valid: false });
  });
  it("requires a card for administrator proxy registration too", async () => {
    const caller = appRouter.createCaller({ ...context, user: { id: 1, role: "admin" } as any });
    await expect(caller.admin.createUser({ email: "audit@example.com", password: "test-password" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createUser).not.toHaveBeenCalled();
  });
});
