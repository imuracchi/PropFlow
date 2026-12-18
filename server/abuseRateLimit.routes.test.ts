import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
vi.mock("./_core/abuseRateLimit", () => ({ enforceAbuseLimit: vi.fn(), sourceAddress: vi.fn().mockReturnValue("192.0.2.1") }));
vi.mock("./db", () => ({ getUserByEmail: vi.fn(), createRegistrationRequest: vi.fn(), getPublicSnsPropertyById: vi.fn(), getExternalFileShare: vi.fn(), updateUserBusinessCard: vi.fn() }));
vi.mock("./_core/mail", () => ({ sendMail: vi.fn() }));
import { enforceAbuseLimit } from "./_core/abuseRateLimit";
import * as db from "./db";
import { sendMail } from "./_core/mail";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
const context = { user: null, req: { headers: {}, ip: "192.0.2.1" }, res: {} } as unknown as TrpcContext;
describe("rate limits run before side effects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(enforceAbuseLimit).mockRejectedValue(new TRPCError({ code: "TOO_MANY_REQUESTS" }));
  });
  it.each(["login", "requestPasswordReset"] as const)("blocks %s before database access or sending", async name => {
    const caller = appRouter.createCaller(context);
    await expect(caller.auth[name]({ email: "test@example.com", password: "password" })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(db.getUserByEmail).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });
  it("blocks OCR before a paid API request", async () => {
    await expect(appRouter.createCaller(context).auth.readBusinessCard({ imageBase64: "test" })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(enforceAbuseLimit).toHaveBeenCalledWith("card", context.req, undefined);
  });
  it("blocks registration before saving the request", async () => {
    await expect(appRouter.createCaller(context).registrationRequest.submit({ email: "test@example.com", name: "Test", company: "Test", businessCardBase64: "test", businessCardMimeType: "image/jpeg", acceptedTerms: true })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(db.createRegistrationRequest).not.toHaveBeenCalled();
  });
  it("blocks public document emails before issuing a link", async () => {
    await expect(appRouter.createCaller(context).property.requestPublicDocument({ propertyId: 1, email: "test@example.com", acceptedNotice: true, acceptedTransactionNotice: true })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(db.getPublicSnsPropertyById).not.toHaveBeenCalled();
  });
  it("blocks shared document emails before looking up a share", async () => {
    await expect(appRouter.createCaller(context).externalFileShare.requestDownloadLink({ token: "a".repeat(48), email: "test@example.com", acceptedProhibitions: true })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(db.getExternalFileShare).not.toHaveBeenCalled();
  });
  it("blocks repeated card approval emails before modifying the member", async () => {
    const caller = appRouter.createCaller({ ...context, user: { id: 7, role: "user" } as any });
    await expect(caller.auth.saveBusinessCard({ businessCardBase64: "test" })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(db.updateUserBusinessCard).not.toHaveBeenCalled();
  });
});
