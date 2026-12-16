import { audit, staff } from "./admin";
import { admit, inTransaction } from "./ledger";
import { Denied, problem } from "./policy";

export async function adminRead(actorId: string | null, action: string, target: string) {
  if (!actorId) return problem(new Denied("Sign in is required.", 401, "auth"));
  try {
    await admit(actorId, "admin." + action);
    await inTransaction(async (tx) => {
      const role = await staff(tx, actorId);
      if (action === "email_reveal" && role !== "owner") throw new Denied("Owner access required.", 403, "role");
      await audit(tx, actorId, action, target, {});
    });
    return null;
  } catch (error) {
    return problem(error);
  }
}
