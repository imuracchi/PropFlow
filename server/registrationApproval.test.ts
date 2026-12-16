import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({
  completeRegistrationAccount: vi.fn(),
  getRegistrationRequest: vi.fn(),
  logActivity: vi.fn(),
}));
vi.mock("./_core/mail", () => ({ sendMail: vi.fn() }));
vi.mock("./_core/auth", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashed-random-password"),
}));
import * as db from "./db";
import { sendMail } from "./_core/mail";
import { approveRegistration } from "./_core/registrationApproval";
const request = {
  id: 9,
  email: "test@example.com",
  name: "<テスト>",
  sourcePropertyId: 123,
} as any;
describe("registration approval delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.logActivity).mockResolvedValue(undefined);
    vi.mocked(db.completeRegistrationAccount).mockResolvedValue({
      request,
      userId: 99,
    });
    vi.mocked(sendMail).mockResolvedValue(true);
  });
  it("emails login details once after the request is atomically completed", async () => {
    expect(await approveRegistration(9)).toEqual({
      success: true,
      emailSent: true,
    });
    expect(db.completeRegistrationAccount).toHaveBeenCalledWith(
      9,
      { openId: expect.any(String), passwordHash: "hashed-random-password" },
      undefined
    );
    expect(sendMail).toHaveBeenCalledWith(
      "test@example.com",
      expect.any(String),
      expect.stringContaining("&lt;テスト&gt;"),
      expect.any(Object)
    );
    expect(vi.mocked(sendMail).mock.calls[0][2]).toContain(
      "%2Fv2%2Fproperty%2F123"
    );
  });
  it("does not send for an already processed request or duplicate account", async () => {
    vi.mocked(db.completeRegistrationAccount).mockResolvedValue(null);
    expect((await approveRegistration(9)).success).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });
  it("preserves manual approval and records the reviewing administrator", async () => {
    vi.mocked(db.getRegistrationRequest).mockResolvedValue({
      ...request,
      phone: "03-0000-1234",
    });
    expect(await approveRegistration(9, 7)).toEqual({
      success: true,
      emailSent: true,
    });
    expect(db.completeRegistrationAccount).toHaveBeenCalledWith(
      9,
      expect.any(Object),
      7
    );
    expect(vi.mocked(sendMail).mock.calls[0][2]).toContain("00001234");
  });
  it("reports email failure after account creation without retrying account creation", async () => {
    vi.mocked(sendMail).mockRejectedValue(new Error("transport"));
    expect(await approveRegistration(9)).toEqual({
      success: true,
      emailSent: false,
    });
    expect(db.completeRegistrationAccount).toHaveBeenCalledTimes(1);
  });
});
