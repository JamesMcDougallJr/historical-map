// Classroom pages (plan 70): server-side page data.
//
// Lessons live in links (lib/classroom.ts), so the server's only job is
// resolving stop references against the published event store and handing
// the builder the catalogue a teacher can pick from. EventGroups are the
// closest existing thing to plan 41 journeys / plan 52 collections, so a
// lesson can be seeded from a group; when no groups exist the builder
// says so and the teacher picks events directly.

import { readData } from "./server-storage";
import {
  decodeLesson,
  resolveLesson,
  type Lesson,
  type ResolvedLesson,
} from "./classroom";
import type { EventGroup } from "../app/map/types";
import { compareIsoDates } from "./years";

export interface CatalogueEvent {
  eventId: string;
  title: string;
  date: string;
  datePrecision?: string;
  dateText?: string;
  locationName: string;
}

export interface BuilderData {
  events: CatalogueEvent[];
  groups: EventGroup[];
  /** Lesson seeded from ?group= or ?edit=, when one was given and valid. */
  seed: Lesson | null;
  seedNote: string | null;
}

export async function getBuilderData(opts: {
  groupId?: string;
  edit?: string;
}): Promise<BuilderData> {
  const data = await readData();
  const events: CatalogueEvent[] = [];
  for (const location of data.locations) {
    for (const event of location.events) {
      events.push({
        eventId: event.id,
        title: event.title,
        date: event.date,
        datePrecision: event.datePrecision,
        dateText: event.dateText,
        locationName: location.name,
      });
    }
  }
  events.sort((a, b) => compareIsoDates(a.date, b.date));
  const groups = data.groups ?? [];

  let seed: Lesson | null = null;
  let seedNote: string | null = null;
  if (opts.edit) {
    seed = decodeLesson(opts.edit);
    seedNote = seed
      ? "Editing the lesson from your teacher link. Saving means copying the new links; the old links keep showing the old lesson."
      : "That teacher link could not be read, so the builder starts empty.";
  } else if (opts.groupId) {
    const group = groups.find((g) => g.id === opts.groupId);
    if (group) {
      const known = new Set(events.map((e) => e.eventId));
      const memberIds = group.memberEventIds.filter((id) => known.has(id));
      seed = {
        title: group.title,
        essentialQuestion: "",
        gradeBand: "",
        subject: "",
        standards: "",
        stops: memberIds.map((eventId) => ({
          eventId,
          prompt: "",
          teacherNote: "",
          answerKey: "",
        })),
      };
      const dropped = group.memberEventIds.length - memberIds.length;
      seedNote =
        `Seeded from the event group "${group.title}" (${memberIds.length} stops, in group order).` +
        (dropped > 0
          ? ` ${dropped} group member${dropped === 1 ? " is" : "s are"} no longer published and ${dropped === 1 ? "was" : "were"} left out.`
          : "");
    } else {
      seedNote = "That event group does not exist, so the builder starts empty.";
    }
  }

  return { events, groups, seed, seedNote };
}

export interface LessonPageData {
  resolved: ResolvedLesson;
  snapshotVersion: string;
  dataLastUpdated: string;
  retrievedAt: string;
}

export async function getLessonPageData(
  encoded: string | undefined,
): Promise<LessonPageData | null> {
  const lesson = decodeLesson(encoded);
  if (!lesson) return null;
  const data = await readData();
  return {
    resolved: resolveLesson(lesson, data.locations),
    snapshotVersion: data.version,
    dataLastUpdated: data.lastUpdated,
    retrievedAt: new Date().toISOString().slice(0, 10),
  };
}
