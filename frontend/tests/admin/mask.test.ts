import { describe, expect, it } from "vitest";
import { maskEmail, parseAdminPagination } from "@/lib/admin/helpers";

describe("maskEmail and pagination helpers", () => {
  it("masks normal email addresses to first char + ***@domain", () => {
    expect(maskEmail("john@gmail.com")).toBe("j***@gmail.com");
    expect(maskEmail("  alice.smith@driftmap.in ")).toBe("a***@driftmap.in");
  });

  it("shows *** only before @ when local part is a single character", () => {
    expect(maskEmail("j@gmail.com")).toBe("***@gmail.com");
    expect(maskEmail("a@example.org")).toBe("***@example.org");
  });

  it("returns empty string for empty/null/undefined inputs", () => {
    expect(maskEmail("")).toBe("");
    expect(maskEmail("   ")).toBe("");
    expect(maskEmail(null)).toBe("");
    expect(maskEmail(undefined)).toBe("");
  });

  it("masks addresses with no @ sign without exposing the string", () => {
    expect(maskEmail("not-an-email")).toBe("***");
    expect(maskEmail("x")).toBe("***");
  });

  it("caps admin pagination take at 50 and defaults to 25", () => {
    expect(parseAdminPagination()).toEqual({ page: 1, pageSize: 25, take: 25, skip: 0 });
    expect(parseAdminPagination("2", "500")).toEqual({ page: 2, pageSize: 50, take: 50, skip: 50 });
    expect(parseAdminPagination("-3", "0")).toEqual({ page: 1, pageSize: 25, take: 25, skip: 0 });
  });
});
