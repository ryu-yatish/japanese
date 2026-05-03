import { toHiragana, toKatakana } from "wanakana";

export type AssistMode = "direct" | "hiragana" | "katakana";

export function applyTypingAssist(value: string, mode: AssistMode): string {
  if (mode === "direct") return value;
  if (mode === "hiragana") return toHiragana(value, { IMEMode: true });
  return toKatakana(value, { IMEMode: true });
}
