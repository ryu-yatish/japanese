import { isRomaji, toRomaji } from "wanakana";

/** Romaji line under “reading” when the saved text contains kana; skips latin-only readings and kanji-only leftovers with no conversion. */
export function readingToRomajiLine(reading: string): string | null {
  const t = reading.trim();
  if (!t) return null;
  if (isRomaji(t.replace(/\s+/g, " ").trim())) return null;

  const out = toRomaji(t).trim();
  if (!out || !/[a-z]/i.test(out)) return null;

  return out;
}
