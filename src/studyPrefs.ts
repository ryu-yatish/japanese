const SHOW_ROMAJI_KEY = "jp-study-show-romaji";

/** Default true so reveals include Hepburn romaji when optional conversion applies. */
export function getStoredStudyShowRomaji(): boolean {
  try {
    const v = localStorage.getItem(SHOW_ROMAJI_KEY);
    if (v === null) return true;
    return v === "1";
  } catch {
    return true;
  }
}

export function persistStudyShowRomaji(show: boolean) {
  try {
    localStorage.setItem(SHOW_ROMAJI_KEY, show ? "1" : "0");
  } catch {
    /* ignore */
  }
}
