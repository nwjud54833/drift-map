import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  generateWebhookSigningSecret,
  loadSecretKeyring,
  needsReencryption,
  signWebhookPayload,
  verifyBearerSecret,
} from "@/lib/outbound/crypto";
import { isPublicIpAddress, validateHttpsTargetUrl } from "@/lib/outbound/ip";
import { stripCrossOriginHeaders, safeFetch, SafeFetchError } from "@/lib/outbound/safe-fetch";

describe("canonical IPv4/IPv6 SSRF protection", () => {
  it("blocks private, loopback, metadata, CGNAT, 6to4, Teredo, NAT64, and expanded IPv4-mapped IPv6", () => {
    const blocked = [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "100.100.100.200",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.0.0.5",
      "192.0.2.1",
      "192.88.99.1",
      "192.168.1.1",
      "198.18.0.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "::",
      "::1",
      "0:0:0:0:0:0:0:1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "0:0:0:0:0:ffff:127.0.0.1",
      "0:0:0:0:0:ffff:a9fe:a9fe",
      "64:ff9b::127.0.0.1",
      "2001::1",
      "2001:db8::1",
      "2001:10::1",
      "2002:7f00:0001::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
    ];
    for (const ip of blocked) {
      expect(isPublicIpAddress(ip), ip).toBe(false);
    }
    expect(isPublicIpAddress("1.1.1.1")).toBe(true);
    expect(isPublicIpAddress("8.8.8.8")).toBe(true);
    expect(isPublicIpAddress("2606:4700:4700::1111")).toBe(true);
  });

  it("rejects non-HTTPS, credentials, custom ports, bare hostnames, and local suffixes", () => {
    for (const bad of [
      "http://api.example.com/openapi.json",
      "https://user:pass@api.example.com/openapi.json",
      "https://api.example.com:8443/openapi.json",
      "https://localhost/openapi.json",
      "https://intranet/openapi.json",
      "https://service.internal/openapi.json",
      "https://service.home.arpa/openapi.json",
      "https://metadata.google.internal/computeMetadata/v1/",
      "https://[::ffff:127.0.0.1]/openapi.json",
    ]) {
      expect(validateHttpsTargetUrl(bad), bad).toBeNull();
    }
    expect(validateHttpsTargetUrl("https://api.example.com/openapi.json")?.host).toBe("api.example.com");
  });

  it("blocks DNS rebinding when any returned record is private", async () => {
    await expect(
      safeFetch("https://rebind.example.com/openapi.json", {
        resolve: async () => [
          { address: "8.8.8.8", family: 4 },
          { address: "169.254.169.254", family: 4 },
        ],
      }),
    ).rejects.toMatchObject({ code: "ssrf_blocked" });
  });

  it("strips sensitive credentials on cross-origin redirects", () => {
    const headers = stripCrossOriginHeaders({
      Authorization: "Bearer super-secret",
      Cookie: "sid=abc",
      "X-API-Key": "k_123",
      Accept: "application/json",
      "User-Agent": "DriftMap-Monitor/1.0",
    });
    expect(headers).toEqual({
      Accept: "application/json",
      "User-Agent": "DriftMap-Monitor/1.0",
    });
  });

  it("keeps SafeFetchError codes bounded", () => {
    const err = new SafeFetchError("response_too_large", "too big");
    expect(err.code).toBe("response_too_large");
    // Ensure node:http import is unused check safe
    expect(typeof createServer).toBe("function");
  });
});

describe("versioned AES-256-GCM encryption and webhook signing", () => {
  it("encrypts with unique nonces, validates AAD, and supports zero-downtime key rotation", () => {
    const key1 = randomBytes(32).toString("hex");
    const key2 = randomBytes(32).toString("hex");

    const ringV1 = loadSecretKeyring({
      NODE_ENV: "test",
      DRIFTMAP_SECRETS_KEY: key1,
      DRIFTMAP_SECRETS_KEY_ID: "k1",
    });
    const envA = encryptSecret("https://hooks.slack.com/services/a/b/c", "channel:u1:c1:url", ringV1);
    const envB = encryptSecret("https://hooks.slack.com/services/a/b/c", "channel:u1:c1:url", ringV1);
    expect(envA).not.toBe(envB); // unique nonce every time
    expect(envA.startsWith("v1:k1:")).toBe(true);
    expect(() => decryptSecret(envA, "channel:u2:c1:url", ringV1)).toThrow(); // AAD mismatch rejected

    const ringV2 = loadSecretKeyring({
      NODE_ENV: "test",
      DRIFTMAP_SECRETS_KEY: key2,
      DRIFTMAP_SECRETS_KEY_ID: "k2",
      DRIFTMAP_SECRETS_KEYS_PREVIOUS: JSON.stringify({ k1: key1 }),
    });
    expect(needsReencryption(envA, ringV2)).toBe(true);
    expect(decryptSecret(envA, "channel:u1:c1:url", ringV2)).toBe("https://hooks.slack.com/services/a/b/c");

    const rotated = encryptSecret("https://hooks.slack.com/services/a/b/c", "channel:u1:c1:url", ringV2);
    expect(needsReencryption(rotated, ringV2)).toBe(false);
    expect(rotated.startsWith("v1:k2:")).toBe(true);
  });

  it("signs webhook payloads and verifies cron bearer tokens in constant time", () => {
    const secret = generateWebhookSigningSecret();
    const sig = signWebhookPayload('{"ok":true}', secret, 1700000000);
    expect(sig).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
    expect(sig).toBe(signWebhookPayload('{"ok":true}', secret, 1700000000));

    const cronSecret = randomBytes(32).toString("hex");
    expect(verifyBearerSecret(`Bearer ${cronSecret}`, cronSecret)).toBe(true);
    expect(verifyBearerSecret(`Bearer ${cronSecret}`, "short")).toBe(false);
    expect(verifyBearerSecret("Bearer wrong-secret-value-0000000000000000", cronSecret)).toBe(false);
    expect(verifyBearerSecret(null, cronSecret)).toBe(false);
  });
});
