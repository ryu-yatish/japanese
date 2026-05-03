import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function sha256Utf8Hex(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function uuid() {
  return crypto.randomUUID();
}

function loadProjectId() {
  if (process.env.GOOGLE_CLOUD_PROJECT?.trim())
    return process.env.GOOGLE_CLOUD_PROJECT.trim();
  const fp = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!fp?.trim()) return null;
  const abs = path.isAbsolute(fp) ? fp : path.join(__dirname, "..", fp);
  if (!fs.existsSync(abs)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(abs, "utf8"));
    return typeof j.project_id === "string" ? j.project_id : null;
  } catch {
    return null;
  }
}

/** Vertex region; aligns with VERTEX_* env and Google's GOOGLE_CLOUD_LOCATION */
const LOCATION =
  process.env.VERTEX_LOCATION?.trim() ||
  process.env.GOOGLE_CLOUD_LOCATION?.trim() ||
  "us-central1";

const MODEL_FLASH = process.env.VERTEX_MODEL_FLASH || "gemini-2.5-flash";
const MODEL_PRO = process.env.VERTEX_MODEL_PRO || "gemini-2.5-pro";

/** Stable REST version for Gemini on Vertex ("Gemini Enterprise" / unified Gen AI SDK) */
function genAiApiVersion() {
  const v = process.env.GOOGLE_GENAI_API_VERSION?.trim();
  return v || "v1";
}

/** Long analyses (furigana + translation + vocab) often exceed 8k tokens; truncation breaks JSON.parse */
function maxOutputTokensMain() {
  const raw = process.env.VERTEX_MAX_OUTPUT_TOKENS_MAIN;
  const n = raw?.trim() ? Number.parseInt(raw, 10) : 32_768;
  if (!Number.isFinite(n) || n < 4096) return 32_768;
  return Math.min(n, 65_536);
}

function maxOutputTokensRefine() {
  const raw = process.env.VERTEX_MAX_OUTPUT_TOKENS_REFINE;
  const n = raw?.trim() ? Number.parseInt(raw, 10) : 16_384;
  if (!Number.isFinite(n) || n < 2048) return 16_384;
  return Math.min(n, 32_768);
}

const ANALYSIS_PROMPT = `You are an expert instructor of Japanese for an advanced learner. The user pasted authentic Japanese text (may be lyrics, prose, subtitles, essays). Your job is to help them UNDERSTAND and eventually read or listen along with minimal friction.

Output requirements:
• Return ONLY valid JSON (no markdown fences, no commentary).
• Keys must appear exactly once as below. Use Markdown inside string fields where helpful.
• Every string MUST be legal JSON: use \\n for line breaks inside strings — never paste raw newline characters inside a quoted value. Escape double-quotes inside strings as \\".
• Do not stop early: close every string, array, and object so JSON.parse succeeds. If approaching length limits, shorten prose fields before breaking JSON.

JSON shape:
{
  "studyGuideMarkdown": string,
  "readingAid": string,
  "segmentedTranslation": string,
  "grammarPoints": [ { "title": string, "explanation": string, "exampleFromText": string } ],
  "figurativeOrCultural": [ { "phrase": string, "meaning": string, "context": string } ],
  "vocabulary": [ { "surface": string, "reading": string, "english": string, "note": string } ],
  "kanjiItems": [ { "characters": string, "readings": string, "english": string, "memoryTip": string } ],
  "listeningTips": string
}

Rules:
• studyGuideMarkdown: overview (register, slang, contractions), themes (if lyrical), pacing, repetition patterns, traps for listeners, how to rehearse — everything needed to OWN the passage.
• readingAid: the full source text recreated with hiragana/furigana in parentheses AFTER each kanji word where useful; keep paragraph/line breaks.
• segmentedTranslation: line-by-line or paragraph-aligned: Japanese snippet then English gloss.
• vocabulary: significant words/compounds excluding particles alone unless tricky; readings in hiragana.
• kanjiItems: focus on compounds or single kanji readings that challenge reading; readings field can mix on/kun readings.
• grammarPoints & figurativeOrCultural: cite short quotes from source in example/context fields where possible.

Here is the source text:`;

function stripFence(s) {
  let t = s.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/m, "").trim();
  }
  return t;
}

/** @returns {unknown} parsed object */
function parseModelJson(txt) {
  const cleaned = stripFence(txt ?? "");
  return JSON.parse(cleaned);
}

/** Prefer SDK helper; fallback for edge responses */
function candidateText(resp) {
  const fromGetter = resp?.text;
  if (typeof fromGetter === "string" && fromGetter.length > 0) return fromGetter;
  const parts = resp?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("");
}

function ensureArray(val) {
  return Array.isArray(val) ? val : [];
}

function withIds(rows, mapper) {
  return ensureArray(rows).map(mapper).filter(Boolean);
}

async function refinementPass(ai, modelId, sourceText, draft) {
  const prompt =
    `Improve these two prose fields ONLY for readability and fidelity to the SOURCE_TEXT. Reply with ONLY JSON {\"studyGuideMarkdown\":string,\"readingAid\":string,\"segmentedTranslation\":string}.

Keep facts accurate; lightly fix furigana if obviously wrong compared to SOURCE_TEXT.\n\n` +
    `SOURCE_TEXT:\n<<<${sourceText}>>>\n\n` +
    `DRAFT_MD:\n${JSON.stringify({
      studyGuideMarkdown: draft.studyGuideMarkdown,
      readingAid: draft.readingAid,
      segmentedTranslation: draft.segmentedTranslation,
    })}`;

  const resp = await ai.models.generateContent({
    model: modelId,
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: {
      temperature: 0.15,
      maxOutputTokens: maxOutputTokensRefine(),
      responseMimeType: "application/json",
    },
  });
  return parseModelJson(candidateText(resp));
}

