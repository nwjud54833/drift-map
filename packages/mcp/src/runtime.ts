import { Worker } from "node:worker_threads";
import type { Job } from "./tools";

export const maxOutput = 128 * 1024;
let active = 0;
export function execute(
  job: Job,
  signal: AbortSignal,
  deadline = 4000,
): Promise<unknown> {
  if (active >= 2) throw Error("busy");
  if (signal.aborted) throw Error("cancelled");
  const expires = performance.now() + deadline;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker.js", import.meta.url), {
      workerData: job,
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: {
        maxOldGenerationSizeMb: 96,
        maxYoungGenerationSizeMb: 16,
        stackSizeMb: 4,
      },
    });
    active++;
    let done = false;
    const cancel = () => finish("cancelled");
    const timer = setTimeout(
      () => finish("timeout"),
      Math.max(0, expires - performance.now()),
    );
    function finish(error?: string, result?: unknown) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      void worker.terminate().finally(() => {
        active--;
        if (error) reject(Error(error));
        else resolve(result);
      });
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.once("error", () => finish("worker"));
    worker.once("exit", () => finish("worker"));
    // A busy event loop can deliver a worker message ahead of an overdue timer.
    worker.once("message", (message) => {
      if (performance.now() >= expires) finish("timeout");
      else finish(message.error, message.data);
    });
  });
}
