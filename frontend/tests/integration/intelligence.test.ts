import { it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import { resolveTestDatabaseUrl } from "./safe-test-target.mjs";
import { defaults, blank, cost, prompt, maxInput, actions } from "@/lib/intelligence/shared";
import type { Generation } from "@/lib/intelligence/schema";
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: session.id, email: "ai-admin@example.test" } }) }));
const url = new URL(resolveTestDatabaseUrl());
if (url.hostname !== "127.0.0.1" || url.pathname !== "/driftmap_test" || process.env.RUN_DB_TESTS !== "1")
  throw Error("Disposable loopback only");
process.env.DATABASE_URL = url.href;
const { prisma: db } = await import("@/lib/db/prisma");
const { inTransaction } = await import("@/lib/saas/ledger");
const { reserve, settle, credentialId, access } = await import("@/lib/intelligence/ledger");
const { changeKey, manage } = await import("@/lib/intelligence/service");
const { GET: admin } = await import("@/app/api/v1/admin/ai/route");
const { POST } = await import("@/app/api/v1/ai/generate/route");
const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
const m = { model: "fixture", provider: "OpenAI" as const, input: 1, output: 2, enabled: true };
const plan = {
  ...blank,
  actions: [...actions],
  byok: true,
  daily: 50,
  monthly: 50,
  budget: 1000000,
  models: ["OpenAI:fixture"],
};
const config = {
  ...defaults,
  enabled: true,
  concurrency: 30,
  monthly: 1000000,
  daily: 1000000,
  providerLimits: { OpenAI: 1000000 },
  plans: { ...defaults.plans, free: plan },
  models: [m],
};
function sample(): Generation {
  return {
    id: crypto.randomUUID(),
    consent: true,
    quote: { output: plan.maxOutput, inputRate: m.input, outputRate: m.output },
    model: "OpenAI:fixture",
    byok: false,
    previous: [],
    selection: {
      action: "Explain",
      language: "TypeScript",
      framework: "Vitest",
      audience: "Developer",
      question: "",
    },
    context: {
      direction: "event",
      summary: { breaking: 1, safe: 0, warning: 0, info: 0 },
      omitted: 0,
      evidence: [
        {
          id: "F1",
          pointer: "/p1",
          kind: "field-removed",
          severity: "breaking",
          method: null,
          enumChange: null,
          rule: "RULE_REQUIRED_FIELD_REMOVED",
          before: null,
          after: null,
        },
      ],
    },
  };
}
const data = sample();
const max = cost(m, maxInput(prompt(data.context, data.selection, [])), plan.maxOutput)!;
const request = (user: string, body = sample()) => inTransaction((tx) => reserve(tx, user, body));
const configure = (settings: object) => db.aiPolicy.update({ where: { id: "global" }, data: { settings } });
const clear = () => db.aiRequest.deleteMany({ where: { userId: { in: [a, b] } } });
const transport = vi.fn();
beforeAll(async () => {
  vi.stubEnv("DRIFTMAP_SECRETS_KEY", "ba".repeat(32));
  vi.stubEnv("DRIFTMAP_AI_ENABLED", "on");
  vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "ai-admin@example.test");
  vi.stubEnv("DRIFTMAP_QUOTAS", "observe");
  vi.stubGlobal("fetch", transport);
  await db.user.createMany({ data: [{ id: a }, { id: b }] });
  await db.adminRole.create({ data: { userId: a, role: "owner" } });
  await configure(config);
  transport.mockResolvedValueOnce(Response.json({ data: [{ id: m.model }] }));
  await changeKey(
    a,
    { operation: "save", provider: m.provider, secret: "synthetic-only" },
    "Synthetic test fixture",
  );
});
beforeEach(async () => {
  session.id = a;
  await clear();
  await configure(config);
  transport.mockReset();
});
afterAll(async () => {
  await clear();
  await db.aiCredential.deleteMany({ where: { id: credentialId(null, m.provider) } });
  await configure({});
  await db.user.deleteMany({ where: { id: { in: [a, b] } } });
  await db.$disconnect();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("serializes twenty contenders for the last allowance", async () => {
  await configure({ ...config, plans: { ...config.plans, free: { ...plan, monthly: 1 } } });
  const start = performance.now();
  const result = await Promise.allSettled(Array.from({ length: 20 }, () => request(a)));
  console.log("20 requests, ms", Math.round(performance.now() - start));
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await db.aiRequest.count({ where: { userId: a } })).toBe(1);
});
it("shares the global limit across customers under observation mode", async () => {
  await configure({ ...config, daily: max * 3 });
  const r = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => request(i % 2 ? a : b)));
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(3);
});
it("deduplicates concurrent retries and reconciles once", async () => {
  const result = await Promise.allSettled(Array.from({ length: 10 }, () => request(a, data)));
  const success = result.filter((r) => r.status === "fulfilled");
  expect(success).toHaveLength(1);
  const { id } = success[0].value;
  await inTransaction((tx) => settle(tx, id, m, "complete", { input: 10, output: 5, cached: 2 }, 120, 54));
  await inTransaction((tx) => settle(tx, id, m, "failed", {}, 20, null));
  expect(await db.aiRequest.findUnique({ where: { id } })).toMatchObject({
    costMicros: BigInt(20),
    state: "complete",
    cachedTokens: 2,
  });
});
it.each(["failed", "cancelled", "complete"])(
  "holds full reservation when usage is absent on %s",
  async (outcome) => {
    await configure({ ...config, monthly: max });
    const { id } = await request(a);
    await inTransaction((tx) => settle(tx, id, m, outcome, {}, 30, null));
    await expect(request(b)).rejects.toMatchObject({ status: 429 });
  },
);
it("blocks unavailable models, missing prices, zero caps, suspended users and nonowners", async () => {
  session.id = b;
  expect((await admin(new Request("http://localhost/api/v1/admin/ai"))).status).toBe(403);
  await expect(request(b, { ...sample(), model: "OpenAI:other" })).rejects.toMatchObject({ status: 403 });
  await configure({ ...config, models: [{ ...m, input: null }] });
  await expect(request(b)).rejects.toMatchObject({ status: 403 });
  await configure({ ...config, daily: 0 });
  await expect(request(b)).rejects.toMatchObject({ status: 429 });
  await db.subscription.update({ where: { userId: b }, data: { suspended: true } });
  await expect(request(b)).rejects.toMatchObject({ status: 403 });
  await db.subscription.update({ where: { userId: b }, data: { suspended: false } });
  expect(transport).not.toHaveBeenCalled();
});
it("encrypts and isolates customer credentials across delete and disable", async () => {
  transport.mockResolvedValueOnce(Response.json({ data: [{ id: m.model }] }));
  await changeKey(a, { provider: m.provider, operation: "save", secret: "synthetic-only" });
  const key = await db.aiCredential.findUniqueOrThrow({ where: { id: credentialId(a, m.provider) } });
  expect(key.envelope.includes("synthetic-only")).toBe(false);
  expect((await inTransaction((tx) => access(tx, b))).info.keys).toHaveLength(0);
  await expect(request(b, { ...sample(), byok: true })).rejects.toMatchObject({ status: 403 });
  await request(a, { ...sample(), byok: true });
  await changeKey(a, { provider: m.provider, operation: "disable" });
  await expect(request(a, { ...sample(), byok: true })).rejects.toMatchObject({ status: 403 });
  await changeKey(a, { provider: m.provider, operation: "delete" });
  expect(await db.aiCredential.findUnique({ where: { id: key.id } })).toBeNull();
});
it("streams validated mock evidence and never sends while disabled", async () => {
  const post = () =>
    POST(
      new Request("http://localhost/api/v1/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sample()),
      }),
    );
  await configure({ ...config, enabled: false });
  expect((await post()).status).toBe(403);
  expect(transport).not.toHaveBeenCalled();
  await configure(config);
  const mock = ["Summary", "Limitations"]
    .map(
      (section) =>
        "data: " +
        JSON.stringify({
          choices: [
            {
              delta: { content: JSON.stringify({ section, text: "Fixture response F1", refs: ["F1"] }) + "\n" },
            },
          ],
        }) +
        "\n\n",
    )
    .join("");
  transport.mockResolvedValueOnce(
    new Response(mock + 'data: {"usage":{"prompt_tokens":110,"completion_tokens":28}}\n\ndata: [DONE]\n\n'),
  );
  const start = performance.now();
  const r = await post();
  const output = await r.text();
  expect(output).toContain("Fixture response F1");
  expect(output).toContain('"costMicros":166');
  console.log(
    "mock route ms",
    Math.round(performance.now() - start),
    await db.aiRequest.findFirst({ where: { userId: a }, select: { firstMs: true, durationMs: true } }),
  );
});

