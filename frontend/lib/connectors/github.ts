import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { compareApi } from "./catalog";

// A trusted host supplies installation-scoped I/O. Never accept credentials from a PR.
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const id = z.number().int().positive().safe();
const repo = z.object({
  id,
  full_name: z
    .string()
    .regex(/^[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$/),
});
const ref = z.object({ sha, repo });
const payload = z.object({
  action: z.enum(["opened", "reopened", "synchronize"]),
  installation: z.object({ id }),
  repository: repo,
  number: id,
  pull_request: z.object({ base: ref, head: ref }),
});
const settings = z.strictObject({
  installation: id,
  repository: repo,
  contract: z
    .string()
    .max(180)
    .regex(/^(?:[\w-]+\/)*[\w-]+\.(json|yaml|yml)$/),
  failOn: z.enum(["breaking", "warning"]),
});
export type Binding = z.infer<typeof settings>;
export interface InstallationIO {
  // Validate current installation membership and acquire a replay-safe lease on the PR head.
  claim(
    binding: Binding,
    pr: number,
    base: string,
    head: string,
    signal: AbortSignal,
  ): Promise<boolean>;
  read(binding: Binding, commit: string, signal: AbortSignal): Promise<string>;
  publish(
    binding: Binding,
    number: number,
    head: string,
    result: { conclusion: "failure" | "success"; summary: string },
    signal: AbortSignal,
  ): Promise<void>;
}
export function githubReview(
  raw: Buffer,
  signature: string,
  secret: string,
  config: Binding,
  io: InstallationIO,
  signal: AbortSignal,
) {
  if (
    raw.length > 1024 * 1024 ||
    Buffer.byteLength(secret) < 32 ||
    !/^sha256=[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(
      createHmac("sha256", secret).update(raw).digest(),
      Buffer.from(signature.slice(7), "hex"),
    )
  )
    throw Error("invalid_signature");
  const binding = settings.parse(config);
  const data = payload.parse(JSON.parse(raw.toString("utf8")));
  const { base, head } = data.pull_request;
  if (
    binding.installation !== data.installation.id ||
    [base.repo, head.repo, data.repository].some(
      (r) =>
        r.id !== binding.repository.id ||
        r.full_name !== binding.repository.full_name,
    )
  )
    throw Error("scope_mismatch");
  return run();
  async function run() {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    deadline.throwIfAborted();
    if (!(await io.claim(binding, data.number, base.sha, head.sha, deadline)))
      throw Error("inactive_or_duplicate");
    deadline.throwIfAborted();
    const [a, b] = await Promise.all(
      [base.sha, head.sha].map((commit) => io.read(binding, commit, deadline)),
    );
    deadline.throwIfAborted();
    const { summary: s } = compareApi("api", a, b);
    const result = {
      conclusion:
        s.breaking || (binding.failOn === "warning" && s.warning)
          ? ("failure" as const)
          : ("success" as const),
      summary: `DriftMap · ${s.breaking} breaking · ${s.warning} warning · ${s.safe} safe · ${s.info} info`,
    };
    deadline.throwIfAborted();
    await io.publish(binding, data.number, head.sha, result, deadline);
    return result;
  }
}
