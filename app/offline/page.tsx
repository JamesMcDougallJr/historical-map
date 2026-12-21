"use client";

// Plan 74: offline pack manager, cached-only search, and the queued
// submissions outbox. This page is precached by the service worker, so it
// is also the page a reader lands on when a navigation fails offline.
//
// Tile honesty: a pack stores event data for an area and time window.
// It does not bulk-download base-map tiles, because the OpenStreetMap
// tile usage policy discourages that; tiles you view while online are
// cached by the worker, bounded, and the pack shows the tile count its
// area would need so the gap is visible, not hidden.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { HistoricalLocation } from "../map/types";
import {
  OSM_ATTRIBUTION,
  bboxFromCenter,
  buildPackManifest,
  filterLocationsForPack,
  formatBytes,
  lastUpdatedLabel,
  packByteSize,
  reconcilePack,
  searchCachedEvents,
  submissionStatusLabel,
  tileCountForBbox,
  validatePackSpec,
  validateSubmission,
  type PackSpec,
  type QueuedSubmission,
  type SubmissionType,
} from "../../lib/offline";
import {
  deleteOutboxEntry,
  deletePack,
  listOutbox,
  listPacks,
  saveOutboxEntry,
  savePack,
  type StoredPack,
} from "../../lib/offline-store";
import { flushOutbox } from "../components/offline-status";

async function fetchLocations(): Promise<HistoricalLocation[]> {
  const apiKey = process.env["NEXT_PUBLIC_MAP_API_KEY"];
  const res = await fetch("/api/data/locations", {
    headers: apiKey ? { "x-api-key": apiKey } : {},
  });
  if (!res.ok) throw new Error(`Event data request failed (${res.status})`);
  const body = (await res.json()) as { locations: HistoricalLocation[] };
  return body.locations;
}

interface Estimate {
  locations: HistoricalLocation[];
  eventCount: number;
  byteSize: number;
  tileCount: number;
}

