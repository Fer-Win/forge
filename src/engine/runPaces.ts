import type { RunType } from '../data/types';

/**
 * Pace guide. Everything is derived from the current 5K time, so it moves as the runner improves.
 * Baseline from the running handoff (15 Dec 2026): 5K about 35:00 (7:00/km), goal under 30:00 (6:00/km).
 */
export const DEFAULT_FIVE_K_SEC = 35 * 60;
export const GOAL_FIVE_K_SEC = 30 * 60;

export type PaceRange = [number, number];

/** Current 5K pace in sec/km. */
export const fiveKPace = (fiveKSec: number) => fiveKSec / 5;

/** Pace ranges in sec/km, [fast end, slow end]. At 35:00: easy 7:50-8:30, tempo 7:10-7:25, reps 5:10-5:20. */
export function paceGuide(fiveKSec: number): Record<'easy' | 'tempo' | 'rep', PaceRange> {
  const p = fiveKPace(fiveKSec);
  return {
    easy: [Math.round(p + 50), Math.round(p + 90)],
    tempo: [Math.round(p + 10), Math.round(p + 25)],
    rep: [Math.round(p - 110), Math.round(p - 100)],
  };
}

/** Seconds a rep of `metres` takes at the middle of the rep range, rounded to 5 s. */
export function repSeconds(metres: number, fiveKSec: number): number {
  const [a, b] = paceGuide(fiveKSec).rep;
  return Math.round(((metres / 1000) * ((a + b) / 2)) / 5) * 5;
}

/** Remaining gap to the goal, as sec/km and as a share of the way there (0..1). */
export function goalGap(fiveKSec: number): { secPerKm: number; progress: number } {
  const gapSec = Math.max(0, fiveKSec - GOAL_FIVE_K_SEC);
  const start = DEFAULT_FIVE_K_SEC - GOAL_FIVE_K_SEC;
  return { secPerKm: gapSec / 5, progress: Math.min(1, Math.max(0, 1 - gapSec / start)) };
}

export const isQuality = (t: RunType) => t === 'intervals' || t === 'tempo' || t === 'long';
