/**
 * Map KRAD shape codepoints to KANJIDIC literals we keep in krad-glosses.json
 * (CJK Radicals Supplement, Kangxi variant, IDC / katakana stroke shapes).
 */
const RADICAL_TO_LITERAL = {
  "\u2e85": "\u4eba", // ⺅
  "\u2e8c": "\u5c0f", // ⺌
  "\u2e79": "\u8001", // ⺹
  "\u2ebe": "\u8279", // ⺾ → 艹
  "\u2ecf": "\u9091", // ⻏ → 邑
  "\u2ed6": "\u961c", // ⻖ → 阜
  "\u{201a2}": "\u4eba", // 𠆢 → 人
};

/** Katakana graphemes used as stroke labels in KRAD — not in KANJIDIC. */
const KATAKANA_STROKE = {
  "\u30ce": "diagonal stroke (katakana ノ shape)",
  "\u30e8": "hook / katakana ヨ shape",
  "\u30cf": "katakana ハ shape",
  "\u30de": "katakana マ shape",
  "\u30e6": "katakana ユ shape",
};

/**
 * @param {ReadonlyMap<string, string>} map
 * @param {string} p - single grapheme
 * @returns {string | undefined}
 */
export function resolvePrimitiveGloss(map, p) {
  if (!p) return undefined;
  const tryKeys = [p, p.normalize("NFC"), p.normalize("NFC").normalize("NFKC")];
  for (const k of tryKeys) {
    const g = map.get(k);
    if (g) return g;
  }
  const lit = RADICAL_TO_LITERAL[p];
  if (lit) {
    const g = map.get(lit);
    if (g) return g;
  }
  return KATAKANA_STROKE[p];
}
