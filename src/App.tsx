import { useEffect, useMemo, useState, type ReactNode } from "react";
import { StoreProvider, useAppStore, type ViewMode } from "./store";
import {
  UI_THEME_OPTIONS,
  applyUiThemeToDocument,
  getStoredUiTheme,
  persistUiTheme,
  type UiThemeId,
} from "./uiTheme";
import { type KanjiEntry, type VocabEntry, type Store, type JishoWordSnapshot, srsKey } from "./types";
import { applyTypingAssist, type AssistMode } from "./typingAssist";
import { searchJisho, type JishoPick } from "./jisho";
import { PassageReaderTab } from "./PassageReaderTab";
import { loadPassages } from "./passageApi";
import type { Passage } from "./passageTypes";
import {
  buildPassageFilterOptions,
  matchesPassageFilter,
  PASSAGE_FILTER_NONE,
  type PassageFilterOption,
} from "./passageFilter";
import { getStoredStudyShowRomaji, persistStudyShowRomaji } from "./studyPrefs";
import { readingToRomajiLine } from "./studyRomaji";
import {
  fetchKanjiComponents,
  fetchKanjiShapeMerged,
  normalizeRadicalsForStorage,
} from "./kanjiComponentsApi";

function AssistBar(props: {
  value: AssistMode;
  onChange: (m: AssistMode) => void;
  sectionTitle?: string;
}) {
  const opts: [AssistMode, string][] = [
    ["direct", "Direct"],
    ["hiragana", "Romaji → Hiragana"],
    ["katakana", "Romaji → Katakana"],
  ];
  return (
    <>
      <p className="form-section-label">{props.sectionTitle ?? "Japanese fields"}</p>
      <div className="assist-toggle" role="group" aria-label="Romaji conversion for Japanese fields">
        {opts.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={props.value === id ? "on" : ""}
            onClick={() => props.onChange(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="field-hint assist-note">
        Library:{" "}
        <a href="https://github.com/WaniKani/WanaKana" target="_blank" rel="noopener noreferrer">
          wanakana
        </a>{" "}
        (standard romaji rules). Choose <strong>Direct</strong> to paste existing Japanese or type English letters
        without conversion.
      </p>
    </>
  );
}

function JishoPicker(props: { onPick: (p: JishoPick) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<JishoPick[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      setErr(null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      setLoading(true);
      setErr(null);
      void searchJisho(q)
        .then((rows) => {
          if (cancelled) return;
          setHits(rows);
        })
        .catch((e: Error) => {
          if (cancelled) return;
          setHits([]);
          setErr(e.message);
        })
        .finally(() => {
          if (cancelled) return;
          setLoading(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="jisho-picker">
      <div className="jisho-picker-head">
        <span className="form-section-label" style={{ margin: 0 }}>
          Dictionary lookup
        </span>
        <span className="jisho-status">
          {loading ? "Searching…" : err ?? (hits.length ? `${hits.length} matches locally` : "Idle")}
        </span>
      </div>
      <input
        className="jisho-q"
        placeholder="English gloss, romanization after conversion, kanji/kana…"
        value={q}
        autoComplete="off"
        spellCheck={false}
        onChange={(ev) => setQ(ev.target.value)}
      />
      {hits.length > 0 ? (
        <div className="jisho-hits">
          {hits.map((p, i) => (
            <button
              key={`${p.snapshot.slug}:${i}`}
              type="button"
              className="jisho-chip"
              onClick={() => {
                props.onPick(p);
                setQ("");
                setHits([]);
              }}
            >
              <span className="mincho">{p.word}</span>
              <span className="chip-reading">{p.reading}</span>
              <span className="chip-reading">{p.meaning}</span>
            </button>
          ))}
        </div>
      ) : null}
      <p className="field-hint" style={{ margin: 0 }}>
        Proxied through{" "}
        <code style={{ fontSize: "0.85em", opacity: 0.85 }}>/api/jisho</code> to Jisho — needs internet; offline,
        rely on wanakana + pasted text only.
      </p>
    </div>
  );
}


function ThemePicker(props: { value: UiThemeId; onChange: (id: UiThemeId) => void }) {
  return (
    <div className="theme-picker" role="group" aria-label="Accent color">
      <span className="theme-picker-label">Accent</span>
      <div className="theme-picker-swatches">
        {UI_THEME_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`theme-swatch ${props.value === o.id ? "on" : ""}`}
            data-theme={o.id}
            title={o.label}
            aria-label={o.label}
            aria-pressed={props.value === o.id}
            onClick={() => props.onChange(o.id)}
          />
        ))}
      </div>
    </div>
  );
}

type Tab = "kanji" | "vocabulary" | "study" | "reader";

type DetailTarget =
  | { kind: "kanji"; entry: KanjiEntry }
  | { kind: "vocabulary"; entry: VocabEntry };

function openRowUnlessControl(e: React.MouseEvent, open: () => void) {
  if ((e.target as HTMLElement).closest("button, a, input, textarea, select, label")) return;
  open();
}

function jishoBrowseUrl(slug: string): string {
  return `https://jisho.org/word/${encodeURIComponent(slug)}`;
}

function jishoQueryFromDetail(kind: DetailTarget["kind"], entry: KanjiEntry | VocabEntry): string {
  if (kind === "kanji") {
    const k = entry as KanjiEntry;
    return k.chars.trim() || k.readings.trim();
  }
  const v = entry as VocabEntry;
  return v.word.trim() || v.reading.trim();
}

function mergeJishoPickIntoKanji(existing: KanjiEntry, pick: JishoPick): Partial<Omit<KanjiEntry, "id" | "createdAt">> {
  return {
    jisho: pick.snapshot,
    readings: existing.readings.trim() ? existing.readings : pick.reading,
    meaning:
      existing.meaning.trim()
        ? existing.meaning
        : !pick.meaning || pick.meaning === "—"
          ? existing.meaning
          : pick.meaning,
  };
}

function mergeJishoPickIntoVocab(existing: VocabEntry, pick: JishoPick): Partial<Omit<VocabEntry, "id" | "createdAt">> {
  return {
    jisho: pick.snapshot,
    reading: existing.reading.trim() ? existing.reading : pick.reading,
    meaning:
      existing.meaning.trim()
        ? existing.meaning
        : !pick.meaning || pick.meaning === "—"
          ? existing.meaning
          : pick.meaning,
  };
}

function ShapePartsPanel(props: {
  surface: string;
  stored?: string[];
  onSaveSuggested: (radicalComponents: string[]) => void;
}) {
  const chars = props.surface.trim();
  const stored = props.stored;
  const storedGlossKey = stored?.length ? [...new Set(stored)].join("") : "";
  const [merged, setMerged] = useState<string[]>([]);
  const [glosses, setGlosses] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!chars) {
      setMerged([]);
      setGlosses({});
      setErr(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErr(null);
    void fetchKanjiComponents(chars, storedGlossKey)
      .then((r) => {
        if (!cancelled) {
          setMerged(r.merged);
          setGlosses(r.glosses);
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chars, storedGlossKey]);

  const suggestion = normalizeRadicalsForStorage(chars, merged);
  const arraysEqual = (a?: string[], b?: string[]) =>
    !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
  const surfaceGraphemes = [...chars.trim()];
  const kradTrivialSingle =
    merged.length === 1 &&
    surfaceGraphemes.length === 1 &&
    merged[0] === surfaceGraphemes[0];

  if (!chars) return null;

  return (
    <>
      <dt>Shape parts</dt>
      <dd className="modal-shape-dd">
        <p className="modal-meta modal-meta-tight">
          English hints come from KANJIDIC2 (plus a few stroke / radical-variant hooks). They are mnemonic aids,
          not official radical names.
        </p>
        {stored?.length ? (
          <div className="modal-shape-row modal-radical-blocks">
            {stored.map((p) => {
              const g = glosses[p];
              return (
                <div key={p} className="radical-block">
                  <span
                    className="mini-tag radical-shape mincho"
                    title={g ? `Dictionary gloss (shape primitive): ${g}` : "KRAD shape primitive"}
                  >
                    {p}
                  </span>
                  <span className="radical-gloss" title={g ?? "No English gloss in bundled data for this shape"}>
                    {g ?? "—"}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="modal-meta">Nothing saved yet — use the suggestion below.</p>
        )}
        {loading ? <p className="modal-meta">Loading KRAD lookup…</p> : null}
        {err ? <p className="modal-meta">Could not load shapes ({err}). Is the local API running?</p> : null}
        {!loading && !err && chars && suggestion?.length ? (
          <>
            <p className="modal-meta">Suggested from KRADFILE-u (EDRDG):</p>
            <div className="modal-shape-row modal-radical-blocks">
              {suggestion.map((p) => {
                const g = glosses[p];
                return (
                  <div key={p} className="radical-block">
                    <span
                      className="mini-tag radical-shape radical-shape-suggested mincho"
                      title={g ? `Dictionary gloss (shape primitive): ${g}` : "KRAD shape primitive"}
                    >
                      {p}
                    </span>
                    <span className="radical-gloss" title={g ?? "No English gloss in bundled data for this shape"}>
                      {g ?? "—"}
                    </span>
                  </div>
                );
              })}
            </div>
            {!arraysEqual(stored, suggestion) ? (
              <button
                type="button"
                className="btn ghost"
                style={{ marginTop: "0.5rem" }}
                onClick={() => props.onSaveSuggested(suggestion)}
              >
                Save suggested shapes to entry
              </button>
            ) : (
              <p className="modal-meta">Matches saved shapes.</p>
            )}
          </>
        ) : !loading && !err && chars ? (
          !merged.length || kradTrivialSingle ? (
            <p className="modal-meta">
              {!merged.length
                ? "KRAD lookup returned no parts for this surface. Saved shapes above (if any) are unchanged — check that the local API is running with data/kradfile-u.gz."
                : "No multi-part KRAD split for this character (KRAD only lists the glyph itself)."}
            </p>
          ) : null
        ) : null}
      </dd>
    </>
  );
}

function EntryDetailModal(props: { target: DetailTarget | null; onClose: () => void }) {
  const { store, updateKanji, updateVocab } = useAppStore();
  const [jishoFetchLoading, setJishoFetchLoading] = useState(false);
  const [jishoFetchErr, setJishoFetchErr] = useState<string | null>(null);
  const [jishoFetchHits, setJishoFetchHits] = useState<JishoPick[]>([]);

  const resolvedTarget = useMemo((): DetailTarget | null => {
    const raw = props.target;
    if (!raw) return null;
    if (raw.kind === "kanji") {
      const fresh = store.kanji.find((k) => k.id === raw.entry.id);
      return { kind: "kanji", entry: fresh ?? raw.entry };
    }
    const fresh = store.vocabulary.find((v) => v.id === raw.entry.id);
    return { kind: "vocabulary", entry: fresh ?? raw.entry };
  }, [props.target, store.kanji, store.vocabulary]);

  const jishoFetchQuery =
    resolvedTarget && !resolvedTarget.entry.jisho ? jishoQueryFromDetail(resolvedTarget.kind, resolvedTarget.entry) : "";

  useEffect(() => {
    setJishoFetchHits([]);
    setJishoFetchErr(null);
    setJishoFetchLoading(false);
  }, [props.target?.kind, props.target?.entry.id]);

  useEffect(() => {
    if (!props.target) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [props.target, props.onClose]);

  async function fetchJishoMatches() {
    if (!resolvedTarget || resolvedTarget.entry.jisho) return;
    const q = jishoQueryFromDetail(resolvedTarget.kind, resolvedTarget.entry).trim();
    if (!q) {
      setJishoFetchErr("Add kanji/word or a reading first so there is something to search for.");
      return;
    }
    setJishoFetchLoading(true);
    setJishoFetchErr(null);
    setJishoFetchHits([]);
    try {
      const hits = await searchJisho(q);
      if (!hits.length) {
        setJishoFetchErr(`No matches on Jisho for “${q}”.`);
        return;
      }
      if (hits.length === 1) {
        applyJishoPickResolved(resolvedTarget, hits[0]!);
      } else {
        setJishoFetchHits(hits);
      }
    } catch (e) {
      setJishoFetchErr(e instanceof Error ? e.message : String(e));
    } finally {
      setJishoFetchLoading(false);
    }
  }

  function applyJishoPickResolved(t: DetailTarget, pick: JishoPick) {
    setJishoFetchHits([]);
    setJishoFetchErr(null);
    if (t.kind === "kanji") updateKanji(t.entry.id, mergeJishoPickIntoKanji(t.entry, pick));
    else updateVocab(t.entry.id, mergeJishoPickIntoVocab(t.entry, pick));
  }

  if (!props.target || !resolvedTarget) return null;

  const target = resolvedTarget;
  const j = target.entry.jisho;

  const headline =
    target.kind === "kanji"
      ? target.entry.chars || target.entry.readings || target.entry.meaning
      : target.entry.word || target.entry.reading || target.entry.meaning;

  const passageTitle = target.entry.sourcePassageTitle?.trim();
  const primaryReading = target.kind === "kanji" ? target.entry.readings : target.entry.reading;
  const shapeSurface = target.kind === "kanji" ? target.entry.chars : target.entry.word;
  const showShapeSection = Boolean(shapeSurface.trim());

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-entry-headline"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div
        className={`modal-panel modal-panel-wide${target.kind === "kanji" ? " modal-panel-kanji" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <p className="modal-head-meta">
            <span className="modal-head-type">{target.kind === "kanji" ? "Kanji" : "Vocabulary"}</span>
          </p>
          <button type="button" className="btn ghost modal-close" onClick={props.onClose} aria-label="Close">
            Close
          </button>
        </header>
        <div className="modal-body modal-body-split">
          <div className="modal-detail-split">
            <div className="modal-detail-main">
              <h2 id="modal-entry-headline" className="modal-hero-display mincho" lang="ja">
                {headline || "—"}
              </h2>
              {primaryReading?.trim() ? (
                <p className="modal-hero-reading">{primaryReading}</p>
              ) : (
                <p className="modal-hero-reading modal-hero-reading-empty">No reading saved</p>
              )}
              <div className="modal-hero-meaning">{target.entry.meaning || "—"}</div>
              {j ? (
                <div className="modal-quick-tags modal-tag-row">
                  {j.jlpt.slice(0, 6).map((x) => (
                    <span key={x} className="tag-pill tag-jlpt">
                      {x.replace(/^jlpt-n(\d)$/i, "N$1")}
                    </span>
                  ))}
                  {j.is_common ? (
                    <span className="tag-pill tag-common">common word</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="modal-detail-side">
              {showShapeSection ? (
                <section className="modal-side-section modal-side-shapes">
                  <h3 className="modal-side-kicker">Shape components</h3>
                  <dl className="modal-dl modal-dl-shape">
                    <ShapePartsPanel
                      surface={shapeSurface}
                      stored={target.entry.radicalComponents}
                      onSaveSuggested={(radicalComponents) =>
                        target.kind === "kanji"
                          ? updateKanji(target.entry.id, { radicalComponents })
                          : updateVocab(target.entry.id, { radicalComponents })
                      }
                    />
                  </dl>
                </section>
              ) : null}

              {(target.entry.notes.trim() || passageTitle) ? (
                <section className="modal-side-section">
                  <h3 className="modal-side-kicker">Notes &amp; source</h3>
                  <dl className="modal-dl modal-dl-notes">
                    {target.entry.notes.trim() ? (
                      <>
                        <dt>Notes</dt>
                        <dd>{target.entry.notes}</dd>
                      </>
                    ) : null}
                    {passageTitle ? (
                      <>
                        <dt>Reader passage</dt>
                        <dd>{passageTitle}</dd>
                      </>
                    ) : null}
                  </dl>
                </section>
              ) : null}

              {!j ? (
                <section className="modal-side-section modal-side-secondary">
                  <h3 className="modal-side-kicker">Dictionary (Jisho)</h3>
                  <p className="modal-empty modal-empty-strong">
                    No dictionary snapshot linked yet — fetch to store JLPT, tags, senses, and a slug.
                  </p>
                  <div className="modal-footer-actions">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={jishoFetchLoading || !jishoFetchQuery}
                      title={
                        jishoFetchQuery
                          ? "Search via /api/jisho and save the first match (or pick from a list)."
                          : "Enter kanji/word or reading on this row before fetching."
                      }
                      onClick={() => void fetchJishoMatches()}
                    >
                      {jishoFetchLoading ? "Searching Jisho…" : "Fetch from Jisho"}
                    </button>
                  </div>
                  {!jishoFetchQuery ? (
                    <p className="modal-meta">Save kanji/word or a reading first, then run the lookup.</p>
                  ) : null}
                  {jishoFetchErr ? <p className="modal-meta">{jishoFetchErr}</p> : null}
                  {jishoFetchHits.length > 1 ? (
                    <>
                      <p className="modal-meta modal-meta-strong">
                        Multiple matches — tap the row you mean:
                      </p>
                      <div className="jisho-hits modal-jisho-hits-side">
                        {jishoFetchHits.map((p, i) => (
                          <button
                            key={`${p.snapshot.slug}:${i}`}
                            type="button"
                            className="jisho-chip"
                            onClick={() => {
                              const t = resolvedTarget;
                              if (!t) return;
                              applyJishoPickResolved(t, p);
                            }}
                          >
                            <span className="mincho">{p.word}</span>
                            <span className="chip-reading">{p.reading}</span>
                            <span className="chip-reading">{p.meaning}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}
                  <p className="modal-meta">
                    Matches what <strong>Dictionary lookup</strong> saves when adding a row — needs network access.
                  </p>
                </section>
              ) : (
                <section className="modal-side-section modal-side-secondary">
                  <div className="modal-side-heading-row">
                    <h3 className="modal-side-kicker modal-side-kicker-inline">Jisho snapshot</h3>
                    <a className="btn ghost modal-side-ext-link" href={jishoBrowseUrl(j.slug)} target="_blank" rel="noopener noreferrer">
                      Open on Jisho
                    </a>
                  </div>
                  {j.tags.length > 0 ? (
                    <div className="modal-tag-row">
                      {j.tags.slice(0, 14).map((x) => (
                        <span key={x} className="tag-pill tag-soft">
                          {x}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <p className="modal-meta slug-line">
                    <span className="slug-label">Slug</span> <code>{j.slug}</code>
                  </p>
                  {j.japanese.length > 1 ? (
                    <div className="modal-forms">
                      <h4 className="modal-subhead">Spellings</h4>
                      <ul>
                        {j.japanese.map((f, i) => (
                          <li key={i} className="mincho">
                            {f.word ?? f.reading}
                            {f.word ? <span className="modal-meta"> · {f.reading}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="modal-senses">
                    <h4 className="modal-subhead">Senses</h4>
                    {j.senses.length === 0 ? (
                      <p className="modal-meta">(none in snapshot)</p>
                    ) : (
                      <ol className="sense-list">
                        {j.senses.map((s, si) => (
                          <li key={si} className="sense-block">
                            {s.parts_of_speech.length > 0 ? (
                              <p className="sense-pos">{s.parts_of_speech.join(" · ")}</p>
                            ) : null}
                            <ul className="sense-defs">
                              {s.english_definitions.map((d, di) => (
                                <li key={di}>{d}</li>
                              ))}
                            </ul>
                            {s.see_also.length > 0 ? (
                              <p className="sense-extra">
                                <span className="sense-label">see also</span> {s.see_also.join(", ")}
                              </p>
                            ) : null}
                            {s.antonyms.length > 0 ? (
                              <p className="sense-extra">
                                <span className="sense-label">antonyms</span> {s.antonyms.join(", ")}
                              </p>
                            ) : null}
                            {s.restrictions.length > 0 ? (
                              <p className="sense-extra">
                                <span className="sense-label">restrictions</span> {s.restrictions.join(", ")}
                              </p>
                            ) : null}
                            {s.tags.length > 0 ? (
                              <p className="sense-extra">
                                <span className="sense-label">tags</span> {s.tags.join(", ")}
                              </p>
                            ) : null}
                            {s.info.length > 0 ? (
                              <p className="sense-extra">
                                <span className="sense-label">info</span> {s.info.join(" · ")}
                              </p>
                            ) : null}
                            {s.links.length > 0 ? (
                              <p className="sense-links">
                                {s.links.map((l, li) => (
                                  <a key={li} href={l.url} target="_blank" rel="noopener noreferrer">
                                    {l.text}
                                  </a>
                                ))}
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>

                  <p className="modal-meta attribution-footer">
                    <strong>Sources</strong>{" "}
                    {[
                      j.attribution.jmdict ? "JMdict" : null,
                      j.attribution.jmnedict ? "JMnedict" : null,
                      j.attribution.dbpedia ? "DBpedia" : null,
                    ]
                      .filter(Boolean)
                      .join(", ") || "—"}
                  </p>
                </section>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function copyLines(lines: string[]) {
  void navigator.clipboard.writeText(lines.filter(Boolean).join("\n")).catch(() => {});
}

function PassageFilterSelect(props: {
  value: string;
  onChange: (v: string) => void;
  options: PassageFilterOption[];
}) {
  return (
    <label className="passage-filter-field">
      <span className="passage-filter-label">Reader passage</span>
      <select
        className="passage-filter-select"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        aria-label="Filter by Reader passage"
      >
        <option value="">All entries</option>
        <option value={PASSAGE_FILTER_NONE}>Not from Reader</option>
        {props.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ViewToggle(props: { value: ViewMode; set: (m: ViewMode) => void }) {
  const modes: ViewMode[] = ["cards", "table", "compact"];
  const labels: Record<ViewMode, string> = {
    cards: "Cards",
    table: "Table",
    compact: "List",
  };
  return (
    <div className="view-toggle">
      {modes.map((m) => (
        <button
          key={m}
          type="button"
          className={props.value === m ? "on" : ""}
          onClick={() => props.set(m)}
        >
          {labels[m]}
        </button>
      ))}
    </div>
  );
}

function KanjiForm() {
  const { addKanji } = useAppStore();
  const [assist, setAssist] = useState<AssistMode>("hiragana");
  const [chars, setChars] = useState("");
  const [readings, setReadings] = useState("");
  const [meaning, setMeaning] = useState("");
  const [notes, setNotes] = useState("");
  const [jishoSnapshot, setJishoSnapshot] = useState<JishoWordSnapshot | undefined>();

  function applyJisho(p: JishoPick) {
    setJishoSnapshot(p.snapshot);
    setChars(p.word);
    setReadings(p.reading);
    setMeaning((m) => {
      if (!p.meaning || p.meaning === "—") return m;
      const t = m.trim();
      return t ? m : p.meaning;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chars.trim() && !meaning.trim()) return;
    const ch = chars.trim();
    let radicalComponents: string[] | undefined;
    try {
      const merged = await fetchKanjiShapeMerged(ch);
      radicalComponents = normalizeRadicalsForStorage(ch, merged);
    } catch {
      /* shapes are optional — ignore lookup failures */
    }
    addKanji({
      chars: ch,
      readings: readings.trim(),
      meaning: meaning.trim(),
      notes: notes.trim(),
      jisho: jishoSnapshot,
      radicalComponents,
    });
    setChars("");
    setReadings("");
    setMeaning("");
    setNotes("");
    setJishoSnapshot(undefined);
  }

  return (
    <form className="add-form" onSubmit={submit}>
      <JishoPicker onPick={applyJisho} />
      <AssistBar value={assist} onChange={setAssist} sectionTitle="Kanji &amp; reading fields" />
      <div className="row">
        <label htmlFor="k-chars">Kanji</label>
        <input
          id="k-chars"
          placeholder="勉強..."
          className="mincho"
          autoComplete="off"
          value={chars}
          onChange={(ev) => setChars(applyTypingAssist(ev.target.value, assist))}
        />
      </div>
      <div className="row">
        <label htmlFor="k-read">Readings</label>
        <input
          id="k-read"
          placeholder="べんきょう..."
          autoComplete="off"
          value={readings}
          onChange={(ev) => setReadings(applyTypingAssist(ev.target.value, assist))}
        />
      </div>
      <div className="row">
        <label htmlFor="k-mean">Meaning</label>
        <textarea
          id="k-mean"
          placeholder="What you want to recall"
          value={meaning}
          onChange={(ev) => setMeaning(ev.target.value)}
        />
      </div>
      <div className="row">
        <label htmlFor="k-notes">Notes</label>
        <textarea id="k-notes" value={notes} onChange={(ev) => setNotes(ev.target.value)} />
      </div>
      <div className="actions">
        <button type="submit" className="btn primary">
          Add kanji entry
        </button>
      </div>
    </form>
  );
}

function kanjiActions(
  k: KanjiEntry,
  remove: (id: string) => void
): React.ReactNode {
  return (
    <div className="card-actions">
      <button
        type="button"
        className="btn ghost"
        title="Kanji · readings · meaning"
        onClick={() =>
          copyLines(
            [
              k.chars,
              k.readings ? `reading: ${k.readings}` : "",
              k.radicalComponents?.length ? `shapes: ${k.radicalComponents.join(" ")}` : "",
              k.meaning,
            ].filter(Boolean),
          )
        }
      >
        Copy all
      </button>
      <button type="button" className="btn ghost" onClick={() => copyLines([k.chars])}>
        Kanji only
      </button>
      <button type="button" className="btn ghost" onClick={() => remove(k.id)}>
        Remove
      </button>
    </div>
  );
}

function KanjiPanel(props: {
  passageFilter: string;
  setPassageFilter: (v: string) => void;
  passageOptions: PassageFilterOption[];
}) {
  const { store, deleteKanji, viewKanji, setViewKanji } = useAppStore();
  const all = store.kanji;
  const list = useMemo(
    () => all.filter((k) => matchesPassageFilter(k, props.passageFilter)),
    [all, props.passageFilter],
  );
  const filteredEmpty = all.length > 0 && list.length === 0;
  const [detail, setDetail] = useState<DetailTarget | null>(null);

  const body =
    list.length === 0 ? (
      filteredEmpty ? (
        <p className="empty">No kanji match this Reader passage filter.</p>
      ) : (
        <p className="empty">No entries yet. Add kanji below; data saves to disk automatically.</p>
      )
    ) : viewKanji === "cards" ? (
      <div className="grid-cards">
        {list.map((k) => (
          <article
            key={k.id}
            className="card-tile card-tile-interactive"
            onClick={(e) => openRowUnlessControl(e, () => setDetail({ kind: "kanji", entry: k }))}
          >
            <div className="big mincho">{k.chars || "—"}</div>
            <div className="meta">{k.readings || "\u00a0"}</div>
            <div className="meaning">{k.meaning || "(no meaning yet)"}</div>
            {k.radicalComponents?.length ? (
              <div className="kanji-shape-preview mincho" title="KRAD shape primitives">
                {k.radicalComponents.slice(0, 10).join(" · ")}
                {k.radicalComponents.length > 10 ? "…" : ""}
              </div>
            ) : null}
            {k.jisho || k.sourcePassageTitle ? (
              <div className="entry-mini-tags">
                {k.sourcePassageTitle ? (
                  <span className="mini-tag passage-tag" title={`Reader passage · ${k.sourcePassageTitle}`}>
                    {k.sourcePassageTitle}
                  </span>
                ) : null}
                {k.jisho ? (
                  <>
                    {k.jisho.jlpt.slice(0, 3).map((t) => (
                      <span key={t} className="mini-tag jlpt">
                        {t.replace(/^jlpt-n(\d)$/i, "N$1")}
                      </span>
                    ))}
                    {k.jisho.is_common ? <span className="mini-tag common">common</span> : null}
                  </>
                ) : null}
              </div>
            ) : null}
            {k.notes ? <div className="meta">{k.notes}</div> : null}
            <p className="card-tap-hint">Click card for dictionary details</p>
            {kanjiActions(k, deleteKanji)}
          </article>
        ))}
      </div>
    ) : viewKanji === "table" ? (
      <table className="data">
        <thead>
          <tr>
            <th>Kanji</th>
            <th>Reading</th>
            <th>Meaning</th>
            <th>Passage</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((k) => (
            <tr
              key={k.id}
              className="data-row-clickable"
              onClick={(e) => openRowUnlessControl(e, () => setDetail({ kind: "kanji", entry: k }))}
            >
              <td className="mincho">{k.chars}</td>
              <td>{k.readings}</td>
              <td>{k.meaning}</td>
              <td className="passage-cell">{k.sourcePassageTitle ?? "—"}</td>
              <td onClick={(e) => e.stopPropagation()}>{kanjiActions(k, deleteKanji)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <div className="compact-list">
        {list.map((k) => (
          <div key={k.id} className="compact-row compact-row-interactive">
            <div
              className="compact-hit"
              onClick={(e) => openRowUnlessControl(e, () => setDetail({ kind: "kanji", entry: k }))}
            >
              <div className="compact-main">
                <span className="mincho">{k.chars}</span> <span>{k.meaning}</span>
              </div>
              <div className="compact-sub">
                {k.readings}
                {k.sourcePassageTitle ? (
                  <>
                    {" "}
                    · <span className="compact-passage">{k.sourcePassageTitle}</span>
                  </>
                ) : null}
              </div>
            </div>
            {kanjiActions(k, deleteKanji)}
          </div>
        ))}
      </div>
    );

  return (
    <div className="panel">
      <EntryDetailModal target={detail} onClose={() => setDetail(null)} />
      <div className="toolbar toolbar-with-passage-filter">
        <ViewToggle value={viewKanji} set={setViewKanji} />
        <PassageFilterSelect
          value={props.passageFilter}
          onChange={props.setPassageFilter}
          options={props.passageOptions}
        />
      </div>
      {body}
      <KanjiForm />
    </div>
  );
}

function VocabForm() {
  const { addVocab } = useAppStore();
  const [assist, setAssist] = useState<AssistMode>("hiragana");
  const [word, setWord] = useState("");
  const [reading, setReading] = useState("");
  const [meaning, setMeaning] = useState("");
  const [notes, setNotes] = useState("");
  const [jishoSnapshot, setJishoSnapshot] = useState<JishoWordSnapshot | undefined>();

  function applyJisho(p: JishoPick) {
    setJishoSnapshot(p.snapshot);
    setWord(p.word);
    setReading(p.reading);
    setMeaning((m) => {
      if (!p.meaning || p.meaning === "—") return m;
      const t = m.trim();
      return t ? m : p.meaning;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!word.trim() && !meaning.trim()) return;
    const w = word.trim();
    let radicalComponents: string[] | undefined;
    try {
      const merged = await fetchKanjiShapeMerged(w);
      radicalComponents = normalizeRadicalsForStorage(w, merged);
    } catch {
      /* shapes are optional — ignore lookup failures */
    }
    addVocab({
      word: w,
      reading: reading.trim(),
      meaning: meaning.trim(),
      notes: notes.trim(),
      jisho: jishoSnapshot,
      radicalComponents,
    });
    setWord("");
    setReading("");
    setMeaning("");
    setNotes("");
    setJishoSnapshot(undefined);
  }

  return (
    <form className="add-form" onSubmit={submit}>
      <JishoPicker onPick={applyJisho} />
      <AssistBar value={assist} onChange={setAssist} sectionTitle="Word &amp; reading fields" />
      <div className="row">
        <label htmlFor="v-word">Word / phrase</label>
        <input
          id="v-word"
          className="mincho"
          autoComplete="off"
          value={word}
          onChange={(ev) => setWord(applyTypingAssist(ev.target.value, assist))}
        />
      </div>
      <div className="row">
        <label htmlFor="v-read">Reading</label>
        <input
          id="v-read"
          autoComplete="off"
          value={reading}
          onChange={(ev) => setReading(applyTypingAssist(ev.target.value, assist))}
        />
      </div>
      <div className="row">
        <label htmlFor="v-mean">Meaning</label>
        <textarea id="v-mean" value={meaning} onChange={(ev) => setMeaning(ev.target.value)} />
      </div>
      <div className="row">
        <label htmlFor="v-notes">Notes</label>
        <textarea id="v-notes" value={notes} onChange={(ev) => setNotes(ev.target.value)} />
      </div>
      <div className="actions">
        <button type="submit" className="btn primary">
          Add vocabulary
        </button>
      </div>
    </form>
  );
}

function vocabActions(v: VocabEntry, remove: (id: string) => void) {
  return (
    <div className="card-actions">
      <button
        type="button"
        className="btn ghost"
        onClick={() =>
          copyLines(
            [
              v.word,
              v.reading ? `reading: ${v.reading}` : "",
              v.radicalComponents?.length ? `shapes: ${v.radicalComponents.join(" ")}` : "",
              v.meaning,
            ].filter(Boolean),
          )
        }
      >
        Copy all
      </button>
      <button type="button" className="btn ghost" onClick={() => copyLines([v.word])}>
        Word only
      </button>
      <button type="button" className="btn ghost" onClick={() => remove(v.id)}>
        Remove
      </button>
    </div>
  );
}

function VocabPanel(props: {
  passageFilter: string;
  setPassageFilter: (v: string) => void;
  passageOptions: PassageFilterOption[];
}) {
  const { store, deleteVocab, viewVocab, setViewVocab } = useAppStore();
  const all = store.vocabulary;
  const list = useMemo(
    () => all.filter((v) => matchesPassageFilter(v, props.passageFilter)),
    [all, props.passageFilter],
  );
  const filteredEmpty = all.length > 0 && list.length === 0;
  const [detail, setDetail] = useState<DetailTarget | null>(null);

  const body =
    list.length === 0 ? (
      filteredEmpty ? (
        <p className="empty">No vocabulary matches this Reader passage filter.</p>
      ) : (
        <p className="empty">No vocabulary yet. Entries share the same study queue when due.</p>
      )
    ) : viewVocab === "cards" ? (
      <div className="grid-cards">
        {list.map((v) => (
          <article
            key={v.id}
            className="card-tile card-tile-interactive"
            onClick={(e) => openRowUnlessControl(e, () => setDetail({ kind: "vocabulary", entry: v }))}
          >
            <div className="big mincho">{v.word || "—"}</div>
            <div className="meta">{v.reading || "\u00a0"}</div>
            <div className="meaning">{v.meaning || "(no meaning)"}</div>
            {v.radicalComponents?.length ? (
              <div className="kanji-shape-preview mincho" title="KRAD shape primitives">
                {v.radicalComponents.slice(0, 10).join(" · ")}
                {v.radicalComponents.length > 10 ? "…" : ""}
              </div>
            ) : null}
            {v.jisho || v.sourcePassageTitle ? (
              <div className="entry-mini-tags">
                {v.sourcePassageTitle ? (
                  <span className="mini-tag passage-tag" title={`Reader passage · ${v.sourcePassageTitle}`}>
                    {v.sourcePassageTitle}
                  </span>
                ) : null}
                {v.jisho ? (
                  <>
                    {v.jisho.jlpt.slice(0, 3).map((t) => (
                      <span key={t} className="mini-tag jlpt">
                        {t.replace(/^jlpt-n(\d)$/i, "N$1")}
                      </span>
                    ))}
                    {v.jisho.is_common ? <span className="mini-tag common">common</span> : null}
                  </>
                ) : null}
              </div>
            ) : null}
            {v.notes ? <div className="meta">{v.notes}</div> : null}
            <p className="card-tap-hint">Click card for dictionary details</p>
            {vocabActions(v, deleteVocab)}
          </article>
        ))}
      </div>
    ) : viewVocab === "table" ? (
      <table className="data">
        <thead>
          <tr>
            <th>Word</th>
            <th>Reading</th>
            <th>Meaning</th>
            <th>Passage</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((v) => (
            <tr
              key={v.id}
              className="data-row-clickable"
              onClick={(e) => openRowUnlessControl(e, () => setDetail({ kind: "vocabulary", entry: v }))}
            >
              <td className="mincho">{v.word}</td>
              <td>{v.reading}</td>
              <td>{v.meaning}</td>
              <td className="passage-cell">{v.sourcePassageTitle ?? "—"}</td>
              <td onClick={(e) => e.stopPropagation()}>{vocabActions(v, deleteVocab)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <div className="compact-list">
        {list.map((v) => (
          <div key={v.id} className="compact-row compact-row-interactive">
            <div
              className="compact-hit"
              onClick={(e) => openRowUnlessControl(e, () => setDetail({ kind: "vocabulary", entry: v }))}
            >
              <div className="compact-main">
                <span className="mincho">{v.word}</span> <span>{v.meaning}</span>
              </div>
              <div className="compact-sub">
                {v.reading}
                {v.sourcePassageTitle ? (
                  <>
                    {" "}
                    · <span className="compact-passage">{v.sourcePassageTitle}</span>
                  </>
                ) : null}
              </div>
            </div>
            {vocabActions(v, deleteVocab)}
          </div>
        ))}
      </div>
    );

  return (
    <div className="panel">
      <EntryDetailModal target={detail} onClose={() => setDetail(null)} />
      <div className="toolbar toolbar-with-passage-filter">
        <ViewToggle value={viewVocab} set={setViewVocab} />
        <PassageFilterSelect
          value={props.passageFilter}
          onChange={props.setPassageFilter}
          options={props.passageOptions}
        />
      </div>
      {body}
      <VocabForm />
    </div>
  );
}

type DueCard =
  | { kind: "kanji"; entry: KanjiEntry }
  | { kind: "vocabulary"; entry: VocabEntry };

function dueFront(c: DueCard): string {
  return c.kind === "kanji" ? c.entry.chars : c.entry.word;
}

function dueReading(c: DueCard): string {
  return c.kind === "kanji" ? c.entry.readings : c.entry.reading;
}

function dueBack(c: DueCard, showRomaji: boolean): ReactNode {
  const notes = c.entry.notes;
  const passage = c.entry.sourcePassageTitle?.trim();
  const reading = (dueReading(c) || "").trim();
  const romajiLine = showRomaji && reading ? readingToRomajiLine(reading) : null;
  return (
    <>
      <div className="study-reading">{reading || "(no reading saved)"}</div>
      {romajiLine ? <div className="study-romaji">{romajiLine}</div> : null}
      <div className="study-back">{c.entry.meaning || "(no meaning saved)"}</div>
      {c.entry.radicalComponents?.length ? (
        <div className="study-shapes" aria-label="Shape parts (KRAD)">
          {c.entry.radicalComponents.map((p) => (
            <span key={p} className="study-shape mincho">
              {p}
            </span>
          ))}
        </div>
      ) : null}
      {passage ? (
        <div className="small-hint study-passage-hint">
          Reader passage · {passage}
        </div>
      ) : null}
      {notes ? <div className="small-hint">{notes}</div> : null}
    </>
  );
}

function shuffleInPlace<T>(arr: T[]) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j]!;
    arr[j] = t!;
  }
}

type QueueScope = "due" | "all";
type DeckFilter = "both" | "kanji" | "vocabulary";

function buildStudyQueue(
  store: Store,
  now: Date,
  scope: QueueScope,
  deckFilter: DeckFilter,
  passageFilter: string,
): DueCard[] {
  const t = now.getTime();
  const out: DueCard[] = [];
  const dueOnly = scope === "due";
  const wantKanji = deckFilter !== "vocabulary";
  const wantVocab = deckFilter !== "kanji";

  if (wantKanji) {
    for (const k of store.kanji) {
      if (!matchesPassageFilter(k, passageFilter)) continue;
      const dueTs = Date.parse(store.srsMap[srsKey("kanji", k.id)]?.due ?? "");
      const isDue = !Number.isFinite(dueTs) || dueTs <= t;
      if (!dueOnly || isDue) out.push({ kind: "kanji", entry: k });
    }
  }
  if (wantVocab) {
    for (const v of store.vocabulary) {
      if (!matchesPassageFilter(v, passageFilter)) continue;
      const dueTs = Date.parse(store.srsMap[srsKey("vocabulary", v.id)]?.due ?? "");
      const isDue = !Number.isFinite(dueTs) || dueTs <= t;
      if (!dueOnly || isDue) out.push({ kind: "vocabulary", entry: v });
    }
  }
  out.sort(
    (a, b) =>
      Date.parse(store.srsMap[srsKey(a.kind, a.entry.id)]?.due ?? "") -
      Date.parse(store.srsMap[srsKey(b.kind, b.entry.id)]?.due ?? "")
  );
  shuffleInPlace(out);
  return out;
}

function useStudyQueue(now: Date, scope: QueueScope, deckFilter: DeckFilter, passageFilter: string) {
  const { store } = useAppStore();
  return useMemo(
    () => buildStudyQueue(store, now, scope, deckFilter, passageFilter),
    [store, now, scope, deckFilter, passageFilter],
  );
}

function countItemsInDeck(store: Store, deckFilter: DeckFilter, passageFilter: string): number {
  let n = 0;
  if (deckFilter !== "vocabulary") {
    for (const k of store.kanji) {
      if (matchesPassageFilter(k, passageFilter)) n += 1;
    }
  }
  if (deckFilter !== "kanji") {
    for (const v of store.vocabulary) {
      if (matchesPassageFilter(v, passageFilter)) n += 1;
    }
  }
  return n;
}

function StudyPanel(props: {
  passageFilter: string;
  setPassageFilter: (v: string) => void;
  passageOptions: PassageFilterOption[];
}) {
  const { gradeDeckItem, store, resetSrs } = useAppStore();
  const [scope, setScope] = useState<QueueScope>("due");
  const [deckFilter, setDeckFilter] = useState<DeckFilter>("both");
  const [updateSchedule, setUpdateSchedule] = useState(true);
  const [showRomajiOnReveal, setShowRomajiOnReveal] = useState(() => getStoredStudyShowRomaji());
  const [now, setNow] = useState(() => new Date());
  const queue = useStudyQueue(now, scope, deckFilter, props.passageFilter);

  const [ix, setIx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);

  const current = queue[ix] ?? null;

  const entryDetailModal = (
    <EntryDetailModal target={detailTarget} onClose={() => setDetailTarget(null)} />
  );

  const totalInDeck = useMemo(
    () => countItemsInDeck(store, deckFilter, props.passageFilter),
    [store, deckFilter, props.passageFilter],
  );

  useEffect(() => {
    setIx((i) => Math.min(i, Math.max(queue.length - 1, 0)));
  }, [queue.length]);

  useEffect(() => {
    setIx(0);
    setRevealed(false);
    setDetailTarget(null);
  }, [scope, deckFilter, props.passageFilter]);

  useEffect(() => {
    persistStudyShowRomaji(showRomajiOnReveal);
  }, [showRomajiOnReveal]);

  function reshuffleStamp() {
    setNow(new Date());
    setIx(0);
    setRevealed(false);
    setDetailTarget(null);
  }

  function confirmReset(who: string, run: () => void) {
    if (
      window.confirm(
        `Reset spaced-repetition for ${who}? Every matching card becomes due immediately with cleared progress (ease back to baseline). Cannot undo beyond restoring data/store.json.`
      )
    ) {
      run();
      reshuffleStamp();
    }
  }

  const filteredActive = Boolean(props.passageFilter);

  const emptyMessage =
    totalInDeck === 0 ? (
      filteredActive ? (
        <p className="empty">Nothing in this deck for the selected Reader passage filter.</p>
      ) : (
        <p className="empty">Nothing in this deck yet — add kanji or vocabulary first.</p>
      )
    ) : scope === "due" ? (
      <>
        <p className="empty">Nothing is due right now — you are caught up.</p>
        <p className="small-hint">
          Switch <strong>Queue</strong> to <strong>Cram · all cards</strong> to review anyway, or use{" "}
          <strong>Reset SRS</strong> below to pull everything forward.
          {filteredActive ? (
            <>
              {" "}
              Clear or change <strong>Reader passage</strong> if this filter hides your due cards.
            </>
          ) : null}
        </p>
      </>
    ) : (
      <p className="empty">Queue empty (unexpected).</p>
    );

  const controlsProps = {
    scope,
    setScope,
    deckFilter,
    setDeckFilter,
    passageFilter: props.passageFilter,
    setPassageFilter: props.setPassageFilter,
    passageOptions: props.passageOptions,
    updateSchedule,
    setUpdateSchedule,
    showRomajiOnReveal,
    setShowRomajiOnReveal,
    onReset: confirmReset,
    resetSrs,
  };

  if (queue.length === 0) {
    return (
      <>
        {entryDetailModal}
        <StudyShell controls={<StudyControlsInline {...controlsProps} />}>{emptyMessage}</StudyShell>
      </>
    );
  }

  if (!current) {
    return (
      <>
        {entryDetailModal}
        <StudyShell controls={<StudyControlsInline {...controlsProps} />}>
          <p className="empty">Queue updated — reloading.</p>
          <button type="button" className="btn ghost" style={{ margin: "1rem auto", display: "block" }} onClick={reshuffleStamp}>
            Reload queue
          </button>
        </StudyShell>
      </>
    );
  }

  function advance() {
    setDetailTarget(null);
    if (ix + 1 >= queue.length) {
      reshuffleStamp();
    } else {
      setIx((i) => i + 1);
      setRevealed(false);
    }
  }

  function grade(q: number) {
    if (!current) return;
    if (updateSchedule) gradeDeckItem(current.kind, current.entry.id, q);
    advance();
  }

  const srs = store.srsMap[srsKey(current.kind, current.entry.id)];
  const srsHint =
    updateSchedule && srs ? `Ease ${srs.ease.toFixed(2)} · rep ${srs.repetitions}` : !updateSchedule ? "Practice mode — SRS frozen" : "";

  const queueLabel =
    scope === "due" ? `${queue.length} due` : `${queue.length} cards (cram)`;

  return (
    <>
      {entryDetailModal}
      <StudyShell controls={<StudyControlsInline {...controlsProps} />}>
      <div className="toolbar study-session-bar">
        <span className="session-meta">
          {queueLabel}
          {" · "}
          card {ix + 1}/{queue.length}
          {srsHint ? ` · ${srsHint}` : ""}
        </span>
        <button type="button" className="btn ghost" onClick={reshuffleStamp}>
          Shuffle &amp; refresh
        </button>
      </div>

      <div className="study-card-wrap">
        {revealed ? (
          <button
            type="button"
            className="btn ghost study-detail-trigger"
            aria-label="Open full entry details"
            title="Full entry, Jisho snapshot, and shape components"
            onClick={() =>
              setDetailTarget(
                current.kind === "kanji"
                  ? { kind: "kanji", entry: current.entry }
                  : { kind: "vocabulary", entry: current.entry },
              )
            }
          >
            <span className="study-detail-trigger-glyph" aria-hidden>
              ⓘ
            </span>
          </button>
        ) : null}
        <button
          type="button"
          className={`study-card mincho`}
          aria-label={revealed ? "Hide answer" : "Reveal answer"}
          onClick={() => setRevealed((r) => !r)}
        >
          {!revealed ? (
            <>
              <div className="study-front">{dueFront(current)}</div>
              <div className="small-hint">{current.kind === "kanji" ? "Kanji" : "Vocabulary"} · tap to reveal</div>
            </>
          ) : (
            <>
              <div className="study-front" style={{ fontSize: "2rem", marginBottom: "0.25rem" }}>
                {dueFront(current)}
              </div>
              {dueBack(current, showRomajiOnReveal)}
            </>
          )}
        </button>
      </div>

      {!revealed ? null : updateSchedule ? (
        <>
          <div className="grades full">
            <button type="button" onClick={() => grade(2)}>
              Again
            </button>
            <button type="button" onClick={() => grade(3)}>
              Hard
            </button>
            <button type="button" onClick={() => grade(4)}>
              Good
            </button>
            <button type="button" onClick={() => grade(5)}>
              Easy
            </button>
          </div>
          <div className="small-hint">Updates your schedule in data/store.json (debounced).</div>
        </>
      ) : (
        <>
          <div className="grades practice-next">
            <button type="button" className="btn primary stretch" onClick={() => advance()}>
              Next card
            </button>
          </div>
          <div className="small-hint">Temporary session — the spaced-repetition map is unchanged.</div>
        </>
      )}
    </StudyShell>
    </>
  );
}

type StudyControlsProps = {
  scope: QueueScope;
  setScope: (s: QueueScope) => void;
  deckFilter: DeckFilter;
  setDeckFilter: (f: DeckFilter) => void;
  passageFilter: string;
  setPassageFilter: (v: string) => void;
  passageOptions: PassageFilterOption[];
  updateSchedule: boolean;
  setUpdateSchedule: (v: boolean) => void;
  showRomajiOnReveal: boolean;
  setShowRomajiOnReveal: (v: boolean) => void;
  onReset: (who: string, run: () => void) => void;
  resetSrs: (scope: "all" | "kanji" | "vocabulary") => void;
};

function StudyControlsInline(props: StudyControlsProps) {
  return (
    <section className="study-controls" aria-label="Study session controls">
      <div className="study-controls-rows">
        <div className="study-controls-row">
          <span className="study-controls-label">Queue</span>
          <div className="assist-toggle compact">
            <button
              type="button"
              className={props.scope === "due" ? "on" : ""}
              onClick={() => props.setScope("due")}
            >
              Due only
            </button>
            <button
              type="button"
              className={props.scope === "all" ? "on" : ""}
              onClick={() => props.setScope("all")}
            >
              Cram · all cards
            </button>
          </div>
        </div>
        <div className="study-controls-row">
          <span className="study-controls-label">Deck</span>
          <div className="assist-toggle compact">
            {(
              [
                ["both", "Mixed"],
                ["kanji", "Kanji"],
                ["vocabulary", "Vocab"],
              ] as const
            ).map(([id, lab]) => (
              <button
                key={id}
                type="button"
                className={props.deckFilter === id ? "on" : ""}
                onClick={() => props.setDeckFilter(id)}
              >
                {lab}
              </button>
            ))}
          </div>
        </div>
        <div className="study-controls-row study-controls-row-passage">
          <PassageFilterSelect
            value={props.passageFilter}
            onChange={props.setPassageFilter}
            options={props.passageOptions}
          />
        </div>
        <label className="study-practice-row">
          <input
            type="checkbox"
            checked={props.updateSchedule}
            onChange={(ev) => props.setUpdateSchedule(ev.target.checked)}
          />
          <span>Apply grades to spaced-repetition schedule</span>
        </label>
        <span className="field-hint" style={{ margin: 0 }}>
          Uncheck for a disposable run-through — same queue rules, no writes to SRS (until you turn it back on).
        </span>
        <label className="study-practice-row">
          <input
            type="checkbox"
            checked={props.showRomajiOnReveal}
            onChange={(ev) => props.setShowRomajiOnReveal(ev.target.checked)}
          />
          <span>Show Hepburn romaji under reading</span>
        </label>
        <span className="field-hint" style={{ margin: 0 }}>
          Uses wanakana when your reading includes kana. Omits the extra line when it is already Latin-only.
        </span>
      </div>
      <StudyResetRow onReset={props.onReset} resetSrs={props.resetSrs} />
    </section>
  );
}


function StudyShell(props: { controls: ReactNode; children: ReactNode }) {
  return (
    <div className="panel study-wrap">
      <div className="study-layout">
        <aside className="study-sidebar">{props.controls}</aside>
        <div className="study-main">{props.children}</div>
      </div>
    </div>
  );
}

function StudyResetRow(props: Pick<StudyControlsProps, "onReset" | "resetSrs">) {
  return (
    <div className="study-reset-row">
      <span className="study-controls-label">Reset SRS</span>
      <button
        type="button"
        className="btn btn-warn ghost"
        onClick={() =>
          props.onReset("every kanji and vocabulary card", () => props.resetSrs("all"))
        }
      >
        All
      </button>
      <button
        type="button"
        className="btn btn-warn ghost"
        onClick={() => props.onReset("all kanji cards", () => props.resetSrs("kanji"))}
      >
        Kanji only
      </button>
      <button
        type="button"
        className="btn btn-warn ghost"
        onClick={() =>
          props.onReset("all vocabulary cards", () => props.resetSrs("vocabulary"))
        }
      >
        Vocabulary only
      </button>
    </div>
  );
}

function AppInner() {
  const { saving, dirty, saveError, loadError, flushSave, store } = useAppStore();
  const [tab, setTab] = useState<Tab>("kanji");
  const [uiTheme, setUiTheme] = useState<UiThemeId>(() => getStoredUiTheme());
  const [passageFilter, setPassageFilter] = useState("");
  const [passageLibrary, setPassageLibrary] = useState<Passage[]>([]);

  useEffect(() => {
    applyUiThemeToDocument(uiTheme);
    persistUiTheme(uiTheme);
  }, [uiTheme]);

  useEffect(() => {
    void loadPassages()
      .then(setPassageLibrary)
      .catch(() => setPassageLibrary([]));
  }, []);

  const passageFilterOptions = useMemo(
    () => buildPassageFilterOptions(store, passageLibrary),
    [store, passageLibrary],
  );

  const dueCount = useMemo(() => {
    const t = Date.now();
    let n = 0;
    for (const k of store.kanji) {
      const d = Date.parse(store.srsMap[srsKey("kanji", k.id)]?.due ?? "");
      if (!Number.isFinite(d) || d <= t) n += 1;
    }
    for (const v of store.vocabulary) {
      const d = Date.parse(store.srsMap[srsKey("vocabulary", v.id)]?.due ?? "");
      if (!Number.isFinite(d) || d <= t) n += 1;
    }
    return n;
  }, [store]);

  return (
    <div className={`app-shell${tab === "reader" ? " app-shell-reader" : ""}`}>
      <header className="top">
        <div className="top-brand">
          <h1>Japanese · local vault</h1>
          <p className="sub">Kanji, vocabulary, and reviews — everything stays under this folder.</p>
        </div>
        <div className="top-actions">
          <ThemePicker value={uiTheme} onChange={setUiTheme} />
          <div className="status-pill" title="data/store.json">
            {loadError ? "Load error" : saving ? "Saving…" : dirty ? "Pending save" : "Saved"}
            {typeof dueCount === "number" ? ` · ${dueCount} due` : ""}
          </div>
        </div>
      </header>
      {loadError ? <div className="error-banner">Could not load store: {loadError}</div> : null}
      {saveError ? (
        <div className="error-banner">
          Save failed: {saveError}{" "}
          <button type="button" className="btn primary" onClick={() => void flushSave()}>
            Retry
          </button>
        </div>
      ) : null}

      <nav className="tabs" aria-label="Main">
        {(
          [
            ["kanji", "Kanji"],
            ["vocabulary", "Vocabulary"],
            ["study", `Study${dueCount ? ` (${dueCount})` : ""}`],
            ["reader", "Reader"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {tab === "kanji" ? (
        <KanjiPanel
          passageFilter={passageFilter}
          setPassageFilter={setPassageFilter}
          passageOptions={passageFilterOptions}
        />
      ) : null}
      {tab === "vocabulary" ? (
        <VocabPanel
          passageFilter={passageFilter}
          setPassageFilter={setPassageFilter}
          passageOptions={passageFilterOptions}
        />
      ) : null}
      {tab === "study" ? (
        <StudyPanel
          passageFilter={passageFilter}
          setPassageFilter={setPassageFilter}
          passageOptions={passageFilterOptions}
        />
      ) : null}
      {tab === "reader" ? <PassageReaderTab /> : null}
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <AppInner />
    </StoreProvider>
  );
}