export default function OfflinePage(): JSX.Element {
  const [packs, setPacks] = useState<StoredPack[]>([]);
  const [outbox, setOutbox] = useState<QueuedSubmission[]>([]);
  const [online, setOnline] = useState(true);
  const [storageLabel, setStorageLabel] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [search, setSearch] = useState("");
  const [spec, setSpec] = useState({
    name: "",
    centerLat: "40.76",
    centerLon: "-111.89",
    radiusKm: "25",
    fromYear: "",
    toYear: "",
    minZoom: "10",
    maxZoom: "14",
  });
  const [submission, setSubmission] = useState<{
    type: SubmissionType;
    text: string;
    subjectRef: string;
  }>({ type: "correction", text: "", subjectRef: "" });

  const refresh = useCallback(async () => {
    try {
      setPacks(await listPacks());
      setOutbox(await listOutbox());
    } catch {
      setMessage("Offline storage (IndexedDB) is not available here.");
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate().catch(() => null);
      if (est && est.usage !== undefined) {
        setStorageLabel(
          `This site uses about ${formatBytes(est.usage)} on this device` +
            (est.quota ? ` of ${formatBytes(est.quota)} available.` : "."),
        );
      }
    }
  }, []);

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = (): void => setOnline(true);
    const onOffline = (): void => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void refresh();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refresh]);

  const parseSpec = (): PackSpec | null => {
    const parsed: PackSpec = {
      name: spec.name,
      centerLat: Number(spec.centerLat),
      centerLon: Number(spec.centerLon),
      radiusKm: Number(spec.radiusKm),
      minZoom: Number(spec.minZoom),
      maxZoom: Number(spec.maxZoom),
      ...(spec.fromYear ? { fromYear: Number(spec.fromYear) } : {}),
      ...(spec.toYear ? { toYear: Number(spec.toYear) } : {}),
    };
    const invalid = validatePackSpec(parsed);
    if (invalid) {
      setMessage(invalid);
      return null;
    }
    return parsed;
  };

  const onEstimate = async (): Promise<void> => {
    const parsed = parseSpec();
    if (!parsed) return;
    setMessage(null);
    try {
      const all = await fetchLocations();
      const bbox = bboxFromCenter(
        parsed.centerLat,
        parsed.centerLon,
        parsed.radiusKm,
      );
      const locations = filterLocationsForPack(
        all,
        bbox,
        parsed.fromYear,
        parsed.toYear,
      );
      setEstimate({
        locations,
        eventCount: locations.reduce((n, l) => n + l.events.length, 0),
        byteSize: packByteSize(locations),
        tileCount: tileCountForBbox(bbox, parsed.minZoom, parsed.maxZoom),
      });
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Could not fetch event data.",
      );
    }
  };

  const onDownload = async (): Promise<void> => {
    const parsed = parseSpec();
    if (!parsed) return;
    setMessage(null);
    setProgress(10);
    try {
      // Re-fetch at download time so the pack holds current data, not the
      // estimate snapshot.
      const all = await fetchLocations();
      setProgress(50);
      const bbox = bboxFromCenter(
        parsed.centerLat,
        parsed.centerLon,
        parsed.radiusKm,
      );
      const locations = filterLocationsForPack(
        all,
        bbox,
        parsed.fromYear,
        parsed.toYear,
      );
      const manifest = buildPackManifest(
        parsed,
        locations,
        new Date(),
        crypto.randomUUID(),
      );
      await savePack({ manifest, locations });
      setProgress(80);
      // Ask the worker to cache the shell pages this pack is read through.
      navigator.serviceWorker?.controller?.postMessage({
        type: "CACHE_URLS",
        urls: ["/map", "/offline"],
      });
      setProgress(100);
      setEstimate(null);
      setMessage(
        `Pack "${manifest.name}" saved: ${manifest.eventCount} events, ` +
          `${formatBytes(manifest.byteSize)}. Tiles for the area are ` +
          `cached as you view them online, not bulk-downloaded.`,
      );
      await refresh();
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Pack download failed.",
      );
    } finally {
      window.setTimeout(() => setProgress(null), 800);
    }
  };

  const onRevalidate = async (pack: StoredPack): Promise<void> => {
    try {
      const fresh = await fetchLocations();
      const { kept, withdrawnTitles } = reconcilePack(pack.locations, fresh);
      const manifest = {
        ...pack.manifest,
        locationCount: kept.length,
        eventCount: kept.reduce((n, l) => n + l.events.length, 0),
        byteSize: packByteSize(kept),
        lastValidatedAt: new Date().toISOString(),
      };
      await savePack({ manifest, locations: kept });
      setMessage(
        withdrawnTitles.length
          ? `Pack "${pack.manifest.name}" revalidated. Withdrawn since ` +
              `download and removed: ${withdrawnTitles.join(", ")}.`
          : `Pack "${pack.manifest.name}" revalidated. Nothing withdrawn.`,
      );
      await refresh();
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Revalidation failed.",
      );
    }
  };

  const onUseOnMap = (pack: StoredPack): void => {
    // Seed the map's existing localStorage store from the pack so the
    // map opens on pack data with no network.
    localStorage.setItem(
      "historical-events",
      JSON.stringify({
        version: "1.0.0",
        lastUpdated: pack.manifest.createdAt,
        locations: pack.locations,
      }),
    );
    setMessage(
      `Pack "${pack.manifest.name}" loaded. Open the map to read it offline.`,
    );
  };

  const onQueueSubmission = async (): Promise<void> => {
    const invalid = validateSubmission(submission);
    if (invalid) {
      setMessage(invalid);
      return;
    }
    const entry: QueuedSubmission = {
      id: crypto.randomUUID(),
      type: submission.type,
      text: submission.text,
      ...(submission.subjectRef
        ? { subjectRef: submission.subjectRef }
        : {}),
      queuedAt: new Date().toISOString(),
      attempts: 0,
    };
    await saveOutboxEntry(entry);
    setSubmission({ type: "correction", text: "", subjectRef: "" });
    setMessage(
      "Saved on this device, waiting for connection. It has not been sent yet.",
    );
    if (navigator.onLine) await flushOutbox();
    await refresh();
  };

  const hits = searchCachedEvents(packs, search);
  const totalPackBytes = packs.reduce((n, p) => n + p.manifest.byteSize, 0);
  const inputClass =
    "w-full rounded border border-slate-300 dark:border-slate-600 bg-transparent px-2 py-1";

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Offline map</h1>
      <p role="status" className="mt-2">
        {online
          ? "You are online. Download a pack before you lose signal."
          : "You are offline. Showing packs saved on this device."}
      </p>
      <p className="mt-2 text-sm">
        Install this site as an app from your browser menu (Add to Home
        Screen on iOS 16.4 or later) and the map shell opens with no
        network. {OSM_ATTRIBUTION}
      </p>
      {storageLabel && <p className="mt-2 text-sm">{storageLabel}</p>}
      {message && (
        <p role="status" className="mt-4 rounded bg-slate-100 dark:bg-slate-800 px-3 py-2">
          {message}
        </p>
      )}

      <section aria-labelledby="new-pack" className="mt-8">
        <h2 id="new-pack" className="text-lg font-medium">
          Download an offline pack
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="col-span-2">
            Name
            <input
              className={inputClass}
              value={spec.name}
              onChange={(e) => setSpec({ ...spec, name: e.target.value })}
              placeholder="Field trip area"
            />
          </label>
          <label>
            Centre latitude
            <input
              className={inputClass}
              inputMode="decimal"
              value={spec.centerLat}
              onChange={(e) => setSpec({ ...spec, centerLat: e.target.value })}
            />
          </label>
          <label>
            Centre longitude
            <input
              className={inputClass}
              inputMode="decimal"
              value={spec.centerLon}
              onChange={(e) => setSpec({ ...spec, centerLon: e.target.value })}
            />
          </label>
          <label>
            Radius (km)
            <input
              className={inputClass}
              inputMode="decimal"
              value={spec.radiusKm}
              onChange={(e) => setSpec({ ...spec, radiusKm: e.target.value })}
            />
          </label>
          <label>
            From year
            <input
              className={inputClass}
              inputMode="numeric"
              value={spec.fromYear}
              onChange={(e) => setSpec({ ...spec, fromYear: e.target.value })}
              placeholder="any"
            />
          </label>
          <label>
            To year
            <input
              className={inputClass}
              inputMode="numeric"
              value={spec.toYear}
              onChange={(e) => setSpec({ ...spec, toYear: e.target.value })}
              placeholder="any"
            />
          </label>
          <label>
            Zoom range
            <span className="flex gap-1">
              <input
                aria-label="Minimum zoom"
                className={inputClass}
                inputMode="numeric"
                value={spec.minZoom}
                onChange={(e) => setSpec({ ...spec, minZoom: e.target.value })}
              />
              <input
                aria-label="Maximum zoom"
                className={inputClass}
                inputMode="numeric"
                value={spec.maxZoom}
                onChange={(e) => setSpec({ ...spec, maxZoom: e.target.value })}
              />
            </span>
          </label>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="rounded border border-slate-400 px-3 py-1"
            onClick={() => void onEstimate()}
            disabled={!online}
          >
            Estimate size
          </button>
          <button
            type="button"
            className="rounded bg-amber-500 px-3 py-1 font-medium text-slate-900 disabled:opacity-50"
            onClick={() => void onDownload()}
            disabled={!online}
          >
            Download pack
          </button>
        </div>
        {estimate && (
          <p role="status" className="mt-3 text-sm">
            Estimate: {estimate.locations.length} locations,{" "}
            {estimate.eventCount} events, {formatBytes(estimate.byteSize)}{" "}
            of event data. The area spans about {estimate.tileCount} map
            tiles at those zooms; tiles are cached as you view them, not
            bulk-downloaded, so view the area online before your trip.
          </p>
        )}
        {progress !== null && (
          <div className="mt-3">
            <label htmlFor="pack-progress">Downloading pack</label>
            <progress id="pack-progress" value={progress} max={100} className="w-full" />
          </div>
        )}
      </section>

      <section aria-labelledby="your-packs" className="mt-8">
        <h2 id="your-packs" className="text-lg font-medium">
          Your packs ({formatBytes(totalPackBytes)} total)
        </h2>
        {packs.length === 0 && <p className="mt-2">No packs saved yet.</p>}
        <ul className="mt-3 flex flex-col gap-3">
          {packs.map((pack) => (
            <li
              key={pack.manifest.id}
              className="rounded border border-slate-300 dark:border-slate-600 px-3 py-2"
            >
              <p className="font-medium">{pack.manifest.name}</p>
              <p className="text-sm">
                {pack.manifest.locationCount} locations,{" "}
                {pack.manifest.eventCount} events,{" "}
                {formatBytes(pack.manifest.byteSize)}.{" "}
                {lastUpdatedLabel(pack.manifest.createdAt, new Date())}.
                Last validated {pack.manifest.lastValidatedAt.slice(0, 10)}.
              </p>
              <p className="text-sm">{pack.manifest.attribution}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded border border-slate-400 px-3 py-1"
                  onClick={() => onUseOnMap(pack)}
                >
                  Use on map
                </button>
                <Link href="/map" className="rounded border border-slate-400 px-3 py-1">
                  Open map
                </Link>
                <button
                  type="button"
                  className="rounded border border-slate-400 px-3 py-1 disabled:opacity-50"
                  onClick={() => void onRevalidate(pack)}
                  disabled={!online}
                >
                  Revalidate
                </button>
                <button
                  type="button"
                  className="rounded border border-slate-400 px-3 py-1"
                  onClick={() =>
                    void deletePack(pack.manifest.id).then(refresh)
                  }
                >
                  Delete pack
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cached-search" className="mt-8">
        <h2 id="cached-search" className="text-lg font-medium">
          Search downloaded packs
        </h2>
        <p className="text-sm">
          Search runs only over data saved on this device. It does not
          search the whole map.
        </p>
        <input
          aria-label="Search downloaded packs"
          className={`${inputClass} mt-2`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search cached events"
        />
        {search.trim() && (
          <p role="status" className="mt-2 text-sm">
            {hits.length} result{hits.length === 1 ? "" : "s"} in cached
            packs only.
          </p>
        )}
        <ul className="mt-2">
          {hits.map((hit, i) => (
            <li key={`${hit.eventTitle}-${i}`} className="py-1">
              {hit.eventTitle} - {hit.locationName} ({hit.date.slice(0, 10)})
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="outbox" className="mt-8">
        <h2 id="outbox" className="text-lg font-medium">
          Corrections and suggestions
        </h2>
        <p className="text-sm">
          Filed offline, a submission is stored on this device and sent
          when the connection returns. It is never shown as sent before
          the server confirms it stored it.
        </p>
        <div className="mt-3 flex flex-col gap-3">
          <label>
            Type
            <select
              className={inputClass}
              value={submission.type}
              onChange={(e) =>
                setSubmission({
                  ...submission,
                  type: e.target.value as SubmissionType,
                })
              }
            >
              <option value="correction">Correction</option>
              <option value="suggestion">Event suggestion</option>
            </select>
          </label>
          <label>
            About (optional event or place)
            <input
              className={inputClass}
              value={submission.subjectRef}
              onChange={(e) =>
                setSubmission({ ...submission, subjectRef: e.target.value })
              }
            />
          </label>
          <label>
            Details
            <textarea
              className={inputClass}
              rows={4}
              value={submission.text}
              onChange={(e) =>
                setSubmission({ ...submission, text: e.target.value })
              }
            />
          </label>
          <button
            type="button"
            className="self-start rounded bg-amber-500 px-3 py-1 font-medium text-slate-900"
            onClick={() => void onQueueSubmission()}
          >
            {online ? "Send submission" : "Save for when I am back online"}
          </button>
        </div>
        {outbox.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2">
            {outbox.map((entry) => (
              <li
                key={entry.id}
                className="rounded border border-slate-300 dark:border-slate-600 px-3 py-2"
              >
                <p className="text-sm font-medium">
                  {entry.type}: {submissionStatusLabel(entry)}
                </p>
                <p className="text-sm">{entry.text}</p>
                {entry.lastError && (
                  <p className="text-sm">Last attempt: {entry.lastError}</p>
                )}
                <button
                  type="button"
                  className="mt-1 rounded border border-slate-400 px-3 py-1"
                  onClick={() =>
                    void deleteOutboxEntry(entry.id).then(refresh)
                  }
                >
                  Discard
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
