import { PrismaPg } from "@prisma/adapter-pg";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { PrismaClient } from "../../generated/prisma/client";

const dbUrl = process.env.TEST_DATABASE_URL;
const baseUrl = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const outDir = process.env.E2E_SCREENSHOT_DIR || "./e2e-screenshots";
mkdirSync(outDir, { recursive: true });

if (!dbUrl || process.env.DRIFTMAP_TEST_DATABASE_CONFIRMATION !== "I_VERIFIED_EMPTY_NON_PRODUCTION") {
  throw new Error("Refusing to run E2E without confirmed disposable TEST_DATABASE_URL.");
}

const schema = new URL(dbUrl).searchParams.get("schema") ?? undefined;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }, { schema }) });

async function main() {
  const userId = `e2e_owner_${crypto.randomUUID().slice(0, 8)}`;
  const email = process.env.E2E_OWNER_EMAIL || "e2e_owner@example.test";
  const sessionToken = `e2e_sess_${crypto.randomUUID().replace(/-/g, "")}`;
  const expires = new Date(Date.now() + 3_600_000);

  await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: userId, email, name: "E2E Owner", surveyCompleted: true } });
    await tx.session.create({ data: { sessionToken, userId, expires } });
    await tx.adminRole.create({ data: { userId, role: "owner" } });
    await tx.subscription.upsert({
      where: { userId },
      create: { userId, planId: "pro", status: "active" },
      update: { planId: "pro", status: "active" },
    });
    await tx.workspace.create({
      data: { userId, name: "E2E Orders API", direction: "response" },
    });
  });

  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addCookies([
      {
        name: "authjs.session-token",
        value: sessionToken,
        url: baseUrl,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);

    const page = await context.newPage();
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

    // 1. Open authenticated /monitors dashboard
    await page.goto(`${baseUrl}/monitors`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "API Monitors & Alerts" }).waitFor({ timeout: 20000 });

    // 2. Create monitor through real UI form
    await page.getByRole("button", { name: "New monitor" }).click();
    await page.getByPlaceholder("Orders API OpenAPI").fill("E2E Checkout Probe");
    const wsSelect = page.locator("select").first();
    const wsValue = await wsSelect.locator("option").nth(1).getAttribute("value");
    if (wsValue) await wsSelect.selectOption(wsValue);
    await page.getByPlaceholder("https://api.example.com/openapi.json").fill("https://api.example.com/openapi.json");
    const createWait = page.waitForResponse((r) => r.url().endsWith("/api/v1/monitors") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Create monitor" }).click();
    const createRes = await createWait;
    console.log("POST /api/v1/monitors:", createRes.status());
    await page.getByText("E2E Checkout Probe").waitFor({ timeout: 15000 });

    // 3. Pause & Resume
    await page.getByRole("button", { name: "Pause monitor" }).click();
    await page.getByText("paused").first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Resume monitor" }).click();
    await page.getByText("healthy").first().waitFor({ timeout: 10000 });

    // 4. Trigger manual check (verifies route + DB + history update safely)
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await page.getByText(/Check complete:/).waitFor({ timeout: 15000 });

    // 5. Capture Desktop 1440x900
    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.screenshot({ mask: [page.locator("[data-sensitive]")], path: `${outDir}/monitors-desktop-1440.png`, fullPage: true });

    // 6. Alert channel creation & one-time signing secret banner (use realistic Slack/webhook test)
    await page.getByRole("button", { name: /Alert channels/ }).click();
    await page.getByRole("button", { name: "Add channel" }).click();
    await page.getByPlaceholder("On-call Slack").fill("E2E Webhook");
    await page.getByPlaceholder("https://hooks.slack.com/…").fill("https://hooks.example.com/e2e");
    await page.getByRole("button", { name: "Save channel" }).click();
    await page.getByText(/shown once/).waitFor({ timeout: 10000 });
    // Discard the one-time secret before taking any further screenshots.
    await page.reload();
    await page.getByRole("button", { name: /Alert channels/ }).click();
    await page.getByText("E2E Webhook").first().waitFor();
    if (await page.locator("[data-sensitive]").count()) throw new Error("Sensitive content present");
    await page.screenshot({ mask: [page.locator("[data-sensitive]")], path: `${outDir}/monitors-channel-1440.png`, fullPage: true });

    // 7. Tablet 820x1024 & Mobile 390x844
    await page.getByRole("button", { name: /Monitors \(/ }).click();
    await page.setViewportSize({ width: 820, height: 1024 });
    const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.screenshot({ mask: [page.locator("[data-sensitive]")], path: `${outDir}/monitors-tablet-820.png`, fullPage: true });

    let mobileOverflow = false;
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const account = page.locator("summary").filter({ hasText: "Account" });
      const fits = await account.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const nav = el.closest("header").getBoundingClientRect();
        return box.right <= Math.min(nav.right, innerWidth) && el.scrollWidth <= el.clientWidth + 1;
      });
      mobileOverflow ||= !fits || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      await page.screenshot({ mask: [page.locator("[data-sensitive]")], path: `${outDir}/monitors-mobile-${width}.png`, fullPage: true });
    }

    // 8. Owner /admin/monitors page (needs DRIFTMAP_ADMIN_EMAILS match in env)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseUrl}/admin/monitors`, { waitUntil: "domcontentloaded" });
    await page.getByText("Monitoring Scheduler & Backlog").waitFor({ timeout: 20000 });
    await page.screenshot({ mask: [page.locator("[data-sensitive]")], path: `${outDir}/admin-monitors-1440.png`, fullPage: true });

    console.log(JSON.stringify({ deskOverflow, tabletOverflow, mobileOverflow, errors }));
    if (errors.length) throw new Error("Unexpected browser errors");
    if (deskOverflow || tabletOverflow || mobileOverflow) {
      throw new Error(`Horizontal overflow detected: desktop=${deskOverflow} tablet=${tabletOverflow} mobile=${mobileOverflow}`);
    }
  } finally {
    await browser.close();
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  // Keep URLs, request bodies, credentials and Playwright call logs out of CI.
  const location = error?.stack?.match(/ci-e2e-monitors\.mjs:\d+:\d+/)?.[0];
  const kind = error?.name === "TimeoutError" ? "timeout" :
    error?.code === "ERR_ASSERTION" ? "assertion" : "unexpected error";
  console.error(kind, location ?? "outside test harness");
  console.error("Monitor E2E failed. Sensitive diagnostics suppressed.");
  process.exit(1);
});
