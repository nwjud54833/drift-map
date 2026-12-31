import { PrismaPg } from "@prisma/adapter-pg";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { mkdirSync } from "node:fs";
import { PrismaClient } from "../../generated/prisma/client";

const dbUrl = process.env.TEST_DATABASE_URL;
const baseUrl = process.env.E2E_BASE_URL || "http://localhost:3000";
const outDir = process.env.E2E_SCREENSHOT_DIR || "./e2e-ai-screenshots";
mkdirSync(outDir, { recursive: true });

if (!dbUrl || process.env.DRIFTMAP_TEST_DATABASE_CONFIRMATION !== "I_VERIFIED_EMPTY_NON_PRODUCTION") {
  throw new Error("Refusing to run AI E2E without confirmed disposable TEST_DATABASE_URL.");
}

const schema = new URL(dbUrl).searchParams.get("schema") ?? undefined;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }, { schema }) });

async function main() {
  const ownerId = `e2e_ai_owner_${crypto.randomUUID().slice(0, 8)}`;
  const userId = `e2e_ai_user_${crypto.randomUUID().slice(0, 8)}`;
  const ownerEmail = process.env.E2E_OWNER_EMAIL || "e2e_owner@example.test";
  const userEmail = "e2e_customer@example.test";
  const ownerToken = `e2e_ai_o_${crypto.randomUUID().replace(/-/g, "")}`;
  const userToken = `e2e_ai_u_${crypto.randomUUID().replace(/-/g, "")}`;
  const expires = new Date(Date.now() + 3_600_000);

  await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [
        { id: ownerId, email: ownerEmail, name: "E2E AI Owner", surveyCompleted: true },
        { id: userId, email: userEmail, name: "E2E Customer", surveyCompleted: true },
      ],
    });
    await tx.session.createMany({
      data: [
        { sessionToken: ownerToken, userId: ownerId, expires },
        { sessionToken: userToken, userId, expires },
      ],
    });
    await tx.adminRole.create({ data: { userId: ownerId, role: "owner" } });
    await tx.subscription.upsert({
      where: { userId: ownerId },
      create: { userId: ownerId, planId: "pro", status: "active" },
      update: { planId: "pro", status: "active" },
    });
    await tx.aiRequest.create({
      data: {
        id: `e2e_req_${crypto.randomUUID().slice(0, 8)}`,
        userId,
        provider: "OpenAI",
        model: "fixture-model",
        tier: "free",
        capability: "Explain",
        byok: false,
        state: "complete",
        reservedMicros: 2000n,
        costMicros: 1200n,
        inputTokens: 800,
        outputTokens: 200,
        durationMs: 420,
        firstMs: 110,
        consentHash: "synthetic-consent-hash",
      },
    });
  });

  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    // Direct requests must be denied before any client code runs.
    const guest = await browser.newContext({ javaScriptEnabled: false });
    for (const path of ["/workbench", "/workbench?view=graph", "/contract-atlas"]) {
      const response = await guest.request.get(baseUrl + path);
      assert.equal(new URL(response.url()).pathname, "/signin");
      assert.doesNotMatch(await response.text(), /Infer &amp; Compare/);
    }
    for (const path of ["/docs", "/pricing", "/downloads", "/downloads/cli", "/downloads/vscode"]) {
      const response = await guest.request.get(baseUrl + path, { maxRedirects: 0 });
      assert.equal(response.status(), 200, path);
    }
    const workspaceId = crypto.randomUUID();
    for (const [path, methods] of [
      ["workspaces", ["GET", "POST"]],
      ["workspaces/" + workspaceId, ["GET", "PATCH", "DELETE"]],
      ["workspaces/" + workspaceId + "/snapshots", ["GET", "POST"]],
      ["workspaces/" + workspaceId + "/baseline/token", ["POST"]],
      ["snapshots/" + crypto.randomUUID(), ["GET", "PATCH", "DELETE"]],
      ["diffs", ["GET", "POST"]],
      ["reports", ["POST"]],
      ["notifications", ["POST"]],
      ["ai", ["GET", "POST"]],
      ["ai/generate", ["POST"]],
      ["team", ["GET", "POST"]],
    ]) {
      for (const method of methods) {
        const response = await guest.request.fetch(baseUrl + "/api/v1/" + path, { method });
        assert.equal(response.status(), 401, method + " " + path);
        assert.match(response.headers()["cache-control"], /no-store/);
      }
    }
    await guest.close();
    console.log("Guest redirects, public pages and private API guards passed");

    // 1. Verify non-owner is strictly blocked from /admin/ai and /api/v1/admin/ai
    const userCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await userCtx.addCookies([
      { name: "authjs.session-token", value: userToken, url: baseUrl, httpOnly: true, sameSite: "Lax" },
    ]);
    const userPage = await userCtx.newPage();
    let expiredOnServer = false;
    userPage.on("response", (res) => {
      const path = new URL(res.url()).pathname;
      // The inbox also syncs on refocus. It must fail closed if its request
      // reaches the server before the Auth.js redirect unmounts the header.
      if (expiredOnServer && path === "/api/v1/notifications" && res.request().method() === "POST") {
        if (res.status() !== 401 || !res.headers()["cache-control"]?.includes("no-store")) {
          errors.push("Expired session inbox was not denied securely");
        }
        return;
      }
      if (res.status() >= 400 && !([403, 404].includes(res.status()) &&
        ["/admin/ai", "/api/v1/admin/ai"].includes(path))) errors.push("Unexpected customer HTTP " + res.status());
    });
    const deniedPage = await userPage.goto(`${baseUrl}/admin/ai`, { waitUntil: "domcontentloaded" });
    const deniedApi = await userPage.evaluate(async () => (await fetch("/api/v1/admin/ai")).status);
    console.log("Non-owner /admin/ai status:", deniedPage?.status(), "API:", deniedApi);
    if (![403, 404].includes(deniedPage?.status()) || ![403, 404].includes(deniedApi)) {
      throw new Error(`Expected non-owner denial, got page=${deniedPage?.status()} api=${deniedApi}`);
    }
    await userPage.goto(baseUrl + "/workbench");
    await userPage.getByRole("button", { name: "Infer & Compare", exact: true }).waitFor();
    const current = await userCtx.request.get(baseUrl + "/api/auth/session");
    const session = await current.json();
    assert.equal(session.user.id, userId);
    assert.equal("sessionToken" in session, false);
    // Stand in for the completed OAuth round trip with an existing test
    // session. The VS Code fragment must never become a server query string.
    const review = "z." + gzipSync(JSON.stringify({
      version: 1,
      workspace: { id: "editor", name: "VS Code", direction: "response" },
      baseline: { id: "first", versionLabel: "v1", document: { id: 1, currency: "USD" } },
      candidate: { id: "second", versionLabel: "v2", document: { id: 1 } },
    })).toString("base64url");
    const reviewTab = await userCtx.newPage();
    await reviewTab.goto(baseUrl + "/signin");
    await reviewTab.evaluate((payload) => {
      sessionStorage.setItem("driftmap.pending-workbench", JSON.stringify({
        fragment: "#review=" + payload, time: Date.now(),
      }));
    }, review);
    await reviewTab.goto(baseUrl + "/workbench");
    await reviewTab.getByText(/Read-only review · VS Code/).waitFor();
    assert.equal(new URL(reviewTab.url()).search, "");
    assert.ok(new URL(reviewTab.url()).hash.startsWith("#review=z."));
    await reviewTab.close();

    const otherTab = await userCtx.newPage();
    await otherTab.goto(baseUrl + "/workbench");
    await otherTab.getByRole("button", { name: "Infer & Compare", exact: true }).waitFor();
    await userPage.bringToFront();
    await userPage.waitForLoadState("networkidle");
    await userPage.locator(".dm-nav-tools summary").filter({ hasText: "Account" }).click();
    await userPage.getByRole("button", { name: "Sign out", exact: true }).click();
    await userPage.waitForURL("**/signin");
    assert.equal(await prisma.session.count({ where: { userId } }), 0);
    await otherTab.waitForURL("**/signin?**");
    assert.equal(await otherTab.locator("#preset-loader").count(), 0);
    await otherTab.close();
    await userPage.goBack();
    await userPage.waitForURL("**/signin?**");
    assert.equal(await userPage.locator("#preset-loader").count(), 0);

    for (const path of ["/api/v1/workspaces", "/workbench"]) {
      const expired = crypto.randomUUID();
      await prisma.session.create({ data: { userId, expires: new Date(0), sessionToken: expired } });
      await userCtx.addCookies([
        { name: "authjs.session-token", value: expired, url: baseUrl, httpOnly: true, sameSite: "Lax" },
      ]);
      const denied = await userCtx.request.get(baseUrl + path);
      if (path === "/workbench") assert.equal(new URL(denied.url()).pathname, "/signin");
      else assert.equal(denied.status(), 401);
    }
    // Simulate the server expiring a session while the editor is still open.
    const expiring = crypto.randomUUID();
    await prisma.session.create({ data: { userId, expires, sessionToken: expiring } });
    await userCtx.addCookies([
      { name: "authjs.session-token", value: expiring, url: baseUrl, httpOnly: true, sameSite: "Lax" },
    ]);
    await userPage.goto(baseUrl + "/workbench");
    await userPage.getByRole("button", { name: "Infer & Compare", exact: true }).waitFor();
    // Expire an established session after initial authenticated requests settle.
    await userPage.waitForLoadState("networkidle");
    await prisma.session.update({ where: { sessionToken: expiring }, data: { expires: new Date(0) } });
    expiredOnServer = true;
    await userPage.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await userPage.waitForURL("**/signin?**");
    assert.equal(await userPage.locator("#preset-loader").count(), 0);
    const inbox = await userCtx.request.post(baseUrl + "/api/v1/notifications", { data: { action: "sync" } });
    assert.equal(inbox.status(), 401);
    assert.deepEqual(await inbox.json(), { error: "Sign in is required." });
    await userCtx.close();
    console.log("Database session, logout, back navigation and expired session checks passed");

    // 2. Owner authenticated verification
    const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ownerCtx.addCookies([
      { name: "authjs.session-token", value: ownerToken, url: baseUrl, httpOnly: true, sameSite: "Lax" },
    ]);
    const page = await ownerCtx.newPage();
    page.on("response", (res) => {
      if (res.status() < 400) return;
      // Avoid logging query strings, fragments, secrets, dynamic IDs or response bodies.
      const path = new URL(res.url()).pathname.replace(/\/[^/]*[0-9a-f]{8}[^/]*/gi, "/:id");
      errors.push(`HTTP ${res.status()} ${res.request().method()} ${path}`);
    });
    page.on("pageerror", () => errors.push("pageerror"));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push("console.error");
    });
    page.on("dialog", async (dialog) => {
      await dialog.accept();
    });

    await page.goto(`${baseUrl}/admin/ai`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "AI operations" }).waitFor({ timeout: 20000 });
    await page.getByText("Server gate off").waitFor({ timeout: 10000 });
    await page.getByText("$0.001200").waitFor({ timeout: 10000 });

    // Load synthetic customer history
    await page.getByLabel("User ID").fill(userId);
    await page.getByRole("button", { name: "Load history" }).click();
    await page.getByText("fixture-model").first().waitFor({ timeout: 10000 });

    const adminOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.screenshot({ path: `${outDir}/admin-ai-1440.png`, fullPage: true });

    // Emergency disable action with audit reason (confirms persisted adminAudit)
    await page.getByLabel("Audit reason for next action").fill("CI verification emergency disable check");
    const disableWait = page.waitForResponse((r) => r.url().endsWith("/api/v1/admin/ai") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Emergency disable" }).click();
    const disableRes = await disableWait;
    if (disableRes.status() !== 200) throw new Error(`Emergency disable returned ${disableRes.status()}`);
    await page.getByText("Operation complete.").waitFor({ timeout: 10000 });
    const auditCount = await prisma.adminAudit.count({ where: { actorId: ownerId, action: "ai.disable" } });
    if (auditCount !== 1) throw new Error(`Expected 1 ai.disable audit row, got ${auditCount}`);

    // Tablet & mobile /admin/ai overflow checks
    await page.setViewportSize({ width: 820, height: 1024 });
    const adminTabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.screenshot({ path: `${outDir}/admin-ai-820.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const adminMobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.screenshot({ path: `${outDir}/admin-ai-390.png`, fullPage: true });

    // 3. Authenticated Workbench Intelligence panel (Local Analysis + disabled external notice)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseUrl}/workbench`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Ask AI" }).waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Ask AI" }).click();
    await page.getByRole("heading", { name: "DriftMap Intelligence" }).waitFor({ timeout: 10000 });
    await page.getByText("Providers & privacy").click();
    await page.getByText("External AI is disabled. No model calls are made.").waitFor({ timeout: 10000 });
    await page.screenshot({ path: `${outDir}/workbench-ai-auth-1440.png` });

    // Verify clean AI docs without duplicated hero/overview text
    await page.goto(`${baseUrl}/docs/ai`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Built-in analysis modes" }).waitFor({ timeout: 10000 });
    await page.screenshot({ path: `${outDir}/docs-ai-1440.png`, fullPage: true });

    console.log(JSON.stringify({ adminOverflow, adminTabletOverflow, adminMobileOverflow, auditCount, errors }));
    if (adminOverflow || adminTabletOverflow || adminMobileOverflow || errors.length) {
      throw new Error(`UI verification failed: errors=${errors.length}`);
    }
  } finally {
    await browser.close();
    await prisma.aiRequest.deleteMany({ where: { userId } });
    await prisma.adminAudit.deleteMany({ where: { actorId: ownerId } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, userId] } } });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  // Keep URLs, request bodies, credentials and Playwright call logs out of CI.
  const location = error?.stack?.match(/ci-e2e-intelligence\.mjs:\d+:\d+/)?.[0];
  const kind = error?.name === "TimeoutError" ? "timeout" :
    error?.code === "ERR_ASSERTION" ? "assertion" : "unexpected error";
  console.error(kind, location ?? "outside test harness");
  console.error("AI E2E failed. Sensitive diagnostics suppressed.");
  process.exit(1);
});
