import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const passagesFile = path.join(__dirname, "..", "data", "passages.json");

const EMPTY = JSON.stringify({ passages: [] }, null, 2);

export function ensurePassagesFile() {
  const dir = path.dirname(passagesFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(passagesFile)) fs.writeFileSync(passagesFile, EMPTY, "utf8");
}

export function readPassagesRaw() {
  ensurePassagesFile();
  return fs.readFileSync(passagesFile, "utf8");
}

export function writePassagesAtomic(json) {
  ensurePassagesFile();
  const tmp = `${passagesFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, json, "utf8");
  fs.renameSync(tmp, passagesFile);
}
