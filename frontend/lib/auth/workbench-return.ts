type Params = Record<string, string | string[] | undefined>;

// Never put a review grant or compressed payload in an OAuth callback cookie.
// Keep only Workbench fields and reconstruct the target on this origin.
export function workbenchFragment(params?: Params) {
  const fields = new URLSearchParams();
  if (params?.view === "graph") fields.set("view", "graph");
  const path = params?.focusPath;
  if (typeof path === "string" && path.length <= 2048) fields.set("focusPath", path);
  const review = params?.review;
  if (typeof review === "string" && review.length <= 7000 && /^(z|c)\.[\w.-]+$/.test(review)) {
    fields.set("review", review);
  }
  return fields.size ? "#" + fields.toString() : "";
}

export function workbenchSignIn(params?: Params) {
  return "/signin?callbackUrl=%2Fworkbench" + workbenchFragment(params);
}

const pendingKey = "driftmap.pending-workbench";

export function rememberWorkbenchLink() {
  const fragment = workbenchFragment(Object.fromEntries(new URLSearchParams(window.location.hash.slice(1))));
  try {
    sessionStorage.removeItem(pendingKey);
    if (fragment) sessionStorage.setItem(pendingKey, JSON.stringify({ fragment, time: Date.now() }));
  } catch { /* Sign-in still works when browser storage is disabled. */ }
}

export function resumeWorkbenchLink() {
  try {
    const raw = sessionStorage.getItem(pendingKey);
    if (!raw) return;
    sessionStorage.removeItem(pendingKey);
    const { fragment, time } = JSON.parse(raw);
    if (typeof time !== "number" || Date.now() - time > 15 * 60_000 || typeof fragment !== "string") return;
    const fields = Object.fromEntries(new URLSearchParams(fragment.slice(1)));
    const safe = workbenchFragment(fields);
    if (!safe) return;
    const query = new URLSearchParams(safe.slice(1));
    const review = query.get("review");
    if (review) query.delete("review");
    return "/workbench" + (query.size ? "?" + query : "") + (review ? "#review=" + review : "");
  } catch { /* Ignore unavailable or invalid tab storage. */ }
}
