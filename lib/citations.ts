// Cite panel (plan 62 pattern) for computed pages.
//
// A year page is a computed view, not a stored row, so its citation names
// the plan 54 snapshot version it was computed from plus the retrieval
// date, in the same five styles plan 62 defines for event pages: Chicago,
// MLA, APA, BibTeX, CSL-JSON.
//
// Plan 62's own build wires citation-js + CSL so no style is a hand-written
// template string. Until that lands, this formatter renders the same
// bibliographic record into the same five styles from one record, so the
// styles cannot drift into five different facts. When plan 62 is built,
// this module's record shape is what its cite panel consumes.

export interface CitationRecord {
  /** Page title, e.g. "1945" or "20th century". */
  title: string;
  /** Site name. */
  site: string;
  /** Canonical page URL (path is fine; the panel shows what it is given). */
  url: string;
  /** Plan 54 snapshot version the view was computed from. */
  snapshotVersion: string;
  /** ISO date the underlying data last changed. */
  dataLastUpdated: string;
  /** ISO retrieval date. */
  retrievedAt: string;
  /** Stable key for BibTeX, e.g. "historymap:year-1945". */
  key: string;
}

export interface CitationStyles {
  chicago: string;
  mla: string;
  apa: string;
  bibtex: string;
  cslJson: string;
}

function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function mlaDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const months = [
    "Jan.",
    "Feb.",
    "Mar.",
    "Apr.",
    "May",
    "June",
    "July",
    "Aug.",
    "Sept.",
    "Oct.",
    "Nov.",
    "Dec.",
  ];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function citationStyles(record: CitationRecord): CitationStyles {
  const { title, site, url, snapshotVersion, dataLastUpdated, retrievedAt } =
    record;
  const updated = longDate(dataLastUpdated.slice(0, 10));
  const retrieved = longDate(retrievedAt);
  const year = dataLastUpdated.slice(0, 4);

  const chicago =
    `"${title}." ${site}. Snapshot version ${snapshotVersion}, ` +
    `last updated ${updated}. Accessed ${retrieved}. ${url}.`;

  const mla =
    `"${title}." ${site}, snapshot version ${snapshotVersion}, ` +
    `${mlaDate(dataLastUpdated.slice(0, 10))}, ${url}. Accessed ${mlaDate(retrievedAt)}.`;

  const apa =
    `${site}. (${year}). ${title} (snapshot version ${snapshotVersion}) ` +
    `[Web page]. Retrieved ${retrieved}, from ${url}`;

  const bibtex = [
    `@misc{${record.key},`,
    `  title = {${title}},`,
    `  howpublished = {${site}},`,
    `  year = {${year}},`,
    `  note = {Snapshot version ${snapshotVersion}, last updated ${dataLastUpdated.slice(0, 10)}, accessed ${retrievedAt}},`,
    `  url = {${url}}`,
    `}`,
  ].join("\n");

  const cslJson = JSON.stringify(
    {
      id: record.key,
      type: "webpage",
      title,
      "container-title": site,
      URL: url,
      version: snapshotVersion,
      issued: { "date-parts": [[Number(year)]] },
      accessed: {
        "date-parts": [retrievedAt.split("-").map(Number)],
      },
    },
    null,
    2,
  );

  return { chicago, mla, apa, bibtex, cslJson };
}
