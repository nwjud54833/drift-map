"use client";
import { useState, useEffect, useRef } from "react";
type Review = {
  mine: string;
  owner: string;
  baseline: string;
  candidate: string;
  members: { role: string; userId: string }[];
  changes: { pointer: string; title: string; severity: string }[];
  activity: {
    id: string;
    actorId: string;
    action: string;
    createdAt: string;
    subject: string;
    pointer: string;
    body: string;
    baseline: string;
    candidate: string;
  }[];
};
const endpoint = "/api/v1/team";
const field =
  "bg-black text-white border border-white/25 rounded-md p-2 max-w-full";
const btn = field + " hover:bg-white/10 disabled:opacity-50";
async function request(id?: string, command?: object) {
  const res = await fetch(endpoint, {
    cache: "no-store",
    ...(id
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, command }),
        }
      : {}),
  });
  const value = await res.json();
  if (!res.ok) throw Error(value.error ?? "Could not open review.");
  return value;
}
export default function Team() {
  const [list, set] = useState<{
      userId: string;
      workspaces: { name: string; id: string }[];
    }>(),
    [id, pick] = useState(""),
    [review, show] = useState<Review>(),
    [target, member] = useState(""),
    [role, assign] = useState("viewer"),
    [error, fail] = useState(""),
    [link, share] = useState(""),
    [body, write] = useState(""),
    [pointer, focus] = useState(""),
    [page, turn] = useState(0),
    [invite, accept] = useState(""),
    [busy, lock] = useState(false);
  const serial = useRef(0);
  useEffect(() => {
    accept(location.hash.slice(1));
    request()
      .then(set)
      .catch((e) => fail(String(e)));
  }, []);
  async function run(workspace: string, command?: object, n = 0) {
    const ticket = ++serial.current;
    lock(true);
    fail("");
    share("");
    show(undefined);
    if (workspace !== id) {
      member("");
      assign("viewer");
      focus("");
      write("");
    }
    pick(workspace);
    turn(n);
    try {
      if (command) {
        const response = await request(workspace, command);
        if (response.token)
          share(location.origin + "/team#" + workspace + "." + response.token);
        if (invite) {
          accept("");
          history.replaceState(null, "", "/team");
          set(await request());
        }
        write("");
      }
      const r = await request(workspace, { action: "read", page: n });
      if (ticket === serial.current) show(r);
    } catch (e) {
      fail(String(e));
    } finally {
      if (ticket === serial.current) lock(false);
    }
  }
  const admin = review && ["owner", "admin"].includes(review.mine);
  const pair = { baseline: review?.baseline, candidate: review?.candidate };
  return (
    <div className="space-y-5 py-5 break-words">
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Loading review…</p>}
      {list && (
        <p>
          My invitation ID · <code>{list.userId}</code>{" "}
          <button
            className={btn}
            onClick={() => void navigator.clipboard.writeText(list.userId)}
          >
            Copy ID
          </button>
        </p>
      )}
      {invite ? (
        <button
          disabled={busy}
          className={btn}
          onClick={() => {
            if (
              confirm(
                "Accept this invitation? If it is a transfer you will own the workspace, including its stored payloads and usage.",
              )
            )
              void run(invite.split(".")[0], {
                action: "accept",
                token: invite.split(".")[1],
                confirm: true,
              });
          }}
        >
          Accept workspace invitation
        </button>
      ) : (
        <select
          disabled={busy}
          aria-label="Workspace"
          className={field}
          value={id}
          onChange={(e) => {
            focus("");
            write("");
            if (e.target.value) void run(e.target.value);
            else {
              pick("");
              show(undefined);
              share("");
            }
          }}
        >
          <option value="">Choose a cloud workspace</option>
          {list?.workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      )}
      {review && (
        <>
          <h2>Review access · {review.mine}</h2>
          <p>Owner · {review.owner}</p>
          {admin && (
            <div className="flex flex-wrap gap-2">
              <input
                className={field}
                placeholder="Member invitation ID"
                aria-label="Member ID"
                value={target}
                onChange={(e) => member(e.target.value)}
              />
              <select
                className={field}
                aria-label="Role"
                value={role}
                onChange={(e) => assign(e.target.value)}
              >
                {[
                  "viewer",
                  "editor",
                  ...(review.mine === "owner" ? ["admin"] : []),
                ].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <button
                className={btn}
                disabled={!target}
                onClick={() => run(id, { action: "invite", target, role })}
              >
                Invite for 24 hours
              </button>
            </div>
          )}
          {link && (
            <button
              className={btn}
              onClick={() => void navigator.clipboard.writeText(link)}
            >
              Copy one-time invitation
            </button>
          )}
          {review.members.map((m) => (
            <div key={m.userId} className="flex flex-wrap items-center gap-2">
              <code>
                {m.userId} · {m.role}
              </code>
              {admin &&
                m.userId !== list?.userId &&
                (review.mine === "owner" || m.role !== "admin") && (
                  <>
                    <button
                      className={btn}
                      onClick={() =>
                        run(id, { action: "role", target: m.userId, role })
                      }
                    >
                      Set {role}
                    </button>
                    <button
                      className={btn}
                      onClick={() =>
                        confirm("Remove member and outstanding invitations?") &&
                        run(id, { action: "remove", target: m.userId })
                      }
                    >
                      Remove
                    </button>
                    {review.mine === "owner" && (
                      <button
                        className={btn}
                        onClick={() =>
                          confirm(
                            "Transfer all stored workspace data and ownership to this member on acceptance? You will lose access and credentials will be revoked.",
                          ) &&
                          run(id, {
                            action: "transfer",
                            target: m.userId,
                            confirm: true,
                          })
                        }
                      >
                        Offer ownership
                      </button>
                    )}
                  </>
                )}
            </div>
          ))}
          <h2>Active contract changes</h2>
          {review.changes.length === 0 && (
            <p>
              No changes to discuss. Check the active snapshots in Workbench.
            </p>
          )}
          <select
            className={field}
            aria-label="Discussion path"
            value={pointer}
            onChange={(e) => focus(e.target.value)}
          >
            <option value="">Entire comparison</option>
            {review.changes.map((c, i) => (
              <option key={i} value={c.pointer}>
                {c.severity} · {c.pointer} · {c.title}
              </option>
            ))}
          </select>
          {review.mine !== "viewer" && review.baseline && review.candidate && (
            <div className="flex flex-wrap gap-2">
              <textarea
                className={field + " w-full"}
                aria-label="Comment on selected change"
                placeholder="Discuss this change. Do not include credentials or payloads."
                maxLength={2000}
                value={body}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className={btn}
                disabled={!body.trim()}
                onClick={() =>
                  run(id, { ...pair, action: "comment", pointer, body })
                }
              >
                Comment
              </button>
              <button
                className={btn}
                onClick={() => run(id, { ...pair, action: "approve" })}
              >
                Approve this pair
              </button>
            </div>
          )}
          <h2>Activity · page {page + 1}</h2>
          {review.activity.map((e) => (
            <article key={e.id} className="border-t border-white/15 py-3">
              <span className="text-zinc-400">
                {e.createdAt} · {e.actorId}
              </span>{" "}
              {e.action} {e.subject} {e.pointer}{" "}
              {e.baseline !== review.baseline ||
              e.candidate !== review.candidate
                ? "(earlier pair)"
                : ""}
              <p>{e.body}</p>
            </article>
          ))}
          <button
            className={btn}
            disabled={!page}
            onClick={() => run(id, undefined, page - 1)}
          >
            Newer
          </button>{" "}
          <button
            className={btn}
            disabled={review.activity.length < 50}
            onClick={() => run(id, undefined, page + 1)}
          >
            Older
          </button>
        </>
      )}
    </div>
  );
}
