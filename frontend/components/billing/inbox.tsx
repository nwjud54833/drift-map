"use client";
import { Bell, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Inbox } from "@/lib/saas/notifications";
import { Spinner } from "@/components/ui/spinner";

export function NotificationCenter() {
  const [data, setData] = useState<Inbox>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  const page = useRef(0);
  const sequence = useRef(0);
  const saving = useRef(false);
  const load = useCallback(async (action = "sync", key?: string, index = page.current) => {
    if (saving.current) return;
    saving.current = action !== "sync";
    const run = ++sequence.current;
    setBusy(true);
    try {
      const response = await fetch("/api/v1/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, key, page: index }),
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const next = await response.json();
      if (sequence.current === run) {
        page.current = index;
        setData(next);
        setError(false);
      }
    } catch {
      if (sequence.current === run) {
        setError(true);
        setData(undefined);
      }
    } finally {
      if (sequence.current === run) {
        saving.current = false;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const id = setInterval(refresh, 120000);
    const start = setTimeout(refresh, 50);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      clearTimeout(start);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  return (
    <>
      <button
        type="button"
        className="dm-notice-trigger"
        aria-label={`Notifications, ${data?.unread ?? 0} unread`}
        title="Notifications"
        onClick={() => {
          box.current?.showModal();
          void load("sync", undefined, 0);
        }}
      >
        <Bell size={17} aria-hidden />
        {!!data?.unread && <span>{data.unread > 99 ? "99+" : data.unread}</span>}
      </button>
      <dialog aria-labelledby="notice-title" className="dm-inbox" ref={box}>
        <header>
          <h2 id="notice-title">Notifications</h2>
          <button aria-label="Close notifications" onClick={() => box.current?.close()}>
            <X size={18} />
          </button>
        </header>
        {error ? (
          <button onClick={() => void load()}>Cannot load messages. Retry</button>
        ) : !data ? (
          <p role="status" className="ui-spinner-inline">
            <Spinner variant="flow" size={12} />
            <span>Loading messages…</span>
          </p>
        ) : (
          <>
            <div>
              <span>{data.unread} unread</span>
              <button disabled={busy || !data.unread} onClick={() => void load("all")}>
                Mark all as read
              </button>
            </div>
            {!data.items.length && <p>No notifications yet.</p>}
            <ul>
              {data.items.map((n) => (
                <li key={n.key} data-new={!n.readAt}>
                  <small>
                    {n.kind} · {new Date(n.createdAt).toISOString().slice(0, 16).replace("T", " ")} UTC
                  </small>
                  <p>{n.message}</p>
                  {!n.readAt && (
                    <button disabled={busy} onClick={() => void load("read", n.key)}>
                      Mark as read
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {(data.more || data.page > 0) && (
              <div>
                <button
                  disabled={busy || !data.page}
                  onClick={() => void load("sync", undefined, data.page - 1)}
                >
                  Newer
                </button>
                <button
                  disabled={busy || !data.more}
                  onClick={() => void load("sync", undefined, data.page + 1)}
                >
                  Older
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
