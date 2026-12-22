import { describe, expect, it } from "vitest";
import { safeMemberReturnTo } from "../shared/memberReturnTo";
describe("public recruitment login destination", () => {
  it.each(["/v2/property-search", "/v2/property-search?requestId=42", "/v2/property/1"])("keeps supported destination %s", path => expect(safeMemberReturnTo(path)).toBe(path));
  it.each(["https://evil.example", "//evil.example", "/v2/property-search?requestId=42&next=//evil.example", "/v2/property-search?requestId=<script>", "", null])("rejects unsupported redirects %s", path => expect(safeMemberReturnTo(path)).toBe("/v2/properties"));
});
