import fs from "fs";
import path from "path";
import zlib from "zlib";

/** @type {Map<string, string[]> | null} */
let cache = null;

/**
 * @param {string} root - repo root (parent of server/)
 * @returns {Map<string, string[]>}
 */
export function getKradMap(root) {
  if (cache) return cache;
  const gzPath = path.join(root, "data", "kradfile-u.gz");
  if (!fs.existsSync(gzPath)) {
    console.warn(`[krad] Missing ${gzPath} — run: node scripts/fetch-krad.mjs`);
    cache = new Map();
    return cache;
  }
  const raw = zlib.gunzipSync(fs.readFileSync(gzPath));
  const text = raw.toString("utf8");
  cache = parseKradFile(text);
  console.log(`[krad] Loaded ${cache.size} kanji shapes from kradfile-u.gz`);
  return cache;
}

/**
 * @param {string} text
 * @returns {Map<string, string[]>}
 */
function parseKradFile(text) {
  /** @type {Map<string, string[]>} */
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const literal = line.slice(0, idx).trim();
    const rest = line.slice(idx + 1).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    if (!literal || parts.length === 0) continue;
    map.set(literal, parts);
  }
  return map;
}
