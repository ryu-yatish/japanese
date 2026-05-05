import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { DeckKind, KanjiEntry, Store, VocabEntry } from "./types";
import { freshSrs, srsKey } from "./types";
import { gradeCard } from "./srs";
import { loadStore, saveStore } from "./api";

export type ViewMode = "cards" | "table" | "compact";

interface AppStateCtx {
  store: Store;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  loadError: string | null;
  viewKanji: ViewMode;
  viewVocab: ViewMode;
  setViewKanji: (m: ViewMode) => void;
  setViewVocab: (m: ViewMode) => void;
  addKanji: (draft: Omit<KanjiEntry, "id" | "createdAt">) => void;
  addVocab: (draft: Omit<VocabEntry, "id" | "createdAt">) => void;
  deleteKanji: (id: string) => void;
  deleteVocab: (id: string) => void;
  updateKanji: (id: string, patch: Partial<Omit<KanjiEntry, "id" | "createdAt">>) => void;
  updateVocab: (id: string, patch: Partial<Omit<VocabEntry, "id" | "createdAt">>) => void;
  flushSave: () => Promise<void>;
  gradeDeckItem: (kind: DeckKind, id: string, quality: number) => void;
  resetSrs: (scope: "all" | "kanji" | "vocabulary") => void;
}

const Ctx = createContext<AppStateCtx | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<Store>({
    kanji: [],
    vocabulary: [],
    srsMap: {},
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewKanji, setViewKanji] = useState<ViewMode>("cards");
  const [viewVocab, setViewVocab] = useState<ViewMode>("cards");

  useEffect(() => {
    loadStore()
      .then(setStore)
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  const flushSave = useCallback(async () => {
    setSaveError(null);
    setSaving(true);
    try {
      await saveStore(store);
      setDirty(false);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }, [store]);

  useEffect(() => {
    if (!dirty) return;
    const id = window.setTimeout(() => void flushSave(), 450);
    return () => window.clearTimeout(id);
  }, [dirty, flushSave]);

  const patch = useCallback((updater: (s: Store) => Store) => {
    setStore((prev) => updater(prev));
    setDirty(true);
  }, []);

  const addKanji = useCallback(
    (draft: Omit<KanjiEntry, "id" | "createdAt">) => {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      patch((s) => {
        const next = { ...s, kanji: [...s.kanji, { ...draft, id, createdAt }] };
        next.srsMap = { ...next.srsMap, [srsKey("kanji", id)]: freshSrs() };
        return next;
      });
    },
    [patch]
  );

  const addVocab = useCallback(
    (draft: Omit<VocabEntry, "id" | "createdAt">) => {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      patch((s) => {
        const next = {
          ...s,
          vocabulary: [...s.vocabulary, { ...draft, id, createdAt }],
        };
        next.srsMap = { ...next.srsMap, [srsKey("vocabulary", id)]: freshSrs() };
        return next;
      });
    },
    [patch]
  );

  const deleteKanji = useCallback(
    (id: string) => {
      patch((s) => {
        const srsMap = { ...s.srsMap };
        delete srsMap[srsKey("kanji", id)];
        return { ...s, kanji: s.kanji.filter((k) => k.id !== id), srsMap };
      });
    },
    [patch]
  );

  const updateKanji = useCallback(
    (id: string, upd: Partial<Omit<KanjiEntry, "id" | "createdAt">>) => {
      patch((s) => ({
        ...s,
        kanji: s.kanji.map((k) => (k.id === id ? { ...k, ...upd } : k)),
      }));
    },
    [patch]
  );

  const updateVocab = useCallback(
    (id: string, upd: Partial<Omit<VocabEntry, "id" | "createdAt">>) => {
      patch((s) => ({
        ...s,
        vocabulary: s.vocabulary.map((v) => (v.id === id ? { ...v, ...upd } : v)),
      }));
    },
    [patch]
  );

  const deleteVocab = useCallback(
    (id: string) => {
      patch((s) => {
        const srsMap = { ...s.srsMap };
        delete srsMap[srsKey("vocabulary", id)];
        return {
          ...s,
          vocabulary: s.vocabulary.filter((v) => v.id !== id),
          srsMap,
        };
      });
    },
    [patch]
  );

  const gradeDeckItem = useCallback(
    (kind: DeckKind, id: string, quality: number) => {
      const key = srsKey(kind, id);
      patch((s) => {
        const prev = s.srsMap[key] ?? freshSrs();
        const nextCard = gradeCard(prev, quality);
        return { ...s, srsMap: { ...s.srsMap, [key]: nextCard } };
      });
    },
    [patch]
  );

  const resetSrs = useCallback(
    (scope: "all" | "kanji" | "vocabulary") => {
      patch((s) => {
        const nextMap = { ...s.srsMap };
        const applyKanji = scope === "all" || scope === "kanji";
        const applyVocab = scope === "all" || scope === "vocabulary";
        if (applyKanji) {
          for (const k of s.kanji) {
            nextMap[srsKey("kanji", k.id)] = freshSrs();
          }
        }
        if (applyVocab) {
          for (const v of s.vocabulary) {
            nextMap[srsKey("vocabulary", v.id)] = freshSrs();
          }
        }
        return { ...s, srsMap: nextMap };
      });
    },
    [patch]
  );

  const value = useMemo(
    (): AppStateCtx => ({
      store,
      dirty,
      saving,
      saveError,
      loadError,
      viewKanji,
      viewVocab,
      setViewKanji,
      setViewVocab,
      addKanji,
      addVocab,
      deleteKanji,
      deleteVocab,
      updateKanji,
      updateVocab,
      flushSave,
      gradeDeckItem,
      resetSrs,
    }),
    [
      store,
      dirty,
      saving,
      saveError,
      loadError,
      viewKanji,
      viewVocab,
      addKanji,
      addVocab,
      deleteKanji,
      deleteVocab,
      updateKanji,
      updateVocab,
      flushSave,
      gradeDeckItem,
      resetSrs,
    ]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppStore(): AppStateCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("StoreProvider missing");
  return v;
}
