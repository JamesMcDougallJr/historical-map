// localStorage read/write utilities for historical events

import type {
  EventGroup,
  HistoricalEventsData,
  HistoricalLocation,
  HistoricalEvent,
} from "../types";

const STORAGE_KEY = "historical-events";

// Default data structure. Built fresh on every call: callers push into the
// arrays they get back, and a shared default would carry those edits over.
function defaultData(): HistoricalEventsData {
  return {
    version: "1.0.0",
    lastUpdated: new Date().toISOString(),
    locations: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Get all historical events data from localStorage
 */
export function getEventsData(): HistoricalEventsData {
  if (typeof window === "undefined") return defaultData();

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return defaultData();

    const data: unknown = JSON.parse(stored);
    if (!isRecord(data) || !Array.isArray(data["locations"])) {
      console.error("Ignoring malformed historical events in localStorage");
      return defaultData();
    }
    return data as unknown as HistoricalEventsData;
  } catch {
    console.error("Failed to parse historical events from localStorage");
    return defaultData();
  }
}

/**
 * Save all historical events data to localStorage
 */
export function saveEventsData(data: HistoricalEventsData): void {
  if (typeof window === "undefined") return;

  try {
    const toSave: HistoricalEventsData = {
      ...data,
      lastUpdated: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (error) {
    console.error("Failed to save historical events to localStorage:", error);
  }
}

/**
 * Get all locations
 */
export function getLocations(): HistoricalLocation[] {
  return getEventsData().locations;
}

/**
 * Get a single location by ID
 */
export function getLocation(
  locationId: string,
): HistoricalLocation | undefined {
  return getLocations().find((loc) => loc.id === locationId);
}

/**
 * Add or update a location
 */
export function saveLocation(location: HistoricalLocation): void {
  const data = getEventsData();
  const existingIndex = data.locations.findIndex(
    (loc) => loc.id === location.id,
  );

  if (existingIndex >= 0) {
    data.locations[existingIndex] = location;
  } else {
    data.locations.push(location);
  }

  saveEventsData(data);
}

/**
 * Delete a location
 */
export function deleteLocation(locationId: string): void {
  const data = getEventsData();
  data.locations = data.locations.filter((loc) => loc.id !== locationId);
  saveEventsData(data);
}

/**
 * Add events to a location
 */
export function addEventsToLocation(
  locationId: string,
  events: HistoricalEvent[],
): void {
  const data = getEventsData();
  const location = data.locations.find((loc) => loc.id === locationId);

  if (location) {
    // Merge events, avoiding duplicates by ID
    const existingIds = new Set(location.events.map((e) => e.id));
    const newEvents = events.filter((e) => !existingIds.has(e.id));
    location.events = [...location.events, ...newEvents];
    saveEventsData(data);
  }
}

/**
 * Update a single event
 */
export function updateEvent(locationId: string, event: HistoricalEvent): void {
  const data = getEventsData();
  const location = data.locations.find((loc) => loc.id === locationId);

  if (location) {
    const eventIndex = location.events.findIndex((e) => e.id === event.id);
    if (eventIndex >= 0) {
      location.events[eventIndex] = event;
      saveEventsData(data);
    }
  }
}

/**
 * Delete an event from a location
 */
export function deleteEvent(locationId: string, eventId: string): void {
  const data = getEventsData();
  const location = data.locations.find((loc) => loc.id === locationId);

  if (location) {
    location.events = location.events.filter((e) => e.id !== eventId);
    saveEventsData(data);
  }
}

/**
 * Get all event groups
 */
export function getEventGroups(): EventGroup[] {
  return getEventsData().groups ?? [];
}

/**
 * Add or update an event group
 */
export function saveEventGroup(group: EventGroup): void {
  const data = getEventsData();
  data.groups = data.groups ?? [];
  const existingIndex = data.groups.findIndex((g) => g.id === group.id);

  if (existingIndex >= 0) {
    data.groups[existingIndex] = group;
  } else {
    data.groups.push(group);
  }

  saveEventsData(data);
}

/**
 * Delete an event group
 */
export function deleteEventGroup(groupId: string): void {
  const data = getEventsData();
  data.groups = (data.groups ?? []).filter((g) => g.id !== groupId);
  saveEventsData(data);
}

/**
 * Create a new location with events
 */
export function createLocationWithEvents(
  name: string,
  coordinates: [number, number],
  events: HistoricalEvent[],
): HistoricalLocation {
  const id = generateLocationId(name);
  const location: HistoricalLocation = {
    id,
    name,
    coordinates,
    events,
  };
  saveLocation(location);
  return location;
}

/**
 * Generate a URL-safe ID from a name with collision avoidance
 */
export function generateLocationId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const suffix = Date.now().toString(36).slice(-4);
  return `${base}-${suffix}`;
}

/**
 * Generate a unique event ID
 */
export function generateEventId(): string {
  return `event-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Export data as JSON string (for download)
 */
export function exportToJSON(): string {
  return JSON.stringify(getEventsData(), null, 2);
}

/**
 * Import data from JSON string
 */
export function importFromJSON(json: string): boolean {
  try {
    const data = JSON.parse(json) as HistoricalEventsData;
    if (!data.version || !Array.isArray(data.locations)) {
      throw new Error("Invalid data format");
    }
    saveEventsData(data);
    return true;
  } catch (error) {
    console.error("Failed to import JSON:", error);
    return false;
  }
}

/**
 * Clear all stored data
 */
export function clearAllData(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
}

// --- Progress / gamification ---

const PROGRESS_KEY = "map-progress";

export interface MapProgress {
  acknowledgedEventIds: string[];
  points: number;
}

// Fresh each time: acknowledgeEvent pushes into the array it gets back.
function defaultProgress(): MapProgress {
  return { acknowledgedEventIds: [], points: 0 };
}

export function getProgress(): MapProgress {
  if (typeof window === "undefined") return defaultProgress();
  try {
    const stored = localStorage.getItem(PROGRESS_KEY);
    if (!stored) return defaultProgress();
    const data: unknown = JSON.parse(stored);
    if (!isRecord(data)) return defaultProgress();
    const ids = data["acknowledgedEventIds"];
    const points = data["points"];
    return {
      acknowledgedEventIds: Array.isArray(ids)
        ? ids.filter((id): id is string => typeof id === "string")
        : [],
      points:
        typeof points === "number" && Number.isFinite(points) ? points : 0,
    };
  } catch {
    return defaultProgress();
  }
}

export function acknowledgeEvent(eventId: string): MapProgress {
  const progress = getProgress();
  if (progress.acknowledgedEventIds.includes(eventId)) return progress;
  progress.acknowledgedEventIds.push(eventId);
  progress.points += 10;
  if (typeof window !== "undefined") {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  }
  return { ...progress };
}

// --- Default map view ---

const VIEW_KEY = "map-view-settings";

export interface MapViewSettings {
  center: [number, number]; // [lon, lat]
  zoom: number;
}

// Whole world: sources span several continents, so a regional default hides
// most of the map. Kept here as the single source of truth so MapView.tsx
// never has its own copy to drift out of sync with.
export const DEFAULT_VIEW: MapViewSettings = {
  center: [0, 20],
  zoom: 2,
};

function isViewSettings(value: unknown): value is MapViewSettings {
  if (!isRecord(value)) return false;
  const { center, zoom } = value;
  return (
    Array.isArray(center) &&
    center.length === 2 &&
    typeof center[0] === "number" &&
    typeof center[1] === "number" &&
    Math.abs(center[0]) <= 180 &&
    Math.abs(center[1]) <= 90 &&
    typeof zoom === "number" &&
    zoom >= 0 &&
    zoom <= 28
  );
}

/**
 * The saved default view, or DEFAULT_VIEW when nothing valid is saved. A bad
 * value (hand-edited, or from an older version) would otherwise reach
 * OpenLayers as NaN or out-of-range coordinates and leave a blank map.
 */
export function getDefaultView(): MapViewSettings {
  if (typeof window === "undefined") return DEFAULT_VIEW;
  try {
    const stored = localStorage.getItem(VIEW_KEY);
    if (!stored) return DEFAULT_VIEW;
    const data: unknown = JSON.parse(stored);
    if (!isViewSettings(data)) return DEFAULT_VIEW;
    return { center: [data.center[0], data.center[1]], zoom: data.zoom };
  } catch {
    return DEFAULT_VIEW;
  }
}

export function saveDefaultView(view: MapViewSettings): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch (error) {
    console.error("Failed to save default map view to localStorage:", error);
  }
}
