import type { RunLog, RunType, Session, Workout } from '../data/types';
import { diffDays } from '../lib/dates';
import { isLegs } from './muscles';
import { isQuality } from './runPaces';

export interface Readiness {
  /** go = run as planned; easy = swap a hard session for an easy run; rest = do not run today. */
  level: 'go' | 'easy' | 'rest';
  /** Do not progress the programme this week (offer "repeat this week"). */
  hold: boolean;
  reasons: string[];
}

export interface ReadinessInput {
  today: string;
  type: RunType;
  runs: RunLog[];
  sessions: Session[];
  workouts: Map<string, Workout>;
}

/**
 * Soft guard rails from the coaching notes: never prescribe a hard run on tired or painful legs,
 * keep hard runs away from leg day (48 h), and hold progression after heavy legs before adding volume.
 */
export function runReadiness(input: ReadinessInput): Readiness {
  const { today, type, runs, sessions, workouts } = input;
  const reasons: string[] = [];
  let level: Readiness['level'] = 'go';
  let hold = false;

  const last = [...runs].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))[0];
  const since = last ? diffDays(last.date, today) : null;

  if (last && since !== null && since >= 0 && since <= 7 && last.legs === 'pain') {
    return {
      level: 'rest', hold: true,
      reasons: ['Your last run ended with leg pain. Rest today. If it is sharp or keeps coming back, get it checked before running again.'],
    };
  }

  if (last && since !== null && since >= 0 && since <= 5 && (last.legs === 'heavy' || last.endedEarly)) {
    hold = true;
    if (isQuality(type)) level = 'easy';
    reasons.push(
      isQuality(type)
        ? 'Your last run left your legs heavy. Keep today easy and hold your progress for now.'
        : 'Your last run left your legs heavy. Keep this one extra easy and take walk breaks early.',
    );
  }

  const legDay = sessions
    .filter((s) => {
      const w = workouts.get(s.workoutId);
      const d = diffDays(s.date, today);
      return !!w && isLegs(w) && d >= 0 && d <= 2;
    })
    .map((s) => diffDays(s.date, today))
    .sort((a, b) => a - b)[0];
  if (legDay !== undefined && isQuality(type)) {
    if (level === 'go') level = 'easy';
    reasons.push(
      legDay === 0 ? 'You trained legs today.' : `Leg day was ${legDay === 1 ? 'yesterday' : '2 days ago'}. Hard running this soon is likely to feel heavy.`,
    );
  }
  return { level, hold, reasons };
}
