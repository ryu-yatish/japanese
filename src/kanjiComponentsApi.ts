export type KanjiComponentsResponse = {
  query: string;
  graphemes: { literal: string; components: string[] }[];
  merged: string[];
  source: string;
};

/** Unmerged list from KRADFILE-u for each grapheme in `chars` (deduped, stable order). */
export async function fetchKanjiShapeMerged(chars: string): Promise<string[]> {
  const t = chars.trim();
  if (!t) return [];
  const res = await fetch(`/api/kanji-components?${new URLSearchParams({ chars: t })}`);
  const text = await res.text();
  if (!res.ok) {
    const short =
      text.trimStart().startsWith("<!")
        ? "Kanji shapes need the local API on port 3847. Restart `npm run dev`, or run `node server/index.mjs` alongside `vite`/`vite preview`."
        : text.slice(0, 400);
    throw new Error(short || `Kanji shapes failed (${res.status})`);
  }
  let body: KanjiComponentsResponse;
  try {
    body = JSON.parse(text) as KanjiComponentsResponse;
  } catch {
    throw new Error("Kanji shapes: API returned non-JSON — restart the backend so routes match this UI.");
  }
  return Array.isArray(body.merged) ? body.merged : [];
}

/** Skip storing trivial KRAD rows like「食 : 食」for single-character entries. */
export function normalizeRadicalsForStorage(chars: string, merged: string[]): string[] | undefined {
  const c = chars.trim();
  if (!merged.length) return undefined;
  const graphemes = [...c];
  if (graphemes.length === 1 && merged.length === 1 && merged[0] === graphemes[0]) return undefined;
  return merged;
}
