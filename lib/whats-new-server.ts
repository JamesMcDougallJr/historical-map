// What's new (plan 73): server-side page/feed data over readData().
//
// The read is the whole published store, filtered in memory — the same
// shape the year pages use. The indexed (first_published_at desc) query
// the plan describes lands with the plan 37 version log; the published_at
// index added in lib/postgres-storage.ts is what it will use.

import { readData } from "./server-storage";
import { siteBase } from "./year-pages";
import {
  whatsNewPage,
  type WhatsNewFilters,
  type WhatsNewPage,
} from "./whats-new";
import type { EventSource } from "../app/map/types";

export interface WhatsNewData {
  page: WhatsNewPage;
  sources: EventSource[];
  /** Data-file/store last-updated, labelled as such — never a publish time. */
  dataLastUpdated: string;
  base: string;
  nowMs: number;
}

export async function getWhatsNewData(opts: {
  page?: number;
  filters?: WhatsNewFilters;
}): Promise<WhatsNewData> {
  const data = await readData();
  const nowMs = Date.now();
  return {
    page: whatsNewPage(data.locations, {
      page: opts.page ?? 0,
      nowMs,
      filters: opts.filters ?? {},
    }),
    sources: data.sources ?? [],
    dataLastUpdated: data.lastUpdated,
    base: siteBase(),
    nowMs,
  };
}
