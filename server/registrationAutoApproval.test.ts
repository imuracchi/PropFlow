import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./_core/abuseRateLimit", () => ({ enforceAbuseLimit: vi.fn() }));
vi.mock("./db", () => ({
  getUserByEmail: vi.fn(),
  listRegistrationRequests: vi.fn(),
  createRegistrationRequest: vi.fn(),
}));
vi.mock("./_core/businessCardReview", async importOriginal => ({
  ...(await importOriginal<typeof import("./_core/businessCardReview")>()),
  reviewBusinessCard: vi.fn(),
}));
vi.mock("./_core/registrationApproval", () => ({
  approveRegistration: vi.fn(),
}));
vi.mock("./_core/mail", () => ({ sendMail: vi.fn() }));
import * as db from "./db";
import { reviewBusinessCard } from "./_core/businessCardReview";
import { approveRegistration } from "./_core/registrationApproval";
import { sendMail } from "./_core/mail";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
const input = {
  name: "山田 太郎",
  company: "株式会社テスト",
  email: "test@example.com",
  businessCardBase64: "/9j/",
  businessCardMimeType: "image/jpeg" as const,
  acceptedTerms: true as const,
};
const context = {
  user: null,
  req: { headers: {}, protocol: "https" },
  res: {},
} as TrpcContext;
describe("registration submission auto approval", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(db.getUserByEmail).mockResolvedValue(undefined);
    vi.mocked(db.listRegistrationRequests).mockResolvedValue([]);
    vi.mocked(db.createRegistrationRequest).mockResolvedValue(42);
    vi.mocked(sendMail).mockResolvedValue(true);
    vi.mocked(approveRegistration).mockResolvedValue({
      success: true,
      emailSent: true,
    });
  });
  it("approves matching server-reviewed cards and omits the waiting-for-review email", async () => {
    vi.mocked(reviewBusinessCard).mockResolvedValue({
      ...input,
      isBusinessCard: true,
      reviewRequired: false,
    });
    expect(
      await appRouter.createCaller(context).registrationRequest.submit(input)
    ).toMatchObject({ success: true, autoApproved: true, emailSent: true });
    expect(approveRegistration).toHaveBeenCalledWith(42);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendMail).mock.calls[0][0]).toBe("propflow@gspec.me");
  });
  it.each([
    null,
    { ...input, isBusinessCard: false, reviewRequired: false },
    { ...input, isBusinessCard: true, reviewRequired: true },
    {
      ...input,
      isBusinessCard: true,
      reviewRequired: false,
      email: "different@example.com",
    },
  ])(
    "leaves uncertain, non-card or mismatching input pending",
    async review => {
      vi.mocked(reviewBusinessCard).mockResolvedValue(review);
      expect(
        await appRouter.createCaller(context).registrationRequest.submit(input)
      ).toMatchObject({ success: true, autoApproved: false });
      expect(db.createRegistrationRequest).toHaveBeenCalled();
      expect(approveRegistration).not.toHaveBeenCalled();
      expect(sendMail).toHaveBeenCalledTimes(2);
    }
  );
  it("retains the saved request for operator review when account creation fails", async () => {
    vi.mocked(reviewBusinessCard).mockResolvedValue({
      ...input,
      isBusinessCard: true,
      reviewRequired: false,
    });
    vi.mocked(approveRegistration).mockRejectedValue(
      new Error("transaction rolled back")
    );
    expect(
      await appRouter.createCaller(context).registrationRequest.submit(input)
    ).toMatchObject({ success: true, autoApproved: false });
  });
  it("does not claim welcome email delivery when the approval helper reports failure", async () => {
    vi.mocked(reviewBusinessCard).mockResolvedValue({
      ...input,
      isBusinessCard: true,
      reviewRequired: false,
    });
    vi.mocked(approveRegistration).mockResolvedValue({
      success: true,
      emailSent: false,
    });
    expect(
      await appRouter.createCaller(context).registrationRequest.submit(input)
    ).toMatchObject({ success: true, autoApproved: true, emailSent: false });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
  it("requires legal consent and rejects duplicates before AI or account creation", async () => {
    await expect(
      appRouter
        .createCaller(context)
        .registrationRequest.submit({ ...input, acceptedTerms: false } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    vi.mocked(db.getUserByEmail).mockResolvedValue({ id: 1 } as any);
    expect(
      (await appRouter.createCaller(context).registrationRequest.submit(input))
        .success
    ).toBe(false);
    expect(reviewBusinessCard).not.toHaveBeenCalled();
    expect(db.createRegistrationRequest).not.toHaveBeenCalled();
  });
  it("does not let an anonymous caller invoke manual approval", async () => {
    await expect(
      appRouter
        .createCaller(context)
        .admin.approveRegistrationRequest({ id: 42 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(approveRegistration).not.toHaveBeenCalled();
  });
});
