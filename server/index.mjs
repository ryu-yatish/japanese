import "./load-env.mjs";
import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { analyzeJapanesePassage } from "./gemini.mjs";
import {
  readPassagesRaw,
  writePassagesAtomic,
  ensurePassagesFile,
} from "./passages-store.mjs";
import { getKradMap } from "./krad.mjs";
import { getKradGlossMap, glossesForParts } from "./krad-gloss.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const kradMap = getKradMap(root);
const kradGlossMap = getKradGlossMap(root);
const dataDir = path.join(root, "data");
const dataFile = path.join(dataDir, "store.json");

const defaultStore = JSON.stringify(
  {
    kanji: [],
    vocabulary: [],
    srsMap: {},
  },
  null,
  2
);

function ensureDataFile() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(dataFile)) fs.writeFileSync(dataFile, defaultStore, "utf8");
}

function readStore() {
  ensureDataFile();
  return fs.readFileSync(dataFile, "utf8");
}

function writeStoreAtomic(json) {
  ensureDataFile();
  const tmp = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, json, "utf8");
  fs.renameSync(tmp, dataFile);
}

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: "25mb" }));

ensurePassagesFile();

app.get("/api", (_req, res) => {
  res.json({
    app: "japanese-local",
    endpoints: [
      "GET  /api/store",
      "PUT  /api/store",
      "GET  /api/passages",
      "PUT  /api/passages",
      "POST /api/ai/analyze-passage  body: { text, modelTier?: flash|pro }",
      "GET  /api/jisho?q=<word>  (proxies jisho.org)",
      "GET  /api/kanji-components?chars=<utf8>&glossFor=<utf8 optional>  (KRADFILE-u + optional krad-glosses.json)",
    ],
    note: "Gemini via @google/genai (Vertex enterprise): GOOGLE_APPLICATION_CREDENTIALS + GOOGLE_CLOUD_PROJECT (or project_id in key JSON), Vertex AI API enabled, SA needs aiplatform.user; optional VERTEX_LOCATION or GOOGLE_CLOUD_LOCATION (default us-central1), VERTEX_MODEL_*, VERTEX_MAX_OUTPUT_TOKENS_*, GOOGLE_GENAI_API_VERSION (default v1).",
  });
});

app.get("/api/store", (_req, res) => {
  try {
    res.type("application/json").send(readStore());
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.put("/api/store", (req, res) => {
  try {
    const body = req.body;
    const text =
      typeof body === "string" ? body : JSON.stringify(body, null, 2);
    JSON.parse(text);
    writeStoreAtomic(text.endsWith("\n") ? text : `${text}\n`);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: String(e) });
  }
});

app.get("/api/passages", (_req, res) => {
  try {
    res.type("application/json").send(readPassagesRaw());
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.put("/api/passages", (req, res) => {
  try {
    const body = req.body;
    const text =
      typeof body === "string" ? body : JSON.stringify(body, null, 2);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.passages)) {
      res.status(400).json({ error: "Expected { passages: [...] }" });
      return;
    }
    writePassagesAtomic(text.endsWith("\n") ? text : `${text}\n`);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: String(e) });
  }
});

app.post("/api/ai/analyze-passage", async (req, res) => {
  try {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const modelTier = req.body?.modelTier === "pro" ? "pro" : "flash";
    const result = await analyzeJapanesePassage(text, modelTier);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: String(e?.message ?? e) });
  }
});

/** Proxy Jisho JSON (browser CORS blocks their API from the page). */
async function jishoProxy(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) {
    res.status(400).json({
      error: "Missing q",
      hint: "Use /api/jisho?q=nihon — the query string is required.",
      upstream: "https://jisho.org/api/v1/search/words",
    });
    return;
  }
  if (q.length > 140) {
    res.status(400).json({ error: "Query too long" });
    return;
  }
  try {
    const url = `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(q)}`;
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    if (!r.ok) {
      res.status(502).json({ error: `Jisho returned ${r.status}` });
      return;
    }
    const text = await r.text();
    res.type("application/json").send(text);
  } catch (e) {
    res.status(502).json({ error: String(e) });
  }
}

app.get("/api/jisho", jishoProxy);
app.get("/api/jisho/", jishoProxy);

/**
 * Kanji shape primitives from bundled KRADFILE-u (EDRDG).
 * Query: chars — one or more Unicode graphemes (spread codepoints).
 */
function kanjiComponentsHandler(req, res) {
  const raw =
    typeof req.query.chars === "string"
      ? req.query.chars.trim()
      : typeof req.query.c === "string"
        ? req.query.c.trim()
        : "";
  if (!raw) {
    res.status(400).json({
      error: "Missing chars",
      hint: "Use /api/kanji-components?chars=漢 — UTF-8 kanji string.",
    });
    return;
  }
  if (raw.length > 48) {
    res.status(400).json({ error: "chars too long (max 48)" });
    return;
  }
  const graphemes = [...raw];
  /** @type {{ literal: string; components: string[] }[]} */
  const perChar = [];
  const merged = [];
  const seen = new Set();
  for (const literal of graphemes) {
    const parts = kradMap.get(literal);
    if (!parts?.length) continue;
    perChar.push({ literal, components: parts });
    for (const p of parts) {
      if (!seen.has(p)) {
        seen.add(p);
        merged.push(p);
      }
    }
  }
  const glossKeys = new Set(merged);
  const glossForRaw =
    typeof req.query.glossFor === "string" ? req.query.glossFor : "";
  for (const ch of glossForRaw) glossKeys.add(ch);
  const glosses = glossesForParts(kradGlossMap, glossKeys);
  res.json({
    query: raw,
    graphemes: perChar,
    merged,
    glosses,
    source:
      "kradfile-u · EDRDG (CC BY-SA); see data/KRAD-ATTRIBUTION.txt — English primitive hints from KANJIDIC2-derived krad-glosses.json (see data/KANJIDIC2-ATTRIBUTION.txt)",
  });
}

app.get("/api/kanji-components", kanjiComponentsHandler);
app.get("/api/kanji-components/", kanjiComponentsHandler);

const PORT = 3847;
app.listen(PORT, "127.0.0.1", () => {
  console.log(`Local API http://127.0.0.1:${PORT}`);
  console.log(`  + passages GET/PUT  ·  POST /api/ai/analyze-passage  ·  GET /api/kanji-components`);
});
