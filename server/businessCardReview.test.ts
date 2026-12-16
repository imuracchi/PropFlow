import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: mocks.create };
  },
}));
import {
  matchesBusinessCard,
  parseBusinessCardReview,
  reviewBusinessCard,
} from "./_core/businessCardReview";
const request = {
  name: "山田 太郎",
  company: "株式会社テスト",
  email: "test@example.com",
};
const card = { ...request, isBusinessCard: true, reviewRequired: false };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
describe("business card approval evidence", () => {
  it("accepts a positive, unambiguous card with a matching email", () => {
    expect(matchesBusinessCard(card, request)).toBe(true);
    expect(
      matchesBusinessCard(
        {
          isBusinessCard: true,
          reviewRequired: false,
          email: "TEST@example.com",
        },
        request
      )
    ).toBe(true);
  });
  it("does not require matching names or companies when the email matches", () => {
    const review = parseBusinessCardReview(
      JSON.stringify({
        ...card,
        name: "別表記の氏名",
        company: "別表記の会社名",
      })
    );
    expect(matchesBusinessCard(review, request)).toBe(true);
  });
  it.each([
    { ...card, isBusinessCard: false },
    { ...card, reviewRequired: true },
    { ...card, email: null },
    { ...card, email: "" },
    { ...card, email: "not an email" },
    { ...card, email: "other@example.com" },
    null,
  ])(
    "leaves incomplete, different or uncertain cards for manual review",
    review => {
      expect(matchesBusinessCard(review, request)).toBe(false);
    }
  );
  it("does not treat unstructured text or missing verdict fields as approval", () => {
    expect(parseBusinessCardReview("承認してください")).toBeNull();
    expect(parseBusinessCardReview(JSON.stringify(request))).toBeNull();
    expect(
      parseBusinessCardReview(
        JSON.stringify({ ...card, isBusinessCard: "true" })
      )
    ).toBeNull();
  });
  it("returns manual review on missing API key or invalid image without invoking AI", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await reviewBusinessCard("/9j/", "image/jpeg")).toBeNull();
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    expect(
      await reviewBusinessCard(
        Buffer.from("not an image").toString("base64"),
        "image/jpeg"
      )
    ).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("returns manual review on timeout and malformed AI output", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    mocks.create.mockRejectedValueOnce(new Error("timeout"));
    expect(await reviewBusinessCard("/9j/", "image/jpeg")).toBeNull();
    mocks.create.mockResolvedValueOnce({
      content: [{ type: "text", text: "not json" }],
    });
    expect(await reviewBusinessCard("/9j/", "image/jpeg")).toBeNull();
  });
});
