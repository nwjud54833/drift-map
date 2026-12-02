import { describe, expect, it } from "vitest";
import { buildFocusPermalink, findFindingIndexByFocusPath, parseFocusPathParam } from "@/lib/workbench/focus-permalink";

describe("focusPath permalinks", () => {
  it("parses valid focusPath params and rejects empty or oversized values", () => {
    expect(parseFocusPathParam(" /customer/email ")).toBe("/customer/email");
    expect(parseFocusPathParam("")).toBeNull();
    expect(parseFocusPathParam("   ")).toBeNull();
    expect(parseFocusPathParam(null)).toBeNull();
    expect(parseFocusPathParam("x".repeat(2049))).toBeNull();
  });

  it("builds a permalink preserving existing query params such as review links and view", () => {
    const reviewUrl = buildFocusPermalink(
      "https://driftmap.in/workbench?review=z.payload123&view=table",
      "/items/*/sku",
    );
    const parsedReview = new URL(reviewUrl);
    expect(parsedReview.searchParams.get("review")).toBe("z.payload123");
    expect(parsedReview.searchParams.get("view")).toBe("table");
    expect(parsedReview.searchParams.get("focusPath")).toBe("/items/*/sku");

    const localUrl = buildFocusPermalink(
      "https://driftmap.in/workbench?focusPath=%2Fold",
      "/customer/email",
    );
    expect(new URL(localUrl).searchParams.get("focusPath")).toBe("/customer/email");
  });

  it("matches findings by exact pointer, id, normalized slashes, or case-insensitive fallback", () => {
    const findings = [
      { id: "f-1", pointer: "/orderId" },
      { id: "f-2", pointer: "/customer/email" },
      { id: "f-3", pointer: "/items/*/sku" },
    ];

    expect(findFindingIndexByFocusPath(findings, "/customer/email")).toBe(1);
    expect(findFindingIndexByFocusPath(findings, "f-3")).toBe(2);
    expect(findFindingIndexByFocusPath(findings, "customer/email/")).toBe(1);
    expect(findFindingIndexByFocusPath(findings, "/CUSTOMER/EMAIL")).toBe(1);
    expect(findFindingIndexByFocusPath(findings, "/nonexistent")).toBe(-1);
    expect(findFindingIndexByFocusPath([], "/customer/email")).toBe(-1);
  });
});
