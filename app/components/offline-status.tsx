"use client";

// Plan 74: service worker registration, offline banner, update prompt,
// install prompt, and outbox flushing. Mounted once from app/layout.tsx.
//
// Placement: bottom-left, clear of the map chrome that already exists
// (stats/menu top-right in MapView, Layers bottom-right in LayerControl,
// and the plan 79 tour button top-left). The banner is text, never colour
// alone (plan 40), and shows only when offline, when an update is
// waiting, or when the browser offers installation.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { lastUpdatedLabel, shouldClearOutboxEntry } from "../../lib/offline";
import {
  deleteOutboxEntry,
  listOutbox,
  saveOutboxEntry,
} from "../../lib/offline-store";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Send every queued submission; clear only on a confirmed stored receipt. */
export async function flushOutbox(): Promise<void> {
  let entries;
  try {
    entries = await listOutbox();
  } catch {
    return;
  }
  for (const entry of entries) {
    try {
      const res = await fetch("/api/offline-submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(entry),
      });
      const body = (await res.json().catch(() => null)) as {
        stored?: unknown;
        error?: string;
      } | null;
      if (shouldClearOutboxEntry(res.status, body)) {
        await deleteOutboxEntry(entry.id);
      } else {
        await saveOutboxEntry({
          ...entry,
          attempts: entry.attempts + 1,
          lastError: body?.error ?? `Server returned ${res.status}`,
        });
      }
    } catch {
      await saveOutboxEntry({
        ...entry,
        attempts: entry.attempts + 1,
        lastError: "No connection",
      }).catch(() => undefined);
    }
  }
}

function cachedDataLabel(): string | null {
  try {
    const raw = localStorage.getItem("historical-events");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lastUpdated?: string };
    return parsed.lastUpdated
      ? lastUpdatedLabel(parsed.lastUpdated, new Date())
      : null;
  } catch {
    return null;
  }
}

export function OfflineStatus(): JSX.Element | null {
  const [online, setOnline] = useState(true);
  const [updateReady, setUpdateReady] = useState(false);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dataLabel, setDataLabel] = useState<string | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);

  const offerUpdate = useCallback((worker: ServiceWorker) => {
    waitingWorkerRef.current = worker;
    setUpdateReady(true);
  }, []);

  useEffect(() => {
    setOnline(navigator.onLine);
    setDataLabel(cachedDataLabel());

    const onOnline = (): void => {
      setOnline(true);
      setDataLabel(cachedDataLabel());
      void flushOutbox();
    };
    const onOffline = (): void => {
      setOnline(false);
      setDataLabel(cachedDataLabel());
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const onInstall = (e: Event): void => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onInstall);

    // The worker is production-only, non-negotiable: a stale worker must
    // never haunt a dev session.
    if (
      process.env.NODE_ENV === "production" &&
      "serviceWorker" in navigator
    ) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          if (registration.waiting && navigator.serviceWorker.controller) {
            offerUpdate(registration.waiting);
          }
          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (
                installing.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                offerUpdate(installing);
              }
            });
          });
          // Background Sync where available; the online listener above is
          // the fallback everywhere else (including iOS).
          const sync = (
            registration as unknown as {
              sync?: { register: (tag: string) => Promise<void> };
            }
          ).sync;
          void sync?.register("hm-outbox").catch(() => undefined);
        })
        .catch(() => undefined);

      const onMessage = (e: MessageEvent): void => {
        if ((e.data as { type?: string } | null)?.type === "FLUSH_OUTBOX") {
          void flushOutbox();
        }
      };
      navigator.serviceWorker.addEventListener("message", onMessage);
      const onControllerChange = (): void => {
        // Only reload after the reader accepted the update prompt; the
        // first install claiming the page must not reload a reading.
        if (reloadingRef.current) window.location.reload();
      };
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        onControllerChange,
      );
      return () => {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("beforeinstallprompt", onInstall);
        navigator.serviceWorker.removeEventListener("message", onMessage);
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          onControllerChange,
        );
      };
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, [offerUpdate]);

  if (online && !updateReady && !installPrompt) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex max-w-sm flex-col gap-2">
      {!online && (
        <div
          role="status"
          className="rounded-lg bg-slate-900/95 px-4 py-3 text-sm text-white shadow-xl border border-slate-700"
        >
          <p className="font-medium">You are offline.</p>
          <p>
            Showing cached map data
            {dataLabel ? `. ${dataLabel}.` : "."}{" "}
            <Link href="/offline" className="underline">
              Offline packs
            </Link>
          </p>
        </div>
      )}
      {updateReady && (
        <div
          role="status"
          className="rounded-lg bg-slate-900/95 px-4 py-3 text-sm text-white shadow-xl border border-slate-700"
        >
          <p className="font-medium">Update available.</p>
          <p>Reload when you are ready. Nothing reloads on its own.</p>
          <button
            type="button"
            className="mt-2 rounded bg-amber-500 px-3 py-1 font-medium text-slate-900"
            onClick={() => {
              reloadingRef.current = true;
              waitingWorkerRef.current?.postMessage({
                type: "SKIP_WAITING",
              });
              // If no controllerchange arrives (worker already active),
              // reload plainly rather than leaving a dead button.
              window.setTimeout(() => window.location.reload(), 1500);
            }}
          >
            Reload to update
          </button>
        </div>
      )}
      {installPrompt && (
        <div className="rounded-lg bg-slate-900/95 px-4 py-3 text-sm text-white shadow-xl border border-slate-700">
          <p>Install Historical Map to use it with no signal.</p>
          <button
            type="button"
            className="mt-2 rounded bg-amber-500 px-3 py-1 font-medium text-slate-900"
            onClick={() => {
              void installPrompt.prompt();
              void installPrompt.userChoice.then(() =>
                setInstallPrompt(null),
              );
            }}
          >
            Install app
          </button>
        </div>
      )}
    </div>
  );
}
