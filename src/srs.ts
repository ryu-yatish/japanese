import type { SrsCard } from "./types";

/** SuperMemo 2-like schedule. Qualities: Again≈2, Hard=3, Good=4, Easy=5 */
export function gradeCard(card: SrsCard, quality: number, now = new Date()): SrsCard {
  const q = Math.max(0, Math.min(5, quality));
  let EF = card.ease;
  let n = card.repetitions;
  const I = card.intervalDays;

  if (q < 3) {
    n = 0;
    EF = Math.max(1.3, EF - 0.2);
    const due = new Date(now.getTime() + 12 * 60 * 1000);
    return { ease: EF, repetitions: n, intervalDays: I, due: due.toISOString() };
  }

  EF = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (EF < 1.3) EF = 1.3;

  n += 1;
  let newInterval: number;
  if (n === 1) newInterval = 1;
  else if (n === 2) newInterval = 6;
  else newInterval = Math.max(1, Math.round(I * EF));

  const dueDate = clipToReasonableHour(now, newInterval);
  return {
    ease: EF,
    repetitions: n,
    intervalDays: newInterval,
    due: dueDate.toISOString(),
  };
}

function clipToReasonableHour(from: Date, addDays: number): Date {
  const d = new Date(from.getTime());
  d.setHours(9, 0, 0, 0);
  d.setDate(d.getDate() + addDays);
  return d;
}
