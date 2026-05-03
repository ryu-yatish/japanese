import type { JishoJapaneseForm, JishoSenseStored, JishoWordSnapshot } from "./types";

export type JishoPick = {
  word: string;
  reading: string;
  meaning: string;
  snapshot: JishoWordSnapshot;
};

function asStr(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function asStrArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string");
}

function asBool(v: unknown): boolean {
  return v === true;
}

function normalizeJapanese(raw: unknown): JishoJapaneseForm[] {
  if (!Array.isArray(raw)) return [];
  const out: JishoJapaneseForm[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const reading = asStr(o.reading).trim();
    if (!reading) continue;
    const word = asStr(o.word).trim();
    out.push(word ? { word, reading } : { reading });
  }
  return out;
}

function normalizeLinks(raw: unknown): { text: string; url: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { text: string; url: string }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const text = asStr(o.text);
    const url = asStr(o.url);
    if (text && url) out.push({ text, url });
  }
  return out;
}

function asStrList(v: unknown): string[] {
  if (typeof v === "string" && v.trim()) return [v.trim()];
  return asStrArr(v);
}

/** JMdict JLPT ids are like jlpt-n3. Merge top-level jlpt + word/sense tags. */
export function mergeJlptLevels(row: Record<string, unknown>): string[] {
  const canon = new Set<string>();
  const consider = (s: string) => {
    const t = s.trim().toLowerCase();
    const m = /^jlpt-n([1-5])$/.exec(t);
    if (m) canon.add(`jlpt-n${m[1]}`);
  };
  for (const x of asStrList(row.jlpt)) consider(x);
  for (const t of asStrArr(row.tags)) consider(t);

  const sensesRaw = row.senses;
  if (Array.isArray(sensesRaw)) {
    for (const s of sensesRaw) {
      if (!s || typeof s !== "object") continue;
      for (const t of asStrArr((s as Record<string, unknown>).tags)) consider(t);
    }
  }

  /** N5 (easiest) first → N1 */
  const difficulty = (id: string) => {
    const m = /^jlpt-n(\d)$/.exec(id);
    return m ? 6 - Number(m[1]) : 999;
  };
  return [...canon].sort((a, b) => difficulty(a) - difficulty(b));
}

function normalizeSense(raw: unknown): JishoSenseStored | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    english_definitions: asStrArr(o.english_definitions),
    parts_of_speech: asStrArr(o.parts_of_speech),
    tags: asStrList(o.tags),
    restrictions: asStrArr(o.restrictions),
    see_also: asStrArr(o.see_also),
    antonyms: asStrArr(o.antonyms),
    info: asStrArr(o.info),
    links: normalizeLinks(o.links),
  };
}

export function normalizeJishoDatum(row: Record<string, unknown>): JishoWordSnapshot | null {
  const japanese = normalizeJapanese(row.japanese);
  if (japanese.length === 0) return null;

  const sensesRaw = row.senses;
  const senses: JishoSenseStored[] = [];
  if (Array.isArray(sensesRaw)) {
    for (const s of sensesRaw) {
      const n = normalizeSense(s);
      if (n) senses.push(n);
    }
  }

  const slug = asStr(row.slug).trim() || japanese[0]!.word || japanese[0]!.reading;
  const attr = row.attribution && typeof row.attribution === "object" ? (row.attribution as Record<string, unknown>) : {};

  return {
    slug,
    is_common: asBool(row.is_common),
    tags: asStrList(row.tags),
    jlpt: mergeJlptLevels(row),
    japanese,
    senses,
    attribution: {
      jmdict: asBool(attr.jmdict),
      jmnedict: asBool(attr.jmnedict),
      dbpedia: asBool(attr.dbpedia),
    },
  };
}

export function shortGlossFromSnapshot(s: JishoWordSnapshot, maxDefs = 3): string {
  const defs: string[] = [];
  outer: for (const sense of s.senses) {
    for (const d of sense.english_definitions) {
      if (d.trim()) {
        defs.push(d.trim());
        if (defs.length >= maxDefs) break outer;
      }
    }
  }
  return defs.length ? defs.join("; ") : "—";
}

export type JishoApiResponse = {
  data?: unknown[];
  meta?: unknown;
  error?: string;
};

export async function searchJisho(query: string): Promise<JishoPick[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await fetch(`/api/jisho?${new URLSearchParams({ q })}`);
  if (!res.ok) throw new Error(`Jisho lookup failed (${res.status})`);
  const body = (await res.json()) as JishoApiResponse;
  if (body.error) throw new Error(body.error);
  const rows = body.data ?? [];
  const out: JishoPick[] = [];
  for (const row of rows.slice(0, 14)) {
    if (!row || typeof row !== "object") continue;
    const snapshot = normalizeJishoDatum(row as Record<string, unknown>);
    if (!snapshot) continue;
    const j0 = snapshot.japanese[0]!;
    const word = (j0.word ?? j0.reading).trim();
    const reading = j0.reading.trim();
    out.push({
      word,
      reading,
      meaning: shortGlossFromSnapshot(snapshot),
      snapshot,
    });
  }
  return out;
}
