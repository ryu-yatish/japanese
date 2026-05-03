/** Passage workspace (Gemini-assisted reading), persisted in data/passages.json */

export interface PassageAnalysis {
  bodySha256: string;
  analyzedAt: string;
  model: string;
  studyGuideMarkdown: string;
  readingAid: string;
  segmentedTranslation: string;
  listeningTips: string;
  grammarPoints: {
    id: string;
    title: string;
    explanation: string;
    exampleFromText: string;
  }[];
  figurativeOrCultural: {
    id: string;
    phrase: string;
    meaning: string;
    context: string;
  }[];
  vocabulary: {
    id: string;
    surface: string;
    reading: string;
    english: string;
    note: string;
  }[];
  kanjiItems: {
    id: string;
    characters: string;
    readings: string;
    english: string;
    memoryTip: string;
  }[];
}

export interface Passage {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  analysis: PassageAnalysis | null;
}

export interface PassagesFile {
  passages: Passage[];
}

/** Flat response from POST /api/ai/analyze-passage */
export interface AnalyzePassageApiResponse extends Omit<PassageAnalysis, "bodySha256"> {
  textHash: string;
}

export function responseToStoredAnalysis(res: AnalyzePassageApiResponse): PassageAnalysis {
  const { textHash, analyzedAt, model, ...rest } = res;
  return {
    bodySha256: textHash,
    analyzedAt,
    model,
    ...rest,
  };
}
