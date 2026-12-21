"use client";

import { createMapClient } from "@historical-map/api-client";
import { Feature, Map as OlMap, View, Overlay } from "ol";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import TileLayer from "ol/layer/Tile";
import TileWMS from "ol/source/TileWMS";
import VectorTileLayer from "ol/layer/VectorTile";
import VectorTileSource from "ol/source/VectorTile";
import MVT from "ol/format/MVT";
import { defaults as defaultControls } from "ol/control/defaults";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import { fromLonLat, toLonLat } from "ol/proj";
import { boundingExtent } from "ol/extent";
import Point from "ol/geom/Point";
import LineString from "ol/geom/LineString";
import Style from "ol/style/Style";
import Icon from "ol/style/Icon";
import Fill from "ol/style/Fill";
import Stroke from "ol/style/Stroke";
import Text from "ol/style/Text";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import GeoJSON from "ol/format/GeoJSON";
import type {
  EventGroup,
  EventLayer,
  HistoricalEvent,
  HistoricalLocation,
  HistoricalOverlay,
} from "../types";
import {
  DEFAULT_OVERLAYS,
  mergeReorderedSubset,
  overlayInRange,
} from "../utils/overlays";
import { getEventLayers, mvtQueryString } from "../utils/event-layers";
import { setFeatureCursor } from "../utils/map-cursor";
import {
  GROUP_CONNECTIVE_THRESHOLD_KM,
  maxPairwiseDistanceKm,
} from "../utils/event-groups";
import {
  choosePopupPlacement,
  verticalSpace,
  POPUP_PIN_GAP,
  POPUP_MIN_BODY_HEIGHT,
} from "../utils/popup-placement";
import { MapPopup } from "./MapPopup";
import { PrintButton } from "../../components/print/PrintButton";
import { PrintFooter } from "../../components/print/PrintFooter";
import { PrintMapSheet } from "../../components/print/PrintMapSheet";
import {
  composeAttributions,
  composeLegend,
  windowDateLabel,
} from "../../../lib/print";
import { ScoreBadge } from "./ScoreBadge";
import { LayerControl } from "./LayerControl";
import { MapMenu } from "./MapMenu";
import {
  getProgress,
  acknowledgeEvent as ackEvent,
  getDefaultView,
  saveDefaultView,
  type MapProgress,
} from "../utils/storage";
import { getYear } from "../utils/date-utils";
import { CiteThisView } from "../../components/citable/CiteThisView";
import {
  mapViewSpec,
  type QueryFilters,
} from "../../../lib/citable-query-spec";
import {
  clampRange,
  pinYearSpan,
  timelineBounds,
} from "../utils/timeline-bounds";
import type BaseLayer from "ol/layer/Base";
import type { FeatureLike } from "ol/Feature";
// Positions OL's controls, overlays and attribution. Imported here rather than
// in a layout so both consumers get it — the Next app and the MCP App bundle.
import "ol/ol.css";

// Same-origin (no auth check on this route today — see loadLocationDetail).
const mapClient = createMapClient();

/**
 * Map-pin icon as a data URL.
 *
 * The centre dot is a **filled white circle** drawn over a solid head — not a hole
 * cut out of the path. OpenLayers hit-detects on the icon's own pixels, and a
 * transparent hole is "empty", so with the hole version the exact centre of every
 * pin head (where a user aims) hit nothing: no hover card, no click, while the rim
 * of the same pin worked. It looked random, and the e2e suites missed it because
 * they locate a pin by scanning for any pixel that hits.
 */
