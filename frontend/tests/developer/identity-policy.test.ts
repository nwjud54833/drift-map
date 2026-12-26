import { describe, expect, it } from "vitest";
import {
  DEVELOPER_SCOPES,
  TOKEN_POLICY,
  TOKEN_PREFIX,
  VSCODE_CALLBACK_URI,
  computeS256Challenge,
  constantTimeEqual,
  digestSecret,
  generateOpaqueToken,
  generateUserCode,
  hasAllScopes,
  isAllowedRedirectUri,
  normalizeScopes,
  normalizeUserCode,
  redactTokensInText,
  sanitizeLabel,
  verifyPkceS256,
} from "@/lib/developer/identity-policy";

describe("developer identity policy", () => {
  it("enforces centralized token lifetimes and prefixes", () => {
    expect(TOKEN_POLICY.accessTtlSeconds).toBe(900);
    expect(TOKEN_POLICY.refreshSessionTtlSeconds).toBe(30 * 86400);
    expect(TOKEN_POLICY.authCodeTtlSeconds).toBe(60);
    expect(TOKEN_POLICY.deviceCodeTtlSeconds).toBe(600);
    expect(TOKEN_POLICY.patDefaultTtlDays).toBe(30);
    expect(TOKEN_POLICY.patMaxTtlDays).toBe(365);

    const token = generateOpaqueToken(TOKEN_PREFIX.pat);
    expect(token.startsWith("dmp_")).toBe(true);
    expect(digestSecret(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(redactTokensInText(`error using ${token}`)).toBe("error using dmp_[REDACTED]");
  });

  it("strictly allowlists loopback CLI callbacks and exact VS Code URI", () => {
    expect(isAllowedRedirectUri("http://127.0.0.1:43210/callback", "cli")).toBe(true);
    expect(isAllowedRedirectUri("http://[::1]:50123/callback", "cli")).toBe(true);
    expect(isAllowedRedirectUri("https://evil.example/callback", "cli")).toBe(false);
    expect(isAllowedRedirectUri("http://127.0.0.1:43210/other", "cli")).toBe(false);
    expect(isAllowedRedirectUri("http://127.0.0.1:80/callback", "cli")).toBe(false);
    expect(isAllowedRedirectUri("http://user:pass@127.0.0.1:43210/callback", "cli")).toBe(false);
    expect(isAllowedRedirectUri("http://127.0.0.1:43210/callback?x=1", "cli")).toBe(false);
    expect(isAllowedRedirectUri("http://127.0.0.1:43210/callback#frag", "cli")).toBe(false);
    expect(isAllowedRedirectUri("http://0.0.0.0:43210/callback", "cli")).toBe(false);

    expect(isAllowedRedirectUri(VSCODE_CALLBACK_URI, "vscode")).toBe(true);
    expect(isAllowedRedirectUri("vscode://evil.ext/auth-callback", "vscode")).toBe(false);
    expect(isAllowedRedirectUri("http://127.0.0.1:43210/callback", "vscode")).toBe(false);
  });

  it("verifies PKCE S256 challenges and rejects mismatches or weak verifiers", () => {
    const verifier = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._~-";
    const challenge = computeS256Challenge(verifier);
    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256(verifier + "x", challenge)).toBe(false);
    expect(verifyPkceS256("short", challenge)).toBe(false);
    expect(constantTimeEqual("same", "same")).toBe(true);
    expect(constantTimeEqual("same", "diff")).toBe(false);
    expect(constantTimeEqual("short", "longer")).toBe(false);
  });

  it("validates scopes and device user codes safely", () => {
    expect(normalizeScopes(["profile:read", "workspaces:read", "profile:read"])).toEqual([
      "profile:read",
      "workspaces:read",
    ]);
    expect(normalizeScopes(["admin:all"])).toBeNull();
    expect(normalizeScopes([])).toBeNull();
    expect(hasAllScopes(DEVELOPER_SCOPES, ["contracts:read", "monitors:write"])).toBe(true);
    expect(hasAllScopes(["profile:read"], ["contracts:write"])).toBe(false);

    const code = generateUserCode();
    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/);
    expect(normalizeUserCode(code.toLowerCase().replace("-", " "))).toBe(code);
    expect(normalizeUserCode("0O1I-LLLL")).toBeNull();
    expect(sanitizeLabel("  Laptop\u0000\n ", "Default")).toBe("Laptop");
  });
});
