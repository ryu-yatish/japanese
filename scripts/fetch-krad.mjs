/**
 * Re-download KRADFILE-u from the official EDRDG archive into data/kradfile-u.gz.
 * Run: node scripts/fetch-krad.mjs
 */
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const dataDir = path.join(root, "data");
const outFile = path.join(dataDir, "kradfile-u.gz");
const url = "http://ftp.edrdg.org/pub/Nihongo/kradfile-u.gz";

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

await new Promise((resolve, reject) => {
  const file = fs.createWriteStream(outFile);
  http
    .get(url, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      res.pipe(file);
      file.on("finish", () => file.close(resolve));
    })
    .on("error", reject);
});

console.log(`Wrote ${outFile} (${fs.statSync(outFile).size} bytes)`);