function pinSvg(color: string): string {
  return `data:image/svg+xml,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="32" height="32">
  <path fill="${color}" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
  <circle cx="12" cy="9" r="2.5" fill="#ffffff"/>
</svg>
`)}`;
}

// Pin icon SVG as data URL for historical events (module scope - created once)
const EVENT_PIN_SVG = pinSvg("#3b82f6");

// Reusable pin style (module scope)
const PIN_STYLE = new Style({
  image: new Icon({ anchor: [0.5, 1], src: EVENT_PIN_SVG, scale: 1 }),
});

// Home marker and layer (module scope - created once)
const homeMarker = new Feature({
  geometry: new Point(fromLonLat([-111.8864, 40.7444])),
});
homeMarker.setStyle(
  new Style({
    image: new Icon({
      anchor: [0.5, 1],
      src: "https://cdn-icons-png.flaticon.com/512/684/684908.png",
      scale: 0.07,
    }),
  }),
);
const homeVectorLayer = new VectorLayer({
  source: new VectorSource({ features: [homeMarker] }),
});
homeVectorLayer.set("layerId", "home");

function createOHMStyle() {
  return new Style({
    fill: new Fill({ color: "rgba(139, 92, 246, 0.1)" }),
    stroke: new Stroke({ color: "rgba(139, 92, 246, 0.7)", width: 1.5 }),
  });
}

/**
 * useLayoutEffect, minus the server warning.
 *
 * Placement has to run before paint or the popup shows for a frame in the wrong
 * spot, but MapView is server-rendered for the initial HTML and React warns that
 * useLayoutEffect does nothing there.
 */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Lon/lat of a pin, whichever feature flavour the layer produced. */
function featureLonLat(feature: FeatureLike): [number, number] | null {
  const geometry = feature.getGeometry();
  if (!geometry) return null;

  // MVT tiles yield RenderFeature, which has no getCoordinates() — its
  // coordinates come out flat. Plain Feature (geojson/inline) has the geometry.
  const flat =
    "getCoordinates" in geometry
      ? (geometry as Point).getCoordinates()
      : (
          geometry as unknown as { getFlatCoordinates(): number[] }
        ).getFlatCoordinates();

  if (!flat || flat.length < 2) return null;
  const [lon, lat] = toLonLat([flat[0]!, flat[1]!]);
  return [lon!, lat!];
}

/**
 * The location a pin refers to, as far as can be told from the feature alone.
 *
 * Returns a stub carrying id, name and position but no events — MVT properties
 * are flat scalars, so events never ride along in the tile. Callers fill events
 * in from `byId` (already-loaded locations, which is all the MCP App has) or by
 * fetching detail; see loadLocationDetail.
 */
function resolveLocation(
  feature: FeatureLike,
  byId: Map<string, HistoricalLocation>,
): HistoricalLocation | null {
  const id = feature.get("location_id") as string | undefined;
  if (!id) return null;

  // GeoJSON pins carry their events inline (see the /api/sources route), so the
  // popup is complete immediately. MVT pins can't, and come back with none —
  // those get filled in by loadLocationDetail.
  //
  // Checked before `byId`: the feature came from the same request that drew the
  // pin, so when it has events they are the ones that belong to it.
  let events: HistoricalEvent[] = [];
  const encoded = feature.get("events") as string | undefined;
  if (encoded) {
    try {
      events = JSON.parse(encoded) as HistoricalEvent[];
    } catch {
      events = [];
    }
  }

  // `byId` is only trusted for inline pins, which exist *because* of that list.
  // For tile and geojson pins it comes from localStorage, which can be weeks
  // out of date (it is never refreshed without an API key) — a pin sharing an
  // id with a stale entry showed the old events, so those pins fetch detail
  // from the server instead.
  const known = feature.get("inline") ? byId.get(id) : undefined;
  if (events.length === 0 && known) return known;

  const coords = featureLonLat(feature);
  if (!coords) return known ?? null;

  return {
    id,
    name: (feature.get("name") as string) ?? id,
    coordinates: coords,
    events,
  };
}

/** Pin style in a layer's own colour, so sources are distinguishable. */
function pinStyleFor(color: string | undefined): Style {
  if (!color) return PIN_STYLE;
  return new Style({
    image: new Icon({ anchor: [0.5, 1], src: pinSvg(color), scale: 1 }),
  });
}

/**
 * Builds an OpenLayers layer for an event source, switching on how it's served
 * — directly parallel to createOverlayLayer below.
 *
 * Both kinds emit the same feature properties (location_id, source_id, name,
 * min_year, max_year, event_count), so everything downstream is kind-agnostic.
 */
function buildEventLayer(
  layer: EventLayer,
  locations: HistoricalLocation[],
): BaseLayer {
  const style = pinStyleFor(layer.color);

  if (layer.kind === "inline") {
    const features = locations.map((location) => {
      const years = location.events
        .map((e) => parseInt(getYear(e.date), 10))
        .filter(Number.isFinite);
      return new Feature({
        geometry: new Point(fromLonLat(location.coordinates)),
        // Same property names the other two kinds emit, so hover, click and
        // the timeline treat all three identically.
        location_id: location.id,
        source_id: layer.id,
        name: location.name,
        min_year: years.length ? Math.min(...years) : 0,
        max_year: years.length ? Math.max(...years) : 0,
        event_count: location.events.length,
        // Marks "the events are in the `locations` prop" — the only kind of pin
        // allowed to take its card from that list; see resolveLocation.
        inline: true,
      });
    });
    const inlineLayer = new VectorLayer({
      source: new VectorSource({ features }),
      style,
    });
    inlineLayer.set("eventLayerId", layer.id);
    inlineLayer.set("layerId", "events");
    return inlineLayer;
  }

  const olLayer =
    layer.kind === "mvt"
      ? new VectorTileLayer({
          source: new VectorTileSource({
            format: new MVT(),
            url: `${layer.url}${mvtQueryString({ sourceIds: layer.sourceIds })}`,
            attributions: layer.attribution,
          }),
          style,
        })
      : new VectorLayer({
          source: new VectorSource({
            url: layer.url,
            format: new GeoJSON({ featureProjection: "EPSG:3857" }),
            attributions: layer.attribution,
          }),
          style,
        });

  olLayer.set("eventLayerId", layer.id);
  olLayer.set("layerId", "events");
  return olLayer;
}

export interface MapViewProps {
  locations: HistoricalLocation[];
  initialOverlays?: HistoricalOverlay[];
  /**
   * Event layers to render. Defaults to the registry in utils/event-layers.
   * The MCP App passes an `inline` layer, since it has no origin to fetch from.
   */
  initialEventLayers?: EventLayer[];
  /** Named sequences (EventGroup) available to drill into. Defaults to []. */
  eventGroups?: EventGroup[];
  /** Show navigation controls (Home link, Import Events link). Defaults true. */
  showNav?: boolean;
  homeHref?: string;
  importHref?: string;
  onRefresh?: () => void;
  /**
   * First-visit smart-default camera (plan 79), applied once when it
   * first arrives - locations load after mount, so it cannot be the
   * constructor view - unless the reader has already moved the map.
   * The caller only passes it for a bare first visit with no saved
   * default view; a saved view always wins. Applied instantly, never
   * animated, so prefers-reduced-motion needs no special case.
   */
  initialView?: { center: [number, number]; zoom: number } | null;
  /** Called when the reader opens (pins) an event popup. Plan 79's
   * activation event; hover alone does not count. */
  onEventOpened?: () => void;
}

export function MapView({
  locations,
  initialOverlays,
  initialEventLayers,
  eventGroups = [],
  showNav = true,
  homeHref = "/",
  importHref = "/map/import",
  onRefresh,
  initialView,
  onEventOpened,
}: MapViewProps): JSX.Element {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<Overlay | null>(null);
  const eventsLayerRef = useRef<VectorLayer | null>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  /**
   * Whether the pointer is inside the popup itself.
   *
   * The popup lives inside the map viewport, so moving through it still fires
   * pointermove on the map — which hit-tests to no pin and schedules the close.
   * Clearing the timer on mouseenter isn't enough, because the very next move
   * re-arms it; the map handler has to stand down entirely while we're in here.
   */
  const isPopupHoveredRef = useRef(false);
  const hoveredLocationIdRef = useRef<string | null>(null);
  const overlayLayersRef = useRef<Map<string, BaseLayer>>(new Map());
  const eventLayersRef = useRef<Map<string, BaseLayer>>(new Map());
  const groupConnectiveLayerRef = useRef<VectorLayer | null>(null);
  const mapRef = useRef<OlMap | null>(null);
  // Plan 79: whether the smart-default camera has been applied (or
  // forfeited by the reader moving the map first), and the latest
  // onEventOpened callback for the once-registered OL handlers.
  const initialViewSettledRef = useRef(false);
  const userMovedMapRef = useRef(false);
  const onEventOpenedRef = useRef(onEventOpened);
  useEffect(() => {
    onEventOpenedRef.current = onEventOpened;
  }, [onEventOpened]);

  const [eventLayers, setEventLayers] = useState<EventLayer[]>(
    () => initialEventLayers ?? getEventLayers(),
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  // Tile/GeoJSON features carry only location_id — the nested location object
  // can't survive MVT encoding, whose properties are flat scalars. Popups
  // resolve detail through this map, identically for both layer kinds.
  const locationsById = useMemo(
    () => new Map(locations.map((l) => [l.id, l])),
    [locations],
  );
  const locationsByIdRef = useRef(locationsById);
  useEffect(() => {
    locationsByIdRef.current = locationsById;
  }, [locationsById]);

  // Detail fetched on demand for pins whose events aren't already in memory.
  const locationCacheRef = useRef<Map<string, HistoricalLocation>>(new Map());

  /**
   * A pin's full detail, fetched by id when it didn't travel with the feature.
   *
   * Tile pins carry only scalars, so their events live behind a request. Falls
   * back to the stub when there's nothing to fetch from — offline, or the MCP
   * App's sandbox, which has no origin.
   */
  const loadLocationDetail = useCallback(
    async (stub: HistoricalLocation): Promise<HistoricalLocation> => {
      const cached = locationCacheRef.current.get(stub.id);
      if (cached) return cached;

      try {
        const location = await mapClient.getLocation(stub.id);
        if (!location) return stub;
        locationCacheRef.current.set(stub.id, location);
        return location;
      } catch {
        return stub;
      }
    },
    [],
  );

  const [hoveredLocation, setHoveredLocation] =
    useState<HistoricalLocation | null>(null);
  const [showHomeMarker, setShowHomeMarker] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const isPinnedRef = useRef(false);
  const isDraggingPopupRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [overlays, setOverlays] = useState<HistoricalOverlay[]>(
    initialOverlays ?? DEFAULT_OVERLAYS,
  );
  const [overlayLoadingState, setOverlayLoadingState] = useState<
    Record<string, boolean>
  >({});
  // null until the user moves a thumb: the range then follows the full span,
  // so switching the timeline on hides nothing by itself.
  const [chosenTimelineRange, setTimelineRange] = useState<
    [number, number] | null
  >(null);
  const [isTimelineEnabled, setIsTimelineEnabled] = useState(false);
  // Year span of the pins actually drawn; see recountPins.
  const [eventYearSpan, setEventYearSpan] = useState<[number, number] | null>(
    null,
  );
  const [minYear, maxYear] = useMemo(
    () =>
      timelineBounds(
        overlays.map((o) => o.yearRange),
        eventYearSpan,
      ),
    [overlays, eventYearSpan],
  );
  // Memoised on primitives: the MVT branch of the timeline effect refreshes
  // every tile source whenever this changes identity.
  const timelineRange = useMemo(
    () =>
      clampRange(chosenTimelineRange ?? [minYear, maxYear], [minYear, maxYear]),
    [chosenTimelineRange, minYear, maxYear],
  );
  const [progress, setProgress] = useState<MapProgress>(() => getProgress());

  /**
   * How much is actually drawn on the map.
   *
   * Not derived from the `locations` prop: on /map that comes from
   * localStorage, while the pins come from the event layers, and the two
   * disagree the moment localStorage is stale. Counting the rendered features
   * is the only answer that matches what the user is looking at.
   */
  const [pinStats, setPinStats] = useState({ locations: 0, events: 0 });
  const totalEvents = pinStats.events;

  const acknowledgedIds = useMemo(
    () => new Set(progress.acknowledgedEventIds),
    [progress],
  );

  const handleAcknowledge = useCallback((eventId: string) => {
    const updated = ackEvent(eventId);
    setProgress(updated);
  }, []);

  // Filter popup events to match timeline range
  const displayLocation = useMemo(() => {
    if (!hoveredLocation || !isTimelineEnabled) return hoveredLocation;
    return {
      ...hoveredLocation,
      events: hoveredLocation.events.filter((evt) => {
        const year = parseInt(getYear(evt.date), 10);
        return year >= timelineRange[0] && year <= timelineRange[1];
      }),
    };
  }, [hoveredLocation, isTimelineEnabled, timelineRange]);

  // Keep refs in sync
  useEffect(() => {
    hoveredLocationIdRef.current = hoveredLocation?.id ?? null;
    // The popup can go away with the pointer still over where it was (the close
    // button, or the timeline filtering its events out), and then no mouseleave
    // ever arrives. Without this the map would stay stood down for good.
    if (!hoveredLocation) isPopupHoveredRef.current = false;
  }, [hoveredLocation]);

  /**
   * Places the popup where it actually fits: above the pin by default, flipped
   * below when there's no room, and anchored to a side when it would run off a
   * left/right edge.
   *
   * A layout effect because placement needs the card's measured size, which
   * isn't known when openPopup sets the location — the content hasn't rendered
   * yet. Keyed on displayLocation rather than hoveredLocation because that's
   * what actually gets rendered (the timeline can filter events out, changing
   * the height).
   */
  useIsomorphicLayoutEffect(() => {
    const overlay = overlayRef.current;
    const map = mapRef.current;
    const el = popupRef.current;
    if (!overlay || !map || !el || !displayLocation) return;

    const place = () => {
      // Dragging moves the anchor continuously; re-flipping mid-drag would make
      // the card jump out from under the cursor.
      if (isDraggingPopupRef.current) return;

      const position = overlay.getPosition();
      const size = map.getSize();
      if (!position || !size) return;
      const pixel = map.getPixelFromCoordinate(position);
      if (!pixel) return;

      const [anchorX, anchorY] = [pixel[0] as number, pixel[1] as number];
      const [mapWidth, mapHeight] = [size[0] as number, size[1] as number];

      // The cap applies to the scrolling body, so take the header out of it —
      // measured rather than assumed, since a long location name wraps.
      const headerHeight =
        (el.firstElementChild?.firstElementChild as HTMLElement | undefined)
          ?.offsetHeight ?? 0;
      const capBody = (total: number) =>
        el.style.setProperty(
          "--popup-body-max-h",
          `${Math.max(POPUP_MIN_BODY_HEIGHT, total - headerHeight)}px`,
        );

      // Cap to whichever side has more room *before* measuring, so the height
      // we measure is the one that will actually be rendered.
      const { above, below } = verticalSpace(anchorY, mapHeight);
      capBody(Math.max(above, below));

      const placement = choosePopupPlacement({
        anchorX,
        anchorY,
        mapWidth,
        mapHeight,
        popupWidth: el.offsetWidth,
        popupHeight: el.offsetHeight,
      });

      capBody(placement.maxHeight);
      overlay.setPositioning(placement.positioning);
      overlay.setOffset(placement.offset);
    };

    place();
    // A pinned popup would otherwise drift off-screen as the user pans or zooms.
    map.on("moveend", place);
    return () => {
      map.un("moveend", place);
    };
  }, [displayLocation, isPinned]);

  useEffect(() => {
    isPinnedRef.current = isPinned;
  }, [isPinned]);

  // Create map and event features — re-runs when locations change
  useEffect(() => {
    if (!mapContainerRef.current || !popupRef.current) return;

    // Positioning and offset are the defaults; the placement effect below
    // overrides both once it can measure the card. Deliberately no autoPan —
    // it exists to compensate for fixed placement by sliding the whole map,
    // which moves pins out from under the cursor and fights that effect.
    const overlay = new Overlay({
      element: popupRef.current,
      positioning: "bottom-center",
      offset: [0, -POPUP_PIN_GAP],
    });
    overlayRef.current = overlay;

    eventLayersRef.current.clear();
    const pinLayers = eventLayers
      .filter((l) => l.enabled)
      .map((l) => {
        const olLayer = buildEventLayer(l, locations);
        eventLayersRef.current.set(l.id, olLayer);
        return olLayer;
      });

    // Kept for the timeline effect, which needs a concrete vector source.
    eventsLayerRef.current =
      (pinLayers.find((l) => l instanceof VectorLayer) as VectorLayer) ?? null;

    // Recount whenever a source finishes loading — vector sources fetch lazily
    // on first render, so the counts are zero until then. Tiled (MVT) sources
    // are fetched per tile and have no feature list to count, so their totals
    // come from the server instead (`EventLayer.locationCount/eventCount`);
    // without that the chip and the score badge's denominator read 0 for them.
    const countableSources = pinLayers
      .filter((l): l is VectorLayer => l instanceof VectorLayer)
      .map((l) => l.getSource())
      .filter((s): s is VectorSource => s !== null);
    const serverTotals = eventLayers
      .filter((l) => l.enabled && l.kind === "mvt")
      .reduce(
        (sum, l) => ({
          locations: sum.locations + (l.locationCount ?? 0),
          events: sum.events + (l.eventCount ?? 0),
        }),
        { locations: 0, events: 0 },
      );

    const recountPins = () => {
      let locationCount = serverTotals.locations;
      let eventCount = serverTotals.events;
      const pins: {
        minYear: unknown;
        maxYear: unknown;
        eventCount: unknown;
      }[] = [];
      for (const source of countableSources) {
        for (const feature of source.getFeatures()) {
          locationCount += 1;
          eventCount += (feature.get("event_count") as number) ?? 0;
          pins.push({
            minYear: feature.get("min_year"),
            maxYear: feature.get("max_year"),
            eventCount: feature.get("event_count"),
          });
        }
      }
      setPinStats({ locations: locationCount, events: eventCount });
      const span = pinYearSpan(pins);
      // Keep the old tuple when nothing changed, so the bounds don't re-render.
      setEventYearSpan((prev) =>
        prev && span && prev[0] === span[0] && prev[1] === span[1]
          ? prev
          : span,
      );
    };

    countableSources.forEach((s) => s.on("change", recountPins));
    recountPins();

    // This effect re-runs (and rebuilds the map) whenever `locations` or
    // `eventLayers` change, not just on first mount. Carrying over the live
    // camera position from the map being replaced means a data refresh
    // doesn't yank the user back to the default view mid-session; only a
    // genuine first mount falls back to the persisted default.
    // Layers that handlers and later effects add to the map: historical
    // overlays, the home marker and a selected group's connecting lines.
    // Rebuilding for new data (toggling an event layer, the 5 s refresh)
    // used to drop them, so overlays vanished while their toggles still
    // read on. Carry them onto the new map, overlays below the pins as
    // they were inserted, the rest on top.
    const previousLayers = mapRef.current?.getLayers().getArray() ?? [];
    const overlayLayerSet = new Set(overlayLayersRef.current.values());
    const carriedBelowPins = previousLayers.filter((l) =>
      overlayLayerSet.has(l),
    );
    const carriedAbovePins = previousLayers.filter(
      (l) => l === homeVectorLayer || l === groupConnectiveLayerRef.current,
    );
    mapRef.current?.getLayers().clear();

    const previousView = mapRef.current?.getView();
    const previousCenter = previousView?.getCenter();
    const previousZoom = previousView?.getZoom();
    const constructorView =
      previousCenter && previousZoom !== undefined
        ? { center: previousCenter, zoom: previousZoom }
        : (() => {
            const stored = getDefaultView();
            return { center: fromLonLat(stored.center), zoom: stored.zoom };
          })();

    const map = new OlMap({
      layers: [
        new TileLayer({
          source: new OSM(),
        }),
        ...carriedBelowPins,
        ...pinLayers,
        ...carriedAbovePins,
      ],
      overlays: [overlay],
      view: new View(constructorView),
      // Drop OL's zoom/rotate buttons. The attribution stays: OSM's ODbL
      // requires it, and ol/source/OSM sets attributionsCollapsible:false so
      // OpenLayers keeps it visible. Deliberately not passing `collapsible` —
      // doing so overrides that safeguard and drops the credit entirely.
      // Compactness is handled by .map-attribution in global.css.
      controls: defaultControls({
        zoom: false,
        rotate: false,
        attributionOptions: { className: "ol-attribution map-attribution" },
      }),
      target: mapContainerRef.current,
    });
    mapRef.current = map;

    // OL measures its target once at construction and caches that size; a
    // frame where the container is briefly 0×0 — mid-hydration, or before a
    // web font finishes loading and reflows the page — leaves the map
    // permanently blank with no error, since nothing after that first measure
    // ever asks it to look again. Only surfaced under a production build: dev
    // mode's slower first paint happens to dodge the race. A ResizeObserver
    // catches every future layout change; `updateSize()` on the next frame
    // catches the construction-time case where the observer hasn't fired yet.
    const resizeObserver = new ResizeObserver(() => map.updateSize());
    resizeObserver.observe(mapContainerRef.current);
    requestAnimationFrame(() => map.updateSize());

    // The above still leaves first paint riding on requestAnimationFrame,
    // which a backgrounded/unfocused tab throttles or pauses outright
    // (verified via document.hidden while debugging a blank map that only
    // painted once a click or drag forced a synchronous render) — a tab
    // opened in the background, or a browser-automation session driving a
    // non-foreground tab, would otherwise sit blank indefinitely with a
    // perfectly correct size and no error. renderSync() paints immediately,
    // independent of rAF ever firing; harmless to call redundantly since OL
    // no-ops a render against an already-current frame.
    map.renderSync();

    // Dev-only console handles, stripped from production builds: the map itself
    // for hit testing and layer state, and the popup/hover refs, which React
    // DevTools can't show. They're refs rather than state because OL's handlers
    // are registered once and would close over stale values. See CLAUDE.md.
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __olMap?: OlMap; __olDebug?: unknown }).__olMap =
        map;
      (window as unknown as { __olDebug?: unknown }).__olDebug = {
        popupHovered: isPopupHoveredRef,
        hoverTimeout: hoverTimeoutRef,
        pinned: isPinnedRef,
        hoveredId: hoveredLocationIdRef,
      };
    }

    /**
     * Opens the popup on a pin, once there is something to show in it.
     *
     * Pins whose events travelled with them (geojson, inline) open on the spot.
     * Tile pins carry only an id, so we wait for the detail rather than opening
     * on a stub, which showed an empty popup for a frame before correcting
     * itself. A pin implies events, so if none arrive we open nothing at all.
     */
    const openPopup = async (
      stub: HistoricalLocation,
      pinned: boolean,
    ): Promise<void> => {
      const full =
        stub.events.length > 0 ? stub : await loadLocationDetail(stub);
      // The pointer may have moved on while the detail was in flight.
      if (hoveredLocationIdRef.current !== stub.id) return;
      // Nothing to say about this pin: leave the popup shut rather than open an
      // empty one. Shouldn't happen — a pin implies events — but if the detail
      // request fails we show nothing instead of claiming there are no events.
      if (full.events.length === 0) return;

      setHoveredLocation(full);
      overlay.setPosition(fromLonLat(full.coordinates));
      if (pinned) {
        setIsPinned(true);
        onEventOpenedRef.current?.();
      }
    };

    // Keep the popup up while the pointer is inside it, so a card can be read
    // without pinning it.
    //
    // Native listeners rather than React's onMouseEnter/onMouseLeave: OL moves
    // this element into its own overlay container, and React's synthetic
    // enter/leave did not fire for it there. Plain mouseenter/mouseleave on the
    // element do, verified against the live map.
    const popupEl = popupRef.current;
    const onPopupEnter = () => {
      isPopupHoveredRef.current = true;
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
        hoverTimeoutRef.current = null;
      }
    };
    const onPopupLeave = () => {
      isPopupHoveredRef.current = false;
      if (isPinnedRef.current) return;
      hoverTimeoutRef.current = setTimeout(() => {
        setHoveredLocation(null);
        overlay.setPosition(undefined);
      }, 300);
    };
    popupEl.addEventListener("mouseenter", onPopupEnter);
    popupEl.addEventListener("mouseleave", onPopupLeave);

    map.on("pointermove", (evt) => {
      if (evt.dragging) {
        // Panning: the grab hand (global.css), even if a pin is under the pointer.
        setFeatureCursor(map, false);
        return;
      }
      // Browsing inside the popup — leave it alone until the pointer exits it.
      if (isPopupHoveredRef.current) return;

      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
        hoverTimeoutRef.current = null;
      }

      const pixel = map.getEventPixel(evt.originalEvent);
      const feature = map.forEachFeatureAtPixel(pixel, (f) => f, {
        layerFilter: (layer) => layer.get("layerId") === "events",
      });

      if (isPinnedRef.current) {
        setFeatureCursor(map, Boolean(feature));
        return;
      }

      if (feature) {
        const locationData = resolveLocation(feature, locationsByIdRef.current);
        if (locationData && locationData.id !== hoveredLocationIdRef.current) {
          hoveredLocationIdRef.current = locationData.id;
          void openPopup(locationData, false);
        }
        setFeatureCursor(map, true);
      } else {
        hoverTimeoutRef.current = setTimeout(() => {
          setHoveredLocation(null);
          overlay.setPosition(undefined);
        }, 300);
        setFeatureCursor(map, false);
      }
    });

    map.on("click", (evt) => {
      const pixel = map.getEventPixel(evt.originalEvent);
      const feature = map.forEachFeatureAtPixel(pixel, (f) => f, {
        layerFilter: (layer) => layer.get("layerId") === "events",
      });

      if (feature) {
        const locationData = resolveLocation(feature, locationsByIdRef.current);
        if (locationData) {
          hoveredLocationIdRef.current = locationData.id;
          void openPopup(locationData, true);
        }
      } else {
        if (isPinnedRef.current) {
          setIsPinned(false);
          setHoveredLocation(null);
          overlay.setPosition(undefined);
        }
      }
    });

    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
      popupEl.removeEventListener("mouseenter", onPopupEnter);
      popupEl.removeEventListener("mouseleave", onPopupLeave);
      countableSources.forEach((s) => s.un("change", recountPins));
      resizeObserver.disconnect();
      map.setTarget(undefined);
    };
  }, [locations, eventLayers, loadLocationDetail]);

  // Plan 79 smart default: apply the first-visit camera once, when it
  // arrives with the locations, unless the reader got there first.
  // Declared after the map-creation effect so mapRef is set; when that
  // effect rebuilds the map for new locations it carries the live
  // camera over, so the applied view survives the rebuild.
  useEffect(() => {
    const container = mapContainerRef.current;
    const markMoved = () => {
      userMovedMapRef.current = true;
    };
    container?.addEventListener("pointerdown", markMoved);
    container?.addEventListener("wheel", markMoved, { passive: true });
    container?.addEventListener("touchstart", markMoved, { passive: true });
    return () => {
      container?.removeEventListener("pointerdown", markMoved);
      container?.removeEventListener("wheel", markMoved);
      container?.removeEventListener("touchstart", markMoved);
    };
  }, []);

  useEffect(() => {
    if (!initialView || initialViewSettledRef.current) return;
    const map = mapRef.current;
    if (!map) return;
    initialViewSettledRef.current = true;
    if (userMovedMapRef.current) return;
    map.getView().setCenter(fromLonLat(initialView.center));
    map.getView().setZoom(initialView.zoom);
  }, [initialView]);

  // Filter pins by timeline range.
  //
  // Each layer kind applies the same range its own way: geojson layers hide
  // out-of-range features in memory, MVT layers re-request tiles with the range
  // as query params so the filtering happens in PostGIS. TimelineSlider is
  // unaware of either.
  useEffect(() => {
    const [fromYear, toYear] = timelineRange;

    for (const layer of eventLayers) {
      const olLayer = eventLayersRef.current.get(layer.id);
      if (!olLayer) continue;

      if (layer.kind === "mvt") {
        const source = (olLayer as VectorTileLayer).getSource();
        if (!source) continue;
        // Rebuilt from scratch, not appended — `sourceIds` must be included
        // every time or a timeline move silently drops the layer's filter.
        const qs = mvtQueryString({
          sourceIds: layer.sourceIds,
          ...(isTimelineEnabled ? { fromYear, toYear } : {}),
        });
        source.setUrl(`${layer.url}${qs}`);
        source.refresh();
        continue;
      }

      const source = (olLayer as VectorLayer).getSource();
      if (!source) continue;
      const style = pinStyleFor(layer.color);
      source.getFeatures().forEach((feature) => {
        if (!isTimelineEnabled) {
          feature.setStyle(style);
          return;
        }
        // Pins carry their own year span, so this works without the full
        // event list — the same properties the MVT function emits.
        const min = (feature.get("min_year") as number) ?? -Infinity;
        const max = (feature.get("max_year") as number) ?? Infinity;
        const inRange = max >= fromYear && min <= toYear;
        feature.setStyle(inRange ? style : new Style({}));
      });
    }
  }, [timelineRange, isTimelineEnabled, eventLayers]);

  // Filter/connect pins for a selected Sequence (EventGroup).
  //
  // Simplification: when a group is selected, this takes precedence over the
  // timeline's pin-hiding — group members show regardless of year, since
  // drilling into a named sequence is a deliberate action. The timeline still
  // filters overlays. If the user moves the timeline slider while a group is
  // selected, the timeline effect above will overwrite these per-feature
  // styles on its own next run; the two effects don't coordinate beyond that.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const clearConnectiveLayer = () => {
      if (groupConnectiveLayerRef.current) {
        map.removeLayer(groupConnectiveLayerRef.current);
        groupConnectiveLayerRef.current = null;
      }
    };

    // Falls back to the layer's own style function/style — the same reset
    // the timeline effect uses when disabled.
    const restoreEventStyles = () => {
      for (const olLayer of Array.from(eventLayersRef.current.values())) {
        if (!(olLayer instanceof VectorLayer)) continue;
        const source = olLayer.getSource();
        source
          ?.getFeatures()
          .forEach((feature: Feature) => feature.setStyle(undefined));
      }
    };

    if (!selectedGroupId) {
      clearConnectiveLayer();
      restoreEventStyles();
      return;
    }

    const group = eventGroups.find((g) => g.id === selectedGroupId);
    if (!group) {
      clearConnectiveLayer();
      restoreEventStyles();
      return;
    }

    // Resolve member ids to {event, location} pairs, in memberEventIds order.
    // Unknown ids are skipped rather than thrown on.
    const orderedPairs: {
      event: HistoricalEvent;
      location: HistoricalLocation;
    }[] = [];
    for (const eventId of group.memberEventIds) {
      for (const location of locations) {
        const event = location.events.find((e) => e.id === eventId);
        if (event) {
          orderedPairs.push({ event, location });
          break;
        }
      }
    }

    const memberLocationIds = new Set(
      orderedPairs.map((pair) => pair.location.id),
    );

    // Hide every event pin that isn't a member of this group. MVT layers are
    // left alone — a plain in-memory restyle needs already-loaded vector
    // features, which tile layers don't expose.
    for (const olLayer of Array.from(eventLayersRef.current.values())) {
      if (!(olLayer instanceof VectorLayer)) continue;
      const source = olLayer.getSource();
      source?.getFeatures().forEach((feature: Feature) => {
        const locationId = feature.get("location_id") as string | undefined;
        feature.setStyle(
          locationId && memberLocationIds.has(locationId)
            ? undefined
            : new Style({}),
        );
      });
    }

    if (orderedPairs.length === 0) {
      clearConnectiveLayer();
      return;
    }

    // Number each member's pin with its 1-based sequence order, layered on
    // top of its existing pin style.
    orderedPairs.forEach(({ location }, index) => {
      for (const [layerId, olLayer] of Array.from(
        eventLayersRef.current.entries(),
      )) {
        if (!(olLayer instanceof VectorLayer)) continue;
        const source = olLayer.getSource();
        const feature = source
          ?.getFeatures()
          .find((f: Feature) => f.get("location_id") === location.id);
        if (!feature) continue;

        const eventLayer = eventLayers.find((l) => l.id === layerId);
        const baseStyle = pinStyleFor(eventLayer?.color);
        feature.setStyle(
          new Style({
            image: baseStyle.getImage() ?? undefined,
            text: new Text({
              text: String(index + 1),
              offsetY: -34,
              font: "bold 13px sans-serif",
              fill: new Fill({ color: "#ffffff" }),
              stroke: new Stroke({ color: "#1e293b", width: 3 }),
            }),
          }),
        );
      }
    });

    const coords = orderedPairs.map(
      (pair) => pair.location.coordinates as [number, number],
    );
    const distance = maxPairwiseDistanceKm(coords);

    if (distance > GROUP_CONNECTIVE_THRESHOLD_KM) {
      // Spread out: leave the hide-non-members styling in place, no path,
      // no forced zoom.
      clearConnectiveLayer();
      return;
    }

    const lineFeatures = [];
    for (let i = 0; i < orderedPairs.length - 1; i++) {
      const from = orderedPairs[i]!.location.coordinates;
      const to = orderedPairs[i + 1]!.location.coordinates;
      lineFeatures.push(
        new Feature({
          geometry: new LineString([fromLonLat(from), fromLonLat(to)]),
        }),
      );
    }

    const lineStyle = new Style({
      stroke: new Stroke({ color: "#1e293b", width: 2, lineDash: [6, 4] }),
    });

    let connectiveLayer = groupConnectiveLayerRef.current;
    if (!connectiveLayer) {
      connectiveLayer = new VectorLayer({
        source: new VectorSource({ features: lineFeatures }),
        style: lineStyle,
      });
      connectiveLayer.set("layerId", "group-connective");
      groupConnectiveLayerRef.current = connectiveLayer;
      map.addLayer(connectiveLayer);
    } else {
      const source = connectiveLayer.getSource();
      source?.clear();
      source?.addFeatures(lineFeatures);
    }

    const extent = boundingExtent(coords.map((c) => fromLonLat(c)));
    map.getView().fit(extent, { padding: [80, 80, 80, 80], maxZoom: 12 });
  }, [selectedGroupId, eventGroups, locations]);

  const handleToggleEventLayer = useCallback((id: string) => {
    setEventLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, enabled: !l.enabled } : l)),
    );
  }, []);

  const handleSetDefaultView = useCallback(() => {
    const view = mapRef.current?.getView();
    const center = view?.getCenter();
    const zoom = view?.getZoom();
    if (!center || zoom === undefined) return;
    saveDefaultView({ center: toLonLat(center) as [number, number], zoom });
  }, []);

  const handleClosePopup = useCallback(() => {
    isPopupHoveredRef.current = false;
    setHoveredLocation(null);
    setIsPinned(false);
    overlayRef.current?.setPosition(undefined);
  }, []);

  // Drag-to-reposition for pinned popups
  const handlePopupDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingPopupRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };

    const overlay = overlayRef.current;
    const map = mapRef.current;
    if (!overlay || !map) return;

    const startPosition = overlay.getPosition();
    if (!startPosition) return;

    const px = map.getPixelFromCoordinate(startPosition);
    if (!px || px[0] == null || px[1] == null) return;
    const startPixel: [number, number] = [px[0] as number, px[1] as number];

    // Disable map pan while dragging popup
    map.getInteractions().forEach((interaction) => {
      if (interaction.constructor.name === "DragPan") {
        interaction.setActive(false);
      }
    });

    const onMouseMove = (moveEvt: MouseEvent) => {
      if (!isDraggingPopupRef.current || !dragStartRef.current) return;
      const dx = moveEvt.clientX - dragStartRef.current.x;
      const dy = moveEvt.clientY - dragStartRef.current.y;
      const newPixel: [number, number] = [
        startPixel[0] + dx,
        startPixel[1] + dy,
      ];
      const newCoord = map.getCoordinateFromPixel(newPixel);
      if (newCoord) overlay.setPosition(newCoord);
    };

    const onMouseUp = () => {
      isDraggingPopupRef.current = false;
      dragStartRef.current = null;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      // Re-enable map pan
      map.getInteractions().forEach((interaction) => {
        if (interaction.constructor.name === "DragPan") {
          interaction.setActive(true);
        }
      });
    };

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, []);

  const handleToggleHomeOverlay = () => {
    if (!mapRef.current) return;
    const hasHomeLayer = mapRef.current
      .getLayers()
      .getArray()
      .some((layer) => layer.get("layerId") === "home");
    if (hasHomeLayer) {
      mapRef.current.removeLayer(homeVectorLayer);
      setShowHomeMarker(false);
    } else {
      mapRef.current.addLayer(homeVectorLayer);
      setShowHomeMarker(true);
    }
  };

  const createOverlayLayer = useCallback(
    async (overlay: HistoricalOverlay): Promise<BaseLayer | null> => {
      const map = mapRef.current;
      if (!map) return null;

      setOverlayLoadingState((prev) => ({ ...prev, [overlay.id]: true }));
      try {
        switch (overlay.source) {
          case "allmaps": {
            if (!overlay.annotationUrl) return null;
            const { WarpedMapLayer, WarpedMapSource } =
              await import("@allmaps/openlayers");
            const warpedMapSource = new WarpedMapSource();
            await warpedMapSource.addGeoreferenceAnnotation(
              overlay.annotationUrl,
            );
            const warpedLayer = new WarpedMapLayer({
              source: warpedMapSource,
              opacity: overlay.opacity,
            });
            warpedLayer.set("overlayId", overlay.id);
            return warpedLayer;
          }
          case "ohm": {
            const ohmLayer = new VectorTileLayer({
              source: new VectorTileSource({
                format: new MVT(),
                url:
                  overlay.tileUrl ||
                  "https://vtiles.openhistoricalmap.org/maps/osm/{z}/{x}/{y}.pbf",
                attributions: overlay.attribution,
              }),
              opacity: overlay.opacity,
              style: createOHMStyle(),
            });
            ohmLayer.set("overlayId", overlay.id);
            return ohmLayer;
          }
          case "usgs": {
            const usgsLayer = new TileLayer({
              source: new TileWMS({
                url:
                  overlay.tileUrl ||
                  "https://basemap.nationalmap.gov/arcgis/services/USGSImageryTopo/MapServer/WMSServer",
                params: { LAYERS: "0" },
                attributions: overlay.attribution,
              }),
              opacity: overlay.opacity,
            });
            usgsLayer.set("overlayId", overlay.id);
            return usgsLayer;
          }
          case "custom": {
            if (!overlay.tileUrl) return null;
            const customLayer = new TileLayer({
              source: new XYZ({
                url: overlay.tileUrl,
                attributions: overlay.attribution,
              }),
              opacity: overlay.opacity,
            });
            customLayer.set("overlayId", overlay.id);
            return customLayer;
          }
          default:
            return null;
        }
      } catch (error) {
        console.error(
          `Failed to create layer for overlay ${overlay.id}:`,
          error,
        );
        return null;
      } finally {
        setOverlayLoadingState((prev) => ({ ...prev, [overlay.id]: false }));
      }
    },
    [],
  );

  const handleToggleOverlay = useCallback(
    async (id: string) => {
      const map = mapRef.current;
      if (!map) return;

      setOverlays((prev) =>
        prev.map((o) => (o.id === id ? { ...o, enabled: !o.enabled } : o)),
      );

      const overlay = overlays.find((o) => o.id === id);
      if (!overlay) return;

      const existingLayer = overlayLayersRef.current.get(id);

      if (overlay.enabled) {
        if (existingLayer) {
          map.removeLayer(existingLayer);
          overlayLayersRef.current.delete(id);
        }
      } else {
        if (existingLayer) {
          map.addLayer(existingLayer);
        } else {
          const newLayer = await createOverlayLayer(overlay);
          if (newLayer) {
            overlayLayersRef.current.set(id, newLayer);
            const layers = map.getLayers().getArray();
            const eventsLayerIndex = layers.findIndex(
              (l) => l.get("layerId") === "events",
            );
            if (eventsLayerIndex > 0) {
              map.getLayers().insertAt(eventsLayerIndex, newLayer);
            } else {
              map.addLayer(newLayer);
            }
          }
        }
      }
    },
    [overlays, createOverlayLayer],
  );

  const handleOpacityChange = useCallback((id: string, opacity: number) => {
    setOverlays((prev) =>
      prev.map((o) => (o.id === id ? { ...o, opacity } : o)),
    );
    const layer = overlayLayersRef.current.get(id);
    if (layer) layer.setOpacity(opacity);
  }, []);

  const handleAddOverlay = useCallback(
    async (overlay: HistoricalOverlay) => {
      setOverlays((prev) => [...prev, overlay]);
      if (overlay.enabled && mapRef.current) {
        const newLayer = await createOverlayLayer(overlay);
        if (newLayer) {
          overlayLayersRef.current.set(overlay.id, newLayer);
          const map = mapRef.current;
          const layers = map.getLayers().getArray();
          const eventsLayerIndex = layers.findIndex(
            (l) => l.get("layerId") === "events",
          );
          if (eventsLayerIndex > 0) {
            map.getLayers().insertAt(eventsLayerIndex, newLayer);
          } else {
            map.addLayer(newLayer);
          }
        }
      }
    },
    [createOverlayLayer],
  );

  const handleRemoveOverlay = useCallback((id: string) => {
    const map = mapRef.current;
    if (!map) return;
    setOverlays((prev) => prev.filter((o) => o.id !== id));
    const layer = overlayLayersRef.current.get(id);
    if (layer) {
      map.removeLayer(layer);
      overlayLayersRef.current.delete(id);
    }
  }, []);

  const handleReorderOverlays = useCallback(
    (reorderedOverlays: HistoricalOverlay[]) => {
      // The list may show only the overlays inside the timeline's years, so
      // the drag reorders a subset. Merge it back, or the hidden overlays
      // would be dropped from state.
      const merged = mergeReorderedSubset(overlays, reorderedOverlays);
      setOverlays(merged);
      const map = mapRef.current;
      if (!map) return;
      const layers = map.getLayers();
      merged.forEach((overlay) => {
        const layer = overlayLayersRef.current.get(overlay.id);
        if (layer && overlay.enabled) {
          layers.remove(layer);
          const eventsLayerIndex = layers
            .getArray()
            .findIndex((l) => l.get("layerId") === "events");
          if (eventsLayerIndex > 0) {
            layers.insertAt(eventsLayerIndex, layer);
          } else {
            layers.push(layer);
          }
        }
      });
    },
    [overlays],
  );

  const filteredOverlays = isTimelineEnabled
    ? overlays.filter((o) => overlayInRange(o, timelineRange))
    : overlays;

  // Print (plan 78): the whole current view as one sheet - flattened map
  // image, scale bar, legend, window date, then the events in view as a
  // semantic list. Web surface only: the MCP embed (showNav=false) has
  // no paper to print to. The event list reads the locations in memory;
  // when an MVT layer is on, tile-only pins may not be in memory, and
  // the sheet says so rather than claiming completeness.
  const getPrintMap = useCallback(() => mapRef.current, []);
  const printWindowLabel = windowDateLabel(
    isTimelineEnabled,
    isTimelineEnabled ? timelineRange : null,
  );
  const printLegend = composeLegend(eventLayers, filteredOverlays);
  const printAttributions = composeAttributions([
    ...eventLayers,
    ...filteredOverlays,
  ]);
  const printListNote = eventLayers.some((l) => l.enabled && l.kind === "mvt")
    ? "Listed from the event data loaded in this browser; pins served only as map tiles may not appear in this list."
    : undefined;

  // The layer list hides overlays outside the timeline's years, so hide their
  // map layers too. Otherwise an enabled overlay stays drawn with no toggle in
  // the list to turn it off.
  useEffect(() => {
    for (const overlay of overlays) {
      const layer = overlayLayersRef.current.get(overlay.id);
      if (!layer) continue;
      layer.setVisible(
        !isTimelineEnabled || overlayInRange(overlay, timelineRange),
      );
    }
  }, [overlays, isTimelineEnabled, timelineRange]);

  return (
    <div className="relative h-full w-full">
      {/* Stats, score and the map menu — one row, so they can't overlap. Both
          stats and ScoreBadge used to position themselves absolutely in the
          same corner and collide. */}
      {/* Below lg the search box spans the top row and the Years link and
          tour button take the second, so these controls drop to a third
          row, wrapping to two lines on a phone; from lg up there is room
          beside the search box. */}
      <div data-print-hide="" className="absolute top-[8.5rem] right-4 z-10 flex max-w-[calc(100%-2rem)] flex-wrap items-center justify-end gap-2 lg:top-4 [&>*]:shrink-0">
        <div
          data-testid="pin-stats"
          className="bg-black/60 backdrop-blur-sm px-3 py-2 rounded-lg text-sm text-white shadow-lg whitespace-nowrap"
        >
          {pinStats.locations} location{pinStats.locations !== 1 ? "s" : ""},{" "}
          {pinStats.events} event{pinStats.events !== 1 ? "s" : ""}
        </div>
        <ScoreBadge
          points={progress.points}
          acknowledged={progress.acknowledgedEventIds.length}
          total={totalEvents}
        />
        {/* Cite this view (plan 76): the spec is read at click time from
            the live viewport, timeline, group and enabled source layers,
            then executed and stored server-side against the published
            dataset. Locally imported pins are not part of the published
            set and so are not part of the citation. */}
        <CiteThisView
          getSpec={() => {
            const filters: QueryFilters = {};
            const map = mapRef.current;
            const size = map?.getSize();
            if (map && size) {
              const extent = map.getView().calculateExtent(size);
              const minCorner = toLonLat([extent[0]!, extent[1]!]);
              const maxCorner = toLonLat([extent[2]!, extent[3]!]);
              filters.bbox = [
                Math.max(-180, minCorner[0]!),
                Math.max(-90, minCorner[1]!),
                Math.min(180, maxCorner[0]!),
                Math.min(90, maxCorner[1]!),
              ];
            }
            if (isTimelineEnabled) {
              filters.fromYear = timelineRange[0];
              filters.toYear = timelineRange[1];
            }
            if (selectedGroupId) {
              filters.groupId = selectedGroupId;
              filters.includeDescendants = true;
            }
            const sourceIds = eventLayers
              .filter((layer) => layer.enabled && layer.sourceIds?.length)
              .flatMap((layer) => layer.sourceIds ?? []);
            const allSourceIds = eventLayers.flatMap(
              (layer) => layer.sourceIds ?? [],
            );
            if (
              sourceIds.length > 0 &&
              sourceIds.length < allSourceIds.length
            ) {
              filters.sourceIds = sourceIds;
            }
            return mapViewSpec(filters);
          }}
        />
        {showNav && (
          <PrintButton
            label="Print"
            className="bg-black/60 backdrop-blur-sm px-3 py-2 rounded-lg text-sm text-white shadow-lg whitespace-nowrap"
          />
        )}
        {showNav && (
          <MapMenu
            onRefresh={onRefresh}
            importHref={importHref}
            onSetDefaultView={handleSetDefaultView}
          />
        )}
      </div>

      {/* Map Container */}
      <div ref={mapContainerRef} data-print-live-map="" className="h-full w-full" />

      {/* Layer Control (includes the Timeline filter as its first section) */}
      <div data-print-hide="">
      <LayerControl
        eventLayers={eventLayers}
        onToggleEventLayer={handleToggleEventLayer}
        eventGroups={eventGroups}
        selectedGroupId={selectedGroupId}
        onSelectGroup={setSelectedGroupId}
        overlays={filteredOverlays}
        onToggleOverlay={handleToggleOverlay}
        onOpacityChange={handleOpacityChange}
        onAddOverlay={handleAddOverlay}
        onRemoveOverlay={handleRemoveOverlay}
        onReorderOverlays={handleReorderOverlays}
        isLoading={overlayLoadingState}
        minYear={minYear}
        maxYear={maxYear}
        timelineRange={timelineRange}
        onTimelineRangeChange={setTimelineRange}
        isTimelineEnabled={isTimelineEnabled}
        onTimelineToggle={setIsTimelineEnabled}
      />
      </div>

      {/* Popup */}
      {/* Hover in/out is wired natively in the map effect — see onPopupEnter. */}
      <div ref={popupRef} data-print-hide="">
        <MapPopup
          location={displayLocation}
          onClose={handleClosePopup}
          isPinned={isPinned}
          onHeaderMouseDown={handlePopupDragStart}
          acknowledgedIds={acknowledgedIds}
          onAcknowledge={handleAcknowledge}
        />
      </div>

      {showNav && (
        <>
          <PrintMapSheet
            getMap={getPrintMap}
            title="Historical Map"
            windowLabel={printWindowLabel}
            legend={printLegend}
            attributions={printAttributions}
            locations={locations}
            yearRange={isTimelineEnabled ? timelineRange : null}
            includeEventList
            listNote={printListNote}
          />
          <PrintFooter
            citeLine={`"Historical Map" (${printWindowLabel}). Historical Map.`}
            pageFamily="map"
          />
        </>
      )}
    </div>
  );
}
