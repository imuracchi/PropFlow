import { describe, expect, it, vi, beforeEach } from "vitest";
import { recruitmentExpiry } from "../shared/recruitmentExpiry";
import { extendRecruitmentsOnce } from "./_core/recruitmentExpiryRollout";
const mocks = vi.hoisted(() => ({ execute: vi.fn(), end: vi.fn(), send: vi.fn() }));
vi.mock("mysql2/promise", () => ({ default: { createConnection: vi.fn(async () => ({ execute: mocks.execute, end: mocks.end })) } }));
vi.mock("./_core/mail", () => ({ sendMail: mocks.send }));
import { sendRecruitmentExpiryNotices, expiryNoticeHtml } from "./_core/recruitmentExpiryNotice";
describe("recruitment calendar expiry", () => {
  it("uses two calendar months and clamps month-end without overflow", () => {
    expect(recruitmentExpiry(new Date("2026-12-22T01:00:00Z")).toISOString()).toBe("2027-02-22T01:00:00.000Z");
    expect(recruitmentExpiry(new Date("2026-12-31T01:00:00Z")).toISOString()).toBe("2027-02-28T01:00:00.000Z");
    expect(recruitmentExpiry(new Date("2026-12-30T16:00:00Z")).toISOString()).toBe("2027-02-27T16:00:00.000Z");
  });
  it("extends only the two authorized original dates and never repeats", async () => {
    const conn = { execute: vi.fn().mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{ affectedRows: 2 }]).mockResolvedValueOnce([{}]), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn() };
    expect(await extendRecruitmentsOnce(conn as any)).toEqual({ applied: true, updated: 2 });
    const update = conn.execute.mock.calls[1][0];
    for (const guard of ["INTERVAL 1 MONTH", "id = 1 AND userId = 110", "id = 2 AND userId = 118", "2026-12-05 13:21:37", "2026-12-11 09:00:06"]) expect(update).toContain(guard);
    conn.execute.mockReset().mockResolvedValueOnce([{ affectedRows: 0 }]);
    expect(await extendRecruitmentsOnce(conn as any)).toEqual({ applied: false, updated: 0 });
    expect(conn.execute).toHaveBeenCalledOnce();
  });
  it("rolls back extension marker on failure", async () => {
    const conn = { execute: vi.fn().mockResolvedValueOnce([{ affectedRows: 1 }]).mockRejectedValueOnce(Error("failed")), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn() };
    await expect(extendRecruitmentsOnce(conn as any)).rejects.toThrow("failed");
    expect(conn.rollback).toHaveBeenCalledOnce(); expect(conn.commit).not.toHaveBeenCalled();
  });
});
describe("seven-day expiry notice", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  const row = { id: 42, title: '<script>secret</script>', expiresAt: new Date("2027-01-05T13:00:00Z"), email: "fixture@example.invalid" };
  it("selects only due live requests, claims before sending and records acceptance", async () => {
    mocks.execute.mockResolvedValueOnce([[row]]).mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{}]);
    mocks.send.mockResolvedValueOnce(true);
    const now = new Date("2026-12-29T13:00:00Z");
    expect(await sendRecruitmentExpiryNotices(now)).toEqual({ skipped: false, sent: 1 });
    expect(mocks.execute.mock.calls[0][1]).toEqual([now, row.expiresAt]);
    expect(mocks.execute.mock.calls[0][0]).toContain("n.requestId IS NULL");
    expect(mocks.execute.mock.calls[2][1]).toEqual(["sent", 42, row.expiresAt]);
    const html = mocks.send.mock.calls[0][2]; expect(html).toContain("&lt;script&gt;"); expect(html).not.toContain("<script>");
    expect(html).toContain("requestId=42"); expect(html).toContain("2027年1月5日");
  });
  it("does not send if another process already claimed this request and expiry", async () => {
    mocks.execute.mockResolvedValueOnce([[row]]).mockResolvedValueOnce([{ affectedRows: 0 }]);
    expect((await sendRecruitmentExpiryNotices()).sent).toBe(0); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("retains failed attempts without blindly resending", async () => {
    mocks.execute.mockResolvedValueOnce([[row]]).mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{}]); mocks.send.mockResolvedValueOnce(false);
    expect((await sendRecruitmentExpiryNotices()).sent).toBe(0);
    expect(mocks.execute.mock.calls[2][1][0]).toBe("failed");
  });
});
