export type KanjiComponentsResponse = {
  query: string;
  graphemes: { literal: string; components: string[] }[];
  merged: string[];
  /** First English sense from KANJIDIC2 for this primitive, when present in krad-glosses.json. */
  glosses: Record<string, string>;
  source: string;
};

/** Full KRAD merge + optional English hints for shape primitives (and extra `glossFor` graphemes). */
export async function fetchKanjiComponents(
  chars: string,
  glossFor = "",
): Promise<KanjiComponentsResponse> {
  const t = chars.trim();
  const g = glossFor.trim();
  if (!t) {
    return { query: "", graphemes: [], merged: [], glosses: {}, source: "" };
  }
  const params = new URLSearchParams({ chars: t });
  if (g) params.set("glossFor", g);
  const res = await fetch(`/api/kanji-components?${params}`);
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
  return {
    ...body,
    merged: Array.isArray(body.merged) ? body.merged : [],
    glosses: body.glosses && typeof body.glosses === "object" ? body.glosses : {},
  };
}

/** Unmerged list from KRADFILE-u for each grapheme in `chars` (deduped, stable order). */
export async function fetchKanjiShapeMerged(chars: string): Promise<string[]> {
  const r = await fetchKanjiComponents(chars);
  return r.merged;
}

/** Skip storing trivial KRAD rows like「食 : 食」for single-character entries. */
export function normalizeRadicalsForStorage(chars: string, merged: string[]): string[] | undefined {
  const c = chars.trim();
  if (!merged.length) return undefined;
  const graphemes = [...c];
  if (graphemes.length === 1 && merged.length === 1 && merged[0] === graphemes[0]) return undefined;
  return merged;
}
