import type { ParsedTitles, Title } from "./types.ts";

export type TitleEnrichment = Pick<Title, "poster" | "stars">;

/** Unknown types remain eligible; known series/shorts are excluded by the movie filter. */
export function isMovieType(type: string | null): boolean {
  if (!type) return true;
  return ["movie", "tvmovie"].includes(type.replace(/\s+/g, "").toLowerCase());
}

/** Derive eligible titles while preserving the complete imported source. */
export function eligibleTitles(items: Title[], moviesOnly: boolean): Title[] {
  return moviesOnly ? items.filter(item => isMovieType(item.type)) : items;
}

/** Independent uniform picks allow repeats. Randomness can be controlled in tests. */
export function pickRandom(items: Title[], random: () => number = Math.random): Title | null {
  return items.length ? items[Math.floor(random() * items.length)] : null;
}

/** Merge optional metadata without erasing details already available in the source. */
export function mergeEnrichment(title: Title, details: TitleEnrichment): Title {
  return { ...title, poster: details.poster ?? title.poster, stars: details.stars.length ? details.stars : title.stars };
}

/** Collapse duplicates and report rows without a usable identity; null marks such a row. */
export function collectTitles(rows: (Title | null)[]): ParsedTitles {
  const valid = rows.filter((item): item is Title => item !== null);
  const skipped = rows.length - valid.length;
  return {
    items: uniqueTitles(valid),
    ...(skipped ? { importWarnings: [`Skipped ${skipped} ${skipped === 1 ? "row" : "rows"} without a valid title or link.`] } : {}),
  };
}

/** Keep the first valid occurrence of a provider-native identity, preserving source order. */
export function uniqueTitles(items: Title[]): Title[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
