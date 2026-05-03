import type { KanjiEntry, Store, VocabEntry } from "./types";
import type { Passage } from "./passageTypes";

/** Shared passage filter value in Kanji / Vocabulary / Study tabs */
export const PASSAGE_FILTER_ALL = "";
export const PASSAGE_FILTER_NONE = "__none__";

export function matchesPassageFilter(
  entry: Pick<KanjiEntry, "sourcePassageId"> | Pick<VocabEntry, "sourcePassageId">,
  filterValue: string,
): boolean {
  if (!filterValue || filterValue === PASSAGE_FILTER_ALL) return true;
  if (filterValue === PASSAGE_FILTER_NONE) return !entry.sourcePassageId;
  return entry.sourcePassageId === filterValue;
}

export type PassageFilterOption = { id: string; label: string };

/** Dropdown options: passages referenced by entries + current Reader library (stable ids). */
export function buildPassageFilterOptions(store: Store, library: Passage[]): PassageFilterOption[] {
  const map = new Map<string, string>();
  for (const k of store.kanji) {
    if (k.sourcePassageId) {
      const lab = (k.sourcePassageTitle?.trim() || k.sourcePassageId.slice(0, 8)) + "";
      map.set(k.sourcePassageId, lab);
    }
  }
  for (const v of store.vocabulary) {
    if (v.sourcePassageId) {
      const lab =
        (v.sourcePassageTitle?.trim() || map.get(v.sourcePassageId) || v.sourcePassageId.slice(0, 8)) + "";
      map.set(v.sourcePassageId, lab);
    }
  }
  for (const p of library) {
    if (!map.has(p.id)) map.set(p.id, p.title.trim() || "Untitled passage");
  }
  return [...map.entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