it("serves real owner aggregates without keys or private conversation text", async () => {
  const { id } = await request(a);
  await inTransaction((tx) => settle(tx, id, m, "complete", { input: 100, output: 50 }, 35, 10));
  const response = await admin(new Request("http://localhost/api/v1/admin/ai?customer=" + a));
  expect(response.status).toBe(200);
  const metrics = await response.json();
  expect(metrics.summary[0]).toMatchObject({
    requests: 1,
    month: 1,
    today: 1,
    input: 100,
    output: 50,
    cost: 200,
  });
  expect(metrics.history).toHaveLength(1);
  expect(JSON.stringify(metrics)).not.toMatch(/synthetic-only|envelope|consentHash|RULE_REQUIRED/);
});
it("requires a new review if rates or the output budget changed", async () => {
  await configure({ ...config, models: [{ ...m, input: 5 }] });
  await expect(request(a)).rejects.toMatchObject({ status: 409 });
  expect(await db.aiRequest.count({ where: { userId: a } })).toBe(0);
});

it("measures reservation and settlement SQL commands on the isolated database", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { createPostgresAdapter } = await import("@/lib/db/postgres-adapter");
  const client = new PrismaClient({
    adapter: createPostgresAdapter(url.href),
    log: [{ level: "query", emit: "event" }],
  });
  let count = 0;
  client.$on("query", () => {
    count++;
  });
  try {
    const { id } = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('search_path','driftmap_test',true)`;
      return reserve(tx, a, sample());
    });
    const first = count;
    await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('search_path','driftmap_test',true)`;
      return settle(tx, id, m, "complete", { input: 10, output: 20 }, 30, 10);
    });
    console.log("SQL command counts", first, count - first);
    expect(count).toBeGreaterThan(first);
  } finally {
    await client.$disconnect();
  }
});

