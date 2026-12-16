import { initializeOwner } from "../lib/saas/bootstrap";
import { inTransaction } from "../lib/saas/ledger";
import { prisma } from "../lib/db/prisma";

async function run() {
  const {
    DRIFTMAP_OWNER_USER_ID: id,
    DRIFTMAP_OWNER_PROVIDER: provider,
    DRIFTMAP_OWNER_SUBJECT: subject,
    DRIFTMAP_ADMIN_EMAILS: staff,
  } = process.env;
  if (
    !id ||
    !subject ||
    !staff ||
    !["google", "github"].includes(provider ?? "") ||
    process.argv[2] !== "--initialize-first-owner"
  )
    throw Error("Missing operator confirmation.");
  await inTransaction((tx) =>
    initializeOwner(
      tx,
      id,
      provider as "google" | "github",
      subject,
      staff
        .split(",")
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
  console.info("Initial owner created and audited.");
}

run()
  .catch(() => {
    console.error("Owner setup refused. Check the target, provider identity, staff allowlist and existing roles.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
