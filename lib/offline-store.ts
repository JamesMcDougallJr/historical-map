// Plan 74: IndexedDB storage for offline packs and the submissions outbox.
// Client-only. Packs stored here are never auto-evicted by the service
// worker; only the reader deletes them. No dependency: the surface needed
// is four operations over two object stores.

import type { HistoricalLocation } from "../app/map/types";
import type { PackManifest, QueuedSubmission } from "./offline";

const DB_NAME = "historical-map-offline";
const DB_VERSION = 1;

export interface StoredPack {
  manifest: PackManifest;
  locations: HistoricalLocation[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("packs")) {
        db.createObjectStore("packs", { keyPath: "manifest.id" });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const request = run(db.transaction(store, mode).objectStore(store));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(request.error ?? new Error("IndexedDB request failed"));
      }),
  );
}

export function listPacks(): Promise<StoredPack[]> {
  return tx<StoredPack[]>("packs", "readonly", (s) => s.getAll());
}

export function savePack(pack: StoredPack): Promise<void> {
  return tx("packs", "readwrite", (s) => s.put(pack)).then(() => undefined);
}

export function deletePack(id: string): Promise<void> {
  return tx("packs", "readwrite", (s) => s.delete(id)).then(() => undefined);
}

export function listOutbox(): Promise<QueuedSubmission[]> {
  return tx<QueuedSubmission[]>("outbox", "readonly", (s) => s.getAll());
}

export function saveOutboxEntry(entry: QueuedSubmission): Promise<void> {
  return tx("outbox", "readwrite", (s) => s.put(entry)).then(() => undefined);
}

export function deleteOutboxEntry(id: string): Promise<void> {
  return tx("outbox", "readwrite", (s) => s.delete(id)).then(() => undefined);
}