it("alerts owners at each budget threshold and suspends processing on overrun",async()=>{
  await configure({...config,providerLimits:{OpenAI:max}})
  const {id}=await request(a)
  const warnings=await db.notification.findMany({where:{userId:a,key:{startsWith:"ai:"},message:{contains:"OpenAI"}}})
  expect(warnings.map(n=>n.message)).toEqual(expect.arrayContaining([50,80,90,100].map(n=>"AI OpenAI budget reservations reached "+n+"%.")))
  expect(await db.notification.count({where:{userId:b,key:{startsWith:"ai:"}}})).toBe(0)
  await inTransaction(tx=>settle(tx,id,m,"complete",{input:max,output:100},40,10))
  expect((await inTransaction(tx=>access(tx,a))).info.enabled).toBe(false)
  await expect(request(b)).rejects.toMatchObject({status:403})
})
it("emergency stop changes only the enable bit and records an owner audit", async()=>{
 const op={edit:{type:"disable" as const},confirm:true as const,reason:"Emergency stop during local rehearsal"}
 await expect(manage(b,op)).rejects.toMatchObject({status:403})
 await configure({...config,monthly:123456})
 await manage(a,op)
 const {p}=await inTransaction(tx=>access(tx,b))
 expect(p).toMatchObject({enabled:false,monthly:123456,models:[m]})
 expect(await db.adminAudit.count({where:{actorId:a,action:"ai.disable"}})).toBe(1)
})
it("refuses generation before any accounting or provider call when consent is absent",async()=>{
 const r=await POST(new Request("http://localhost/api/v1/ai/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...sample(),consent:false})}))
 expect(r.status).toBe(400)
 expect(transport).not.toHaveBeenCalled()
 expect(await db.aiRequest.count({where:{userId:a}})).toBe(0)
})
it("aborts an in-flight stream safely if emergency disable triggers mid-response",async()=>{
 const encoder=new TextEncoder();
 transport.mockImplementationOnce(async()=>new Response(new ReadableStream<Uint8Array>({
   async start(controller){
     controller.enqueue(encoder.encode("data: "+JSON.stringify({choices:[{delta:{content:JSON.stringify({section:"Summary",text:"First F1",refs:["F1"]})+"\n"}}]})+"\n\n"));
     await new Promise(r=>setTimeout(r,200));
     await manage(a,{edit:{type:"disable"},confirm:true,reason:"Mid-stream emergency stop test"});
     await new Promise(r=>setTimeout(r,2050));
     controller.enqueue(encoder.encode("data: "+JSON.stringify({choices:[{delta:{content:JSON.stringify({section:"Limitations",text:"Second F1",refs:["F1"]})+"\n"}}]})+"\n\n"));
     controller.enqueue(encoder.encode("data: [DONE]\n\n"));
     controller.close();
   }
 })));
 const r=await POST(new Request("http://localhost/api/v1/ai/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(sample())}));
 const body=await r.text();
 expect(body).toContain("First F1");
 expect(body).not.toContain("Second F1");
 const recorded=await db.aiRequest.findFirstOrThrow({where:{userId:a},orderBy:{createdAt:"desc"}});
 expect(recorded.state).toBe("cancelled");
 expect(recorded.costMicros).toBeNull();
})
