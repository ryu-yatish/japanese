import fs from "fs";
import path from "path";
import { resolvePrimitiveGloss } from "./primitive-gloss-resolve.mjs";

/** @type {ReadonlyMap<string, string> | null} */
let cache = null;

/**
 * @param {string} root - repo root
 * @returns {ReadonlyMap<string, string>}
 */
export function getKradGlossMap(root) {
  if (cache) return cache;
  const p = path.join(root, "data", "krad-glosses.json");
  if (!fs.existsSync(p)) {
    console.warn(
      `[krad-gloss] Missing ${p} — run: node scripts/build-krad-glosses.mjs (needs data/kradfile-u.gz)`,
    );
    cache = new Map();
    return cache;
  }
  const raw = fs.readFileSync(p, "utf8");
  /** @type {Record<string, string>} */
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    console.warn(`[krad-gloss] Invalid JSON in ${p}`);
    cache = new Map();
    return cache;
  }
  cache = new Map(Object.entries(obj));
  console.log(`[krad-gloss] Loaded ${cache.size} primitive glosses from krad-glosses.json`);
  return cache;
}

/**
 * @param {ReadonlyMap<string, string>} map
 * @param {Iterable<string>} parts - UTF-8 graphemes
 * @returns {Record<string, string>}
 */
export function glossesForParts(map, parts) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const p of parts) {
    const g = resolvePrimitiveGloss(map, p);
    if (g) out[p] = g;
  }
  return out;
}
