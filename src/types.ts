export type DeckKind = "kanji" | "vocabulary";

/** Normalized Jisho word payload (persists with an entry). */
export interface JishoJapaneseForm {
  word?: string;
  reading: string;
}

export interface JishoSenseStored {
  english_definitions: string[];
  parts_of_speech: string[];
  tags: string[];
  restrictions: string[];
  see_also: string[];
  antonyms: string[];
  info: string[];
  links: { text: string; url: string }[];
}

export interface JishoWordSnapshot {
  slug: string;
  is_common: boolean;
  tags: string[];
  jlpt: string[];
  japanese: JishoJapaneseForm[];
  senses: JishoSenseStored[];
  attribution: {
    jmdict: boolean;
    jmnedict: boolean;
    dbpedia: boolean;
  };
}

export interface KanjiEntry {
  id: string;
  chars: string;
  readings: string;
  meaning: string;
  notes: string;
  createdAt: string;
  /** Reader passage id when exported from passage analysis */
  sourcePassageId?: string;
  /** Snapshot title at export time (stable label if passage is renamed later) */
  sourcePassageTitle?: string;
  /** Full Jisho record when added via dictionary lookup */
  jisho?: JishoWordSnapshot;
  /**
   * Shape primitives from KRADFILE-u (EDRDG): visual components for remembering the kanji.
   * Omitted when the file only lists the character itself as its sole part.
   */
  radicalComponents?: string[];
}

export interface VocabEntry {
  id: string;
  word: string;
  reading: string;
  meaning: string;
  notes: string;
  createdAt: string;
  sourcePassageId?: string;
  sourcePassageTitle?: string;
  jisho?: JishoWordSnapshot;
  /**
   * Shape primitives (KRAD) for the written surface — merged across kanji in the word/phrase.
   */
  radicalComponents?: string[];
}

/** SM-2 style card; `due` is ISO timestamp */
export interface SrsCard {
  ease: number;
  intervalDays: number;
  repetitions: number;
  due: string;
}

export interface Store {
  kanji: KanjiEntry[];
  vocabulary: VocabEntry[];
  srsMap: Record<string, SrsCard>;
}

export function srsKey(kind: DeckKind, id: string): string {
  return `${kind}:${id}`;
}

export function freshSrs(now = new Date()): SrsCard {
  return {
    ease: 2.5,
    intervalDays: 0,
    repetitions: 0,
    due: now.toISOString(),
  };
}
