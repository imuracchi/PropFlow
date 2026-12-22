import { describe, expect, it } from "vitest";
import { originalPagePath } from "./_core/publicPagePath";
describe("public page original pathname", () => {
  it.each([
    ["/public/recruitments", "/public/recruitments"],
    ["/public/recruitments/42?utm_source=sns", "/public/recruitments/42"],
    ["/public/property/1?source=test", "/public/property/1"],
    ["/public/properties?search=Tokyo", "/public/properties"],
    ["/", "/"],
  ])("preserves %s after Express wildcard mounting", (url, expected) => expect(originalPagePath(url)).toBe(expected));
});