/** @param {string} sourceText */
export async function analyzeJapanesePassage(sourceText, modelTier = "flash") {
  const project = loadProjectId();
  if (!project) {
    throw new Error(
      "Missing Google Cloud project: set GOOGLE_CLOUD_PROJECT or GOOGLE_APPLICATION_CREDENTIALS to a JSON key file containing project_id (Vertex AI must be enabled; service account needs aiplatform.user role)."
    );
  }

  const text = typeof sourceText === "string" ? sourceText.trim() : "";
  if (!text) throw new Error("Empty text");
  if (text.length > 200_000)
    throw new Error("Passage exceeds 200,000 characters; split before analyzing.");

  const modelId = modelTier === "pro" ? MODEL_PRO : MODEL_FLASH;

  const ai = new GoogleGenAI({
    enterprise: true,
    project,
    location: LOCATION,
    apiVersion: genAiApiVersion(),
  });

  const result = await ai.models.generateContent({
    model: modelId,
    contents: [
      {
        role: "user",
        parts: [{ text: `${ANALYSIS_PROMPT}\n\n<<<BEGIN_TEXT>>>\n${text}\n<<<END_TEXT>>>` }],
      },
    ],
    config: {
      temperature: 0.25,
      maxOutputTokens: maxOutputTokensMain(),
      responseMimeType: "application/json",
    },
  });

  const candidate0 = result.candidates?.[0];
  const rawTxt = candidateText(result);
  if (!rawTxt) {
    throw new Error("Gemini returned no text (check quotas, IAM, Vertex model availability)");
  }

  const finishReason = candidate0?.finishReason;
  if (finishReason && String(finishReason) === "MAX_TOKENS") {
    throw new Error(
      "Model hit output length limit (JSON was cut mid-string). Try VERTEX_MAX_OUTPUT_TOKENS_MAIN in .env up to 65536, shorten the passage, or switch model tier."
    );
  }

  /** @type {any} */
  let obj;
  try {
    obj = parseModelJson(rawTxt);
  } catch (e) {
    const hint =
      finishReason && String(finishReason) !== "STOP"
        ? ` finishReason=${String(finishReason)}`
        : "";
    throw new Error(
      `Model JSON parse failed: ${e}${hint}. Likely truncation or bad escaping — bump VERTEX_MAX_OUTPUT_TOKENS_MAIN or shorten input. Snippet: ${String(rawTxt).slice(0, 320)}`
    );
  }

  const draft = {
    studyGuideMarkdown: String(obj.studyGuideMarkdown ?? ""),
    readingAid: String(obj.readingAid ?? ""),
    segmentedTranslation: String(obj.segmentedTranslation ?? ""),
    listeningTips: String(obj.listeningTips ?? ""),
    grammarPoints: withIds(obj.grammarPoints, (g) => {
      const title = String(g?.title ?? "");
      const explanation = String(g?.explanation ?? "");
      if (!title && !explanation) return null;
      return {
        id: uuid(),
        title,
        explanation,
        exampleFromText: String(g?.exampleFromText ?? ""),
      };
    }),
    figurativeOrCultural: withIds(obj.figurativeOrCultural, (g) => {
      const phrase = String(g?.phrase ?? "");
      const meaning = String(g?.meaning ?? "");
      if (!phrase && !meaning) return null;
      return {
        id: uuid(),
        phrase,
        meaning,
        context: String(g?.context ?? ""),
      };
    }),
    vocabulary: withIds(obj.vocabulary, (w) => {
      const surface = String(w?.surface ?? "");
      const english = String(w?.english ?? "");
      if (!surface && !english) return null;
      return {
        id: uuid(),
        surface,
        reading: String(w?.reading ?? ""),
        english,
        note: String(w?.note ?? ""),
      };
    }),
    kanjiItems: withIds(obj.kanjiItems, (k) => {
      const characters = String(k?.characters ?? "");
      const english = String(k?.english ?? "");
      if (!characters && !english) return null;
      return {
        id: uuid(),
        characters,
        readings: String(k?.readings ?? ""),
        english,
        memoryTip: String(k?.memoryTip ?? ""),
      };
    }),
  };

  /** Second lightweight pass often improves cohesion */
  try {
    const polish = await refinementPass(ai, modelId, text, draft);
    if (
      polish &&
      typeof polish.studyGuideMarkdown === "string" &&
      typeof polish.readingAid === "string"
    ) {
      draft.studyGuideMarkdown =
        polish.studyGuideMarkdown || draft.studyGuideMarkdown;
      draft.readingAid = polish.readingAid || draft.readingAid;
      if (typeof polish.segmentedTranslation === "string" && polish.segmentedTranslation.trim())
        draft.segmentedTranslation = polish.segmentedTranslation;
    }
  } catch {
    /* optional */
  }

  const textHash = sha256Utf8Hex(text);

  return {
    textHash,
    model: modelId,
    analyzedAt: new Date().toISOString(),
    ...draft,
  };
}
