import type {
  AnalyzePassageApiResponse,
  PassagesFile,
  Passage,
} from "./passageTypes";

export async function loadPassages(): Promise<Passage[]> {
  const res = await fetch("/api/passages");
  if (!res.ok) throw new Error(await res.text());
  const j = (await res.json()) as PassagesFile;
  return Array.isArray(j.passages) ? j.passages : [];
}

export async function savePassages(passages: Passage[]): Promise<void> {
  const body: PassagesFile = { passages };
  const res = await fetch("/api/passages", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body, null, 2),
  });
  if (!res.ok) {
    throw new Error((await res.json().catch(() => ({})))?.error ?? (await res.text()));
  }
}

export async function requestPassageAnalysis(
  text: string,
  modelTier: "flash" | "pro"
): Promise<AnalyzePassageApiResponse> {
  const res = await fetch("/api/ai/analyze-passage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, modelTier }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof j?.error === "string" ? j.error : JSON.stringify(j));
  return j as AnalyzePassageApiResponse;
}
