import { inTransaction, admit } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { requireAuthenticatedMutation, readJsonBody, apiError } from "@/lib/server/api";
import { generation } from "@/lib/intelligence/schema";
import { reserve, settle } from "@/lib/intelligence/ledger";
import { generate, running, type Usage } from "@/lib/intelligence/providers";
import { validateLine } from "@/lib/intelligence/context";
import { prisma as db } from "@/lib/db/prisma";
export const maxDuration = 60;
export async function POST(req: Request) {
  const a = await requireAuthenticatedMutation(req, { expectJsonBody: true });
  if (!a.ok) return a.response;
  try {
    const parsed = generation.safeParse(await readJsonBody(req, 32000));
    if (!parsed.success) return apiError("Invalid evidence or sharing consent.", 400);
    const data = parsed.data;
    await admit(a.userId, "ai.generate");
    const ticket = await inTransaction((tx) => reserve(tx, a.userId, data));
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, req.signal, AbortSignal.timeout(35000)]);
    const encoder = new TextEncoder();
    let clientCancelled = false;
    const stream = new ReadableStream({
      cancel() {
        clientCancelled = true;
        stop.abort();
      },
      async start(controller) {
        const start = Date.now();
        let buffer = "",
          first: number | null = null,
          lastShutdownCheck = 0,
          usage: Usage = {},
          state = "complete",
          sawSummary = false,
          sawLimits = false;
        const ensureActive = async () => {
          if (!running()) {
            stop.abort();
            throw Error("Emergency shutdown");
          }
          const now = Date.now();
          if (now - lastShutdownCheck < 2000 && lastShutdownCheck !== 0) return;
          lastShutdownCheck = now;
          const row = await db.aiPolicy.findUnique({ where: { id: "global" }, select: { settings: true } });
          const enabled =
            row && typeof row.settings === "object" && row.settings !== null
              ? (row.settings as { enabled?: unknown }).enabled === true
              : false;
          if (!enabled) {
            stop.abort();
            throw Error("Emergency shutdown");
          }
        };
        const send = (obj: unknown) => {
          if (!clientCancelled) {
            try {
              controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
            } catch {
              /* stream already closed */
            }
          }
        };
        const flush = async (part: string) => {
          await ensureActive();
          buffer += part;
          if (buffer.length > 64000) throw Error("Invalid stream");
          const lines = buffer.split("\n");
          buffer = lines.pop()!;
          for (const line of lines) {
            if (!line.trim()) continue;
            const text = validateLine(line, data.context);
            sawSummary ||= text.startsWith("## Summary");
            sawLimits ||= text.startsWith("## Limitations");
            first ??= Date.now() - start;
            send({ text });
          }
        };
        try {
          usage = await generate(
            ticket.m.provider,
            ticket.m.model,
            ticket.key,
            ticket.text,
            ticket.output,
            signal,
            flush,
          );
          await flush("\n");
          if (stop.signal.aborted) state = "cancelled";
          else if (!sawSummary || !sawLimits) state = "failed";
        } catch {
          state = req.signal.aborted || stop.signal.aborted ? "cancelled" : "failed";
        }

        try {
          const result = await inTransaction((tx) =>
            settle(tx, ticket.id, ticket.m, state, usage, Date.now() - start, first),
          );
          if (state === "complete" && result) send({ result });
          else send({ error: "Response interrupted or unverifiable. Check usage before retrying." });
        } catch {
          send({ error: "Usage reconciliation pending. Do not resubmit automatically." });
        } finally {
          if (!clientCancelled) {
            try {
              controller.close();
            } catch {
              /* stream already closed */
            }
          }
        }
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "private, no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return problem(e);
  }
}
