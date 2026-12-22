import { describe, expect, it } from "vitest";
import { PUBLIC_RECRUITMENT_CONSENT_VERSION, isPublicRecruitmentEligible, publicRecruitmentSummary, recruitmentShareText } from "../shared/publicRecruitment";
const now = new Date("2026-12-22T00:00:00Z");
const eligible = { publicListingConsent: 1, publicListingConsentVersion: PUBLIC_RECRUITMENT_CONSENT_VERSION, publicListingConsentedAt: now, status: "active", adminHidden: 0, expiresAt: new Date("2027-01-01T00:00:00Z"), ownerStatus: "active", ownerVerified: 1 };
describe("anonymous public recruitment", () => {
  it("only publishes a live verified member's explicitly consented recruitment", () => {
    expect(isPublicRecruitmentEligible(eligible, now)).toBe(true);
    expect(isPublicRecruitmentEligible({ ...eligible, status: "negotiating" }, now)).toBe(true);
  });
  it("accepts the operator rollout without recording fictitious member consent", () => {
    expect(isPublicRecruitmentEligible({ ...eligible, publicListingSource: "operator-rollout", publicListingConsentedAt: null }, now)).toBe(true);
    expect(isPublicRecruitmentEligible({ ...eligible, publicListingSource: "member", publicListingConsentedAt: null }, now)).toBe(false);
  });
  it("keeps SNS copy available without public publication and uses a login-required URL", () => {
    const row = publicRecruitmentSummary({ id: 42, areas: ["東京都"], propertyTypes: ["土地"] });
    const text = recruitmentShareText(row, false);
    expect(text).toContain("https://propflow.jp/v2/property-search?requestId=42");
    expect(text).not.toContain("/public/recruitments/");
    expect(text.split("\n")).toHaveLength(8);
  });
  it.each([
    { publicListingConsent: 0 }, { publicListingConsentVersion: "old-version" }, { publicListingConsentedAt: null },
    { status: "draft" }, { status: "closed" }, { adminHidden: 1 }, { expiresAt: now },
    { ownerStatus: "suspended" }, { ownerStatus: "pending" }, { ownerVerified: 0 },
  ])("withdraws publication for ineligible conditions %o", patch => {
    expect(isPublicRecruitmentEligible({ ...eligible, ...patch }, now)).toBe(false);
  });
  it("never leaks requester identity, free text or precise addresses into public responses or SNS text", () => {
    const raw = { id: 42, title: "山田太郎 山田不動産 090-1234-5678", areas: ["東京都渋谷区秘密町1-2-3", "神奈川県横浜市秘密町", "https://private.example", "山田太郎"], propertyTypes: ["土地", "一棟マンション", "山田不動産"], minPrice: 30000000, maxPrice: 100000000, minArea: 100, maxArea: null, notes: "private@example.com", conditions: { contact: "private@example.com" }, userId: 999, requesterName: "山田太郎", requesterCompany: "山田不動産", requesterEmail: "private@example.com", phone: "090-1234-5678", proposals: ["私信"] };
    const summary = publicRecruitmentSummary(raw);
    expect(summary.areas).toEqual(["東京都", "神奈川県"]);
    expect(summary.propertyTypes).toEqual(["土地", "一棟マンション"]);
    expect(Object.keys(summary).sort()).toEqual(["id", "title", "areas", "propertyTypes", "minPrice", "maxPrice", "minArea", "maxArea"].sort());
    const serialized = JSON.stringify(summary) + recruitmentShareText(summary);
    for (const secret of ["山田", "090-1234", "private@example", "秘密町", "userId", "requester", "私信"]) expect(serialized).not.toContain(secret);
    expect(recruitmentShareText(summary)).toContain("https://propflow.jp/public/recruitments/42");
    expect(recruitmentShareText(summary)).toContain("提案には会員登録・ログインが必要");
  });
  it("does not turn unknown custom areas into fabricated public locations", () => {
    const result = publicRecruitmentSummary({ id: 1, areas: ["秘密の顧客住所", "全国"], propertyTypes: ["custom"], minPrice: Infinity, maxPrice: -1, minArea: NaN });
    expect(result.areas).toEqual(["全国"]);
    expect(result.propertyTypes).toEqual([]);
    expect([result.minPrice, result.maxPrice, result.minArea]).toEqual([null, null, null]);
    expect(result.title).not.toContain("秘密");
  });
});
