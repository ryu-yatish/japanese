import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "./store";
import type { Passage, PassageAnalysis } from "./passageTypes";
import { responseToStoredAnalysis } from "./passageTypes";
import { loadPassages, savePassages, requestPassageAnalysis } from "./passageApi";
import { sha256HexUtf8, shortenHash } from "./textHash";
import { ReaderMarkdown } from "./ReaderMarkdown";
import { fetchKanjiShapeMerged, normalizeRadicalsForStorage } from "./kanjiComponentsApi";

export function PassageReaderTab() {
  const { addKanji, addVocab } = useAppStore();
  const [passages, setPassages] = useState<Passage[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const skipSavePasses = useRef(1);

  const [bodyHashLive, setBodyHashLive] = useState("");

  const [modelTier, setModelTier] = useState<"flash" | "pro">("flash");
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeErr, setAnalyzeErr] = useState<string | null>(null);

  const [selectedExport, setSelectedExport] = useState<Set<string>>(new Set());

  const selected = useMemo(
    () => passages.find((p) => p.id === selectedId) ?? null,
    [passages, selectedId],
  );

  useEffect(() => {
    loadPassages()
      .then((list) => {
        setPassages(list);
        skipSavePasses.current = 1;
        if (!selectedId && list.length > 0) setSelectedId(list[0]!.id);
      })
      .catch((e: Error) => setLoadErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bootstrap only
  }, []);

  useEffect(() => {
    let alive = true;
    void sha256HexUtf8((selected?.body ?? "").trim()).then((h) => {
      if (alive) setBodyHashLive(h);
    });
    return () => {
      alive = false;
    };
  }, [selected?.body]);

  useEffect(() => {
    if (skipSavePasses.current > 0) {
      skipSavePasses.current -= 1;
      return;
    }
    const id = window.setTimeout(() => {
      void savePassages(passages)
        .then(() => setSaveErr(null))
        .catch((e: Error) => setSaveErr(e.message));
    }, 950);
    return () => window.clearTimeout(id);
  }, [passages]);

  const staleVsAnalysis = Boolean(
    selected?.analysis &&
      selected.analysis.bodySha256 !== bodyHashLive &&
      bodyHashLive.length > 0,
  );

  function touchUpdated(list: Passage[]): Passage[] {
    const t = new Date().toISOString();
    return list.map((p) =>
      p.id === selectedId ? { ...p, updatedAt: t } : { ...p, updatedAt: p.updatedAt },
    );
  }

  function newPassage() {
    const id = crypto.randomUUID();
    const t = new Date().toISOString();
    const p: Passage = {
      id,
      title: "Untitled passage",
      body: "",
      createdAt: t,
      updatedAt: t,
      analysis: null,
    };
    setPassages((prev) => [...prev, p]);
    setSelectedId(id);
    setAnalyzeErr(null);
    setSelectedExport(new Set());
  }

  function deletePassage(id: string) {
    if (!window.confirm("Delete this passage from the texts library?")) return;
    setPassages((prev) => prev.filter((p) => p.id !== id));
    setSelectedExport(new Set());
    setSelectedId((sid) => (sid === id ? null : sid));
  }

  function updateSelected(patch: Partial<Pick<Passage, "title" | "body">>) {
    if (!selectedId) return;
    setPassages((prev) =>
      touchUpdated(
        prev.map((p) => (p.id === selectedId ? { ...p, ...patch } : p)),
      ),
    );
    setAnalyzeErr(null);
  }

  const runAnalysis = useCallback(async () => {
    if (!selected) return;
    const text = selected.body.trim();
    if (!text) {
      setAnalyzeErr("Add some Japanese text before running analysis.");
      return;
    }
    setAnalyzing(true);
    setAnalyzeErr(null);
    try {
      const raw = await requestPassageAnalysis(text, modelTier);
      const analysis: PassageAnalysis = responseToStoredAnalysis(raw);
      setPassages((prev) =>
        touchUpdated(
          prev.map((p) =>
            p.id === selected.id
              ? { ...p, analysis, updatedAt: new Date().toISOString() }
              : p,
          ),
        ),
      );
      setSelectedExport(new Set());
      const h = await sha256HexUtf8(text);
      setBodyHashLive(h);
    } catch (e) {
      setAnalyzeErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAnalyzing(false);
    }
  }, [selected, modelTier]);

  function toggleSel(key: string) {
    setSelectedExport((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  function selectAllStudyItems() {
    if (!selected?.analysis) return;
    const k = new Set<string>();
    selected.analysis.kanjiItems.forEach((x) => k.add(`k:${x.id}`));
    selected.analysis.vocabulary.forEach((x) => k.add(`v:${x.id}`));
    setSelectedExport(k);
  }

  function selectAllKanjiRows() {
    if (!selected?.analysis) return;
    setSelectedExport((prev) => {
      const n = new Set(prev);
      selected.analysis!.kanjiItems.forEach((x) => n.add(`k:${x.id}`));
      return n;
    });
  }

  function selectAllVocabRows() {
    if (!selected?.analysis) return;
    setSelectedExport((prev) => {
      const n = new Set(prev);
      selected.analysis!.vocabulary.forEach((x) => n.add(`v:${x.id}`));
      return n;
    });
  }

  async function exportSelectedToLibrary() {
    if (!selected) return;
    const p = selected.analysis;
    if (!p) return;
    const passageTitle = selected.title.trim() || "Untitled passage";
    let n = 0;
    for (const key of selectedExport) {
      if (key.startsWith("k:")) {
        const id = key.slice(2);
        const row = p.kanjiItems.find((x) => x.id === id);
        if (row && (row.characters.trim() || row.english.trim())) {
          const notes = row.memoryTip.trim();
          const ch = row.characters.trim();
          let radicalComponents: string[] | undefined;
          try {
            const merged = await fetchKanjiShapeMerged(ch);
            radicalComponents = normalizeRadicalsForStorage(ch, merged);
          } catch {
            /* optional */
          }
          addKanji({
            chars: ch,
            readings: row.readings.trim(),
            meaning: row.english.trim(),
            notes,
            sourcePassageId: selected.id,
            sourcePassageTitle: passageTitle,
            radicalComponents,
          });
          n += 1;
        }
      } else if (key.startsWith("v:")) {
        const id = key.slice(2);
        const row = p.vocabulary.find((x) => x.id === id);
        if (row && (row.surface.trim() || row.english.trim())) {
          const notes = row.note.trim();
          const w = row.surface.trim();
          let radicalComponents: string[] | undefined;
          try {
            const merged = await fetchKanjiShapeMerged(w);
            radicalComponents = normalizeRadicalsForStorage(w, merged);
          } catch {
            /* optional */
          }
          addVocab({
            word: w,
            reading: row.reading.trim(),
            meaning: row.english.trim(),
            notes,
            sourcePassageId: selected.id,
            sourcePassageTitle: passageTitle,
            radicalComponents,
          });
          n += 1;
        }
      }
    }
    if (n)
      window.alert(
        `Added ${n} entr${n === 1 ? "y" : "ies"} to your main library (check Kanji / Vocabulary tabs).`,
      );
    setSelectedExport(new Set());
  }

  return (
    <div className="panel passage-workspace">
      <p className="reader-intro">
        Library of long texts (lyrics, essays). Run Gemini when <strong>you</strong> choose — edits don&apos;t
        auto-burn API calls. The hash line shows when the box no longer matches the stored analysis.
        Export picks into your main SRS library only when you select rows and click export.
      </p>
      {loadErr ? <div className="error-banner">{loadErr}</div> : null}
      {saveErr ? <div className="error-banner">Passages save: {saveErr}</div> : null}

      <div className="passage-layout">
        <aside className="passage-sidebar">
          <div className="passage-toolbar">
            <button type="button" className="btn primary" onClick={newPassage}>
              New passage
            </button>
          </div>
          <ul className="passage-list">
            {passages.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`passage-list-item ${p.id === selectedId ? "active" : ""}`}
                  onClick={() => {
                    setSelectedId(p.id);
                    setAnalyzeErr(null);
                  }}
                >
                  <span className="plt">{p.title || "Untitled"}</span>
                  <span className="pld">
                    {p.analysis?.bodySha256 && p.analysis.bodySha256 !== "pending"
                      ? "analyzed"
                      : "draft"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <main className="passage-main">
          {!selected ? (
            <p className="empty">Create a passage to start.</p>
          ) : (
            <>
              <div className="passage-meta-row">
                <input
                  className="passage-title-input"
                  aria-label="Passage title"
                  value={selected.title}
                  onChange={(e) => updateSelected({ title: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-warn ghost"
                  onClick={() => deletePassage(selected.id)}
                >
                  Delete
                </button>
              </div>

              <textarea
                className="passage-body"
                spellCheck={false}
                placeholder="Paste Japanese lyrics, essay, script…"
                value={selected.body}
                onChange={(e) => updateSelected({ body: e.target.value })}
              />

              <div className="passage-hash-row">
                <span>
                  Current text SHA-256: <code>{shortenHash(bodyHashLive, 18)}</code>
                </span>
                {selected.analysis ? (
                  <span>
                    Analysis saved for: <code>{shortenHash(selected.analysis.bodySha256, 18)}</code>
                  </span>
                ) : (
                  <span>No analysis saved yet.</span>
                )}
              </div>

              {staleVsAnalysis ? (
                <div className="stale-banner">
                  Source text changed since the last analysis — run <strong>Analyze</strong> again when
                  you&apos;re ready.
                </div>
              ) : null}

              <div className="passage-analyze-bar">
                <div className="assist-toggle compact">
                  <button
                    type="button"
                    className={modelTier === "flash" ? "on" : ""}
                    onClick={() => setModelTier("flash")}
                  >
                    Flash 2.5
                  </button>
                  <button
                    type="button"
                    className={modelTier === "pro" ? "on" : ""}
                    onClick={() => setModelTier("pro")}
                  >
                    Pro 2.5
                  </button>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={analyzing}
                  onClick={() => void runAnalysis()}
                >
                  {analyzing ? "Analyzing…" : "Run analysis (Gemini)"}
                </button>
              </div>
              {analyzeErr ? <div className="error-banner">{analyzeErr}</div> : null}

              {selected.analysis ? (
                <div className="passage-results">
                  <div className="passage-export-bar">
                    <button type="button" className="btn ghost" onClick={selectAllStudyItems}>
                      Select all study rows
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={selectedExport.size === 0}
                      onClick={exportSelectedToLibrary}
                    >
                      Add selected to main library
                    </button>
                    <span className="field-hint" style={{ margin: 0 }}>
                      {selectedExport.size} selected — goes to Kanji / Vocabulary tabs (no auto merge).
                    </span>
                  </div>
                  <p className="modal-meta">
                    Model {selected.analysis.model} ·{" "}
                    {new Date(selected.analysis.analyzedAt).toLocaleString()}
                  </p>

                  <details open className="reader-fold">
                    <summary>Study guide</summary>
                    <ReaderMarkdown source={selected.analysis.studyGuideMarkdown} />
                  </details>
                  <details open className="reader-fold">
                    <summary>Reading aid (furigana)</summary>
                    <pre className="passage-md">{selected.analysis.readingAid}</pre>
                  </details>
                  <details open className="reader-fold">
                    <summary>Segmented translation</summary>
                    <pre className="passage-md">{selected.analysis.segmentedTranslation}</pre>
                  </details>
                  <details className="reader-fold">
                    <summary>Listening tips</summary>
                    <ReaderMarkdown source={selected.analysis.listeningTips} />
                  </details>

                  <details className="reader-fold">
                    <summary>Grammar ({selected.analysis.grammarPoints.length})</summary>
                    <ul className="reader-list">
                      {selected.analysis.grammarPoints.map((g) => (
                        <li key={g.id}>
                          <strong>{g.title}</strong>
                          <p>{g.explanation}</p>
                          {g.exampleFromText ? (
                            <blockquote className="reader-quote">{g.exampleFromText}</blockquote>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>

                  <details className="reader-fold">
                    <summary>Figurative / cultural ({selected.analysis.figurativeOrCultural.length})</summary>
                    <ul className="reader-list">
                      {selected.analysis.figurativeOrCultural.map((g) => (
                        <li key={g.id}>
                          <span className="mincho">{g.phrase}</span> — {g.meaning}
                          {g.context ? <p className="modal-meta">{g.context}</p> : null}
                        </li>
                      ))}
                    </ul>
                  </details>

                  <details open className="reader-fold">
                    <summary>Kanji focus ({selected.analysis.kanjiItems.length})</summary>
                    <div className="reader-table-actions">
                      <button type="button" className="btn ghost" onClick={selectAllKanjiRows}>
                        Select all kanji
                      </button>
                    </div>
                    <table className="data reader-pick-table">
                      <thead>
                        <tr>
                          <th className="pick-col" />
                          <th>Kanji</th>
                          <th>Readings</th>
                          <th>English</th>
                          <th>Tip</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.analysis.kanjiItems.map((k) => (
                          <tr key={k.id}>
                            <td className="pick-col">
                              <input
                                type="checkbox"
                                checked={selectedExport.has(`k:${k.id}`)}
                                onChange={() => toggleSel(`k:${k.id}`)}
                              />
                            </td>
                            <td className="mincho">{k.characters}</td>
                            <td>{k.readings}</td>
                            <td>{k.english}</td>
                            <td>{k.memoryTip}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>

                  <details open className="reader-fold">
                    <summary>Vocabulary ({selected.analysis.vocabulary.length})</summary>
                    <div className="reader-table-actions">
                      <button type="button" className="btn ghost" onClick={selectAllVocabRows}>
                        Select all vocabulary
                      </button>
                    </div>
                    <table className="data reader-pick-table">
                      <thead>
                        <tr>
                          <th className="pick-col" />
                          <th>Surface</th>
                          <th>Reading</th>
                          <th>English</th>
                          <th>Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.analysis.vocabulary.map((v) => (
                          <tr key={v.id}>
                            <td className="pick-col">
                              <input
                                type="checkbox"
                                checked={selectedExport.has(`v:${v.id}`)}
                                onChange={() => toggleSel(`v:${v.id}`)}
                              />
                            </td>
                            <td className="mincho">{v.surface}</td>
                            <td>{v.reading}</td>
                            <td>{v.english}</td>
                            <td>{v.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                </div>
              ) : null}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
