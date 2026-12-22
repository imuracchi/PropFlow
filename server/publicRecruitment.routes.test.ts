import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ listPublicPropertySearchRequests: vi.fn(), countActivePropertySearchRequests: vi.fn(), createPropertySearchRequest: vi.fn(), updatePropertySearchRequest: vi.fn(), logActivity: vi.fn() }));
import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
const anonymous = { user: null, req: { headers: {} }, res: { setHeader: vi.fn() } } as TrpcContext;
const member = { ...anonymous, user: { id: 7, verified: 1, role: "user" } } as TrpcContext;
const input = { title: "会員内の募集名", areas: ["東京都"], propertyTypes: ["土地"], anonymous: true, status: "active" as const };
describe("public recruitment routes and consent", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(db.listPublicPropertySearchRequests).mockResolvedValue([]);
    vi.mocked(db.countActivePropertySearchRequests).mockResolvedValue(0);
    vi.mocked(db.createPropertySearchRequest).mockResolvedValue(42);
    vi.mocked(db.updatePropertySearchRequest).mockResolvedValue(true);
    vi.mocked(db.logActivity).mockResolvedValue(undefined);
  });
  it("allows unauthenticated public summaries but keeps member details protected", async () => {
    const caller = appRouter.createCaller(anonymous);
    expect(await caller.propertySearch.publicList()).toEqual([]);
    expect(await caller.propertySearch.publicDetail({ id: 42 })).toBeNull();
    await expect(caller.propertySearch.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.propertySearch.create(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("defaults new submissions to member-only and strips forged consent metadata", async () => {
    await appRouter.createCaller(member).propertySearch.create({ ...input, publicListingConsentedAt: "forged", publicListingConsentVersion: "forged" } as any);
    const [owner, data] = vi.mocked(db.createPropertySearchRequest).mock.calls[0];
    expect(owner).toBe(7); expect(data.publicListingConsent).toBe(false);
    expect(data).not.toHaveProperty("publicListingConsentedAt");
    expect(data).not.toHaveProperty("publicListingConsentVersion");
  });
  it("accepts the member's explicit opt-in without changing anonymous identity settings", async () => {
    await appRouter.createCaller(member).propertySearch.create({ ...input, anonymous: false, publicListingConsent: true });
    expect(db.createPropertySearchRequest).toHaveBeenCalledWith(7, expect.objectContaining({ anonymous: false, publicListingConsent: true }));
  });
  it("persists publication withdrawal through the owner-scoped edit", async () => {
    await appRouter.createCaller(member).propertySearch.updateDraft({ id: 42, ...input, publicListingConsent: false });
    expect(db.updatePropertySearchRequest).toHaveBeenCalledWith(42, 7, expect.objectContaining({ publicListingConsent: false }));
  });
  it("does not allow unverified members to publish", async () => {
    await expect(appRouter.createCaller({ ...member, user: { ...member.user!, verified: 0 } }).propertySearch.create({ ...input, publicListingConsent: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.createPropertySearchRequest).not.toHaveBeenCalled();
  });
});
