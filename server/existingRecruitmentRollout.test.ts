import { describe, expect, it, vi } from "vitest";
import { publishExistingRecruitmentsOnce } from "./_core/existingRecruitmentRollout";
describe("one-time existing recruitment publication", () => {
  function connection(claimed: boolean) {
    return { execute: vi.fn().mockResolvedValueOnce([{}]).mockResolvedValueOnce([{ affectedRows: claimed ? 1 : 0 }]).mockResolvedValueOnce([{ affectedRows: 3 }]), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn() };
  }
  it("publishes only live verified members' ongoing visible recruitments with an operator basis", async () => {
    const conn = connection(true);
    expect(await publishExistingRecruitmentsOnce(conn as any)).toEqual({ applied: true, updated: 3 });
    const sql = conn.execute.mock.calls[2][0];
    for (const condition of ["'active', 'negotiating'", "adminHidden = 0", "expiresAt > UTC_TIMESTAMP()", "u.status = 'active'", "u.verified = 1", "publicListingConsentVersion IS NULL", "'operator-rollout'", "publicListingConsentedAt = NULL"]) expect(sql).toContain(condition);
    expect(conn.commit).toHaveBeenCalledOnce(); expect(conn.rollback).not.toHaveBeenCalled();
  });
  it("does not republish withdrawn requests on any later startup", async () => {
    const conn = connection(false);
    expect(await publishExistingRecruitmentsOnce(conn as any)).toEqual({ applied: false, updated: 0 });
    expect(conn.execute).toHaveBeenCalledTimes(2);
  });
  it("rolls back both the marker and changes if the update fails", async () => {
    const conn = connection(true); conn.execute.mockReset().mockResolvedValueOnce([{}]).mockResolvedValueOnce([{ affectedRows: 1 }]).mockRejectedValueOnce(new Error("update failed"));
    await expect(publishExistingRecruitmentsOnce(conn as any)).rejects.toThrow("update failed");
    expect(conn.rollback).toHaveBeenCalledOnce(); expect(conn.commit).not.toHaveBeenCalled();
  });
});
