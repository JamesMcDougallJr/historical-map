// The year span the timeline slider covers.
//
// It used to come from the historical overlays alone (1820–2006 with the
// defaults), while the selected range started at a hardcoded [1776, 2020].
// Every event outside the overlays' span — the preview's 900 and 1200 entries,
// say — vanished the moment the timeline was switched on, and no thumb could
// reach them. The span is now the union of the overlays and the pins actually
// drawn, so "All" really is all.

/** Used only when there is nothing at all to measure. */
export const FALLBACK_TIMELINE_BOUNDS: [number, number] = [1776, 2020];

/**
 * The slider's [min, max]: the union of every overlay's year range and the
 * drawn events' year span. `eventSpan` is null when no countable pins have
 * loaded (MVT layers carry no feature list to measure).
 */
export function timelineBounds(
  overlayRanges: ReadonlyArray<readonly [number, number]>,
  eventSpan: readonly [number, number] | null,
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [lo, hi] of overlayRanges) {
    if (Number.isFinite(lo)) min = Math.min(min, lo);
    if (Number.isFinite(hi)) max = Math.max(max, hi);
  }
  if (eventSpan) {
    min = Math.min(min, eventSpan[0]);
    max = Math.max(max, eventSpan[1]);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [...FALLBACK_TIMELINE_BOUNDS];
  }
  // The slider divides by (max - min); a single-year span would be 0.
  if (max <= min) max = min + 1;
  return [min, max];
}

/**
 * Keeps a chosen range inside the bounds and at least one year wide. A range
 * chosen before more data loaded can otherwise sit partly off the track.
 */
export function clampRange(
  range: readonly [number, number],
  [min, max]: readonly [number, number],
): [number, number] {
  const lo = Math.min(Math.max(range[0], min), max - 1);
  const hi = Math.max(Math.min(range[1], max), lo + 1);
  return [lo, hi];
}

/**
 * The year span of a set of pin features, from the `min_year`/`max_year`
 * properties every layer kind emits. Pins with no dated events carry 0/0 as a
 * placeholder and are skipped.
 */
export function pinYearSpan(
  pins: ReadonlyArray<{
    minYear: unknown;
    maxYear: unknown;
    eventCount: unknown;
  }>,
): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const pin of pins) {
    const lo = pin.minYear;
    const hi = pin.maxYear;
    if (typeof lo !== "number" || typeof hi !== "number") continue;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    if (pin.eventCount === 0 || (lo === 0 && hi === 0)) continue;
    min = Math.min(min, lo);
    max = Math.max(max, hi);
  }
  return Number.isFinite(min) && Number.isFinite(max) ? [min, max] : null;
}

/**
 * Years to label under the track: round multiples of a step chosen so that
 * about ten labels fit, however long the span. A fixed decade step put 55
 * labels on top of each other once the preview reached back to 900.
 */
export function timelineMarkers(min: number, max: number): number[] {
  const steps = [10, 20, 50, 100, 200, 250, 500, 1000];
  const span = max - min;
  const step = steps.find((s) => span / s <= 10) ?? 1000;
  const markers: number[] = [];
  for (let year = Math.ceil(min / step) * step; year <= max; year += step) {
    // Years are astronomical (0 is 1 BCE). Shift round years at or below 0
    // up by one so their BCE labels come out round too: -500 would read
    // "501 BCE", -499 reads "500 BCE", and 0 becomes year 1.
    const marker = year <= 0 && year + 1 <= max ? year + 1 : year;
    markers.push(marker);
  }
  return markers;
}
