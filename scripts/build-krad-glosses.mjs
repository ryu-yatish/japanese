/**
 * Build data/krad-glosses.json: English gloss (first KANJIDIC2 sense) for every
 * grapheme that appears as a KRADFILE-u primitive. Requires data/kradfile-u.gz.
 *
 * Downloads http://ftp.edrdg.org/pub/Nihongo/kanjidic2.xml.gz into data/ (gitignored),
 * then writes only the subset of entries needed — typically a few thousand keys.
 *
 * Run: node scripts/build-krad-glosses.mjs
 */
import fs from "fs";
import http from "http";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";
import { getKradMap } from "../server/krad.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const dataDir = path.join(root, "data");
const kradGz = path.join(dataDir, "kradfile-u.gz");
const kanjiDicGz = path.join(dataDir, "kanjidic2.xml.gz");
const outJson = path.join(dataDir, "krad-glosses.json");
const kanjiDicUrl = "http://ftp.edrdg.org/pub/Nihongo/kanjidic2.xml.gz";

function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    http
      .get(url, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          const loc = res.headers.location;
          file.close();
          fs.unlink(dest, () => {});
          if (!loc) {
            reject(new Error("Redirect without Location"));
            return;
          }
          void downloadFile(loc, dest).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} for ${url}`));
          return;
        }
        res.pipe(file);
        file.on("finish", () => file.close(resolve));
      })
      .on("error", (e) => {
        file.close();
        fs.unlink(dest, () => {});
        reject(e);
      });
  });
}

function wantedKradPrimitives() {
  const map = getKradMap(root);
  /** @type {Set<string>} */
  const parts = new Set();
  for (const arr of map.values()) {
    for (const p of arr) parts.add(p);
  }
  /** For CJK radical supplement / IDC shapes we resolve via primitive-gloss-resolve.mjs */
  for (const x of ["艹", "老", "阜"]) parts.add(x);
  return parts;
}

function firstEnglishMeaning(block) {
  const matches = [...block.matchAll(/<meaning>([^<]*)<\/meaning>/g)];
  for (const m of matches) {
    const t = m[1].trim();
    if (!t) continue;
    if (!/[A-Za-z]/.test(t)) continue;
    return t;
  }
  return null;
}

async function main() {
  if (!fs.existsSync(kradGz)) {
    console.error(`Missing ${kradGz} — run: npm run krad:fetch`);
    process.exit(1);
  }
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const want = wantedKradPrimitives();
  console.log(`KRAD primitives to gloss: ${want.size}`);

  if (!fs.existsSync(kanjiDicGz)) {
    console.log(`Downloading ${kanjiDicUrl} …`);
    await downloadFile(kanjiDicUrl, kanjiDicGz);
  }

  console.log(`Reading ${kanjiDicGz} …`);
  const xml = zlib.gunzipSync(fs.readFileSync(kanjiDicGz)).toString("utf8");

  /** @type {Record<string, string>} */
  const glosses = {};
  const blocks = xml.split("<character>");
  let matched = 0;
  for (const block of blocks) {
    const litM = block.match(/<literal>([^<]+)<\/literal>/);
    if (!litM) continue;
    const lit = litM[1];
    if (!want.has(lit)) continue;
    const gloss = firstEnglishMeaning(block);
    if (gloss) {
      glosses[lit] = gloss;
      matched += 1;
    }
  }

  fs.writeFileSync(outJson, `${JSON.stringify(glosses, null, 0)}\n`, "utf8");
  console.log(`Wrote ${outJson} — ${matched} glosses for KRAD primitives (${Object.keys(glosses).length} keys)`);
}

await main();
