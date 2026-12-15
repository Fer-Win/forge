import type { RunSegment, RunType } from '../data/types';
import { diffDays, startOfWeek } from '../lib/dates';
import { DEFAULT_FIVE_K_SEC, paceGuide, repSeconds } from './runPaces';

/**
 * Run programme: 8 weeks, repeating. Every 4th week (weeks 4 and 8) is a lighter week.
 * Built for a runner who finishes 5K in about 35 minutes and wants to get under 30:
 *  - Easy runs start as run-walk (6 min run / 1 min walk) and become continuous over the first weeks.
 *  - Intervals use the distances already run (400 m, 500 m), then 600 m and 800 m, always with walking recoveries.
 *  - Run A alternates intervals / tempo (decided by runATypeForWeek in schedule.ts). Run B is an easy run
 *    while the runner is still building, then a long run.
 * Rep and recovery lengths are in minutes and seconds so the timer, voice cues and beeps work without GPS;
 * with GPS on, the distance is shown alongside.
 */
export const PROGRAM_WEEKS = 8;
export type RunGoal = 'none' | '5k' | '10k';

export interface RunSpec {
  type: RunType;
  title: string;
  blurb: string;
  summary: string;
  /** Why this run is in the plan. */
  purpose: string;
  /** How to record it in Strava. */
  tip: string;
  segments: RunSegment[];
  totalSec: number;
  light: boolean;
}

/** Zero-based week of the programme that contains `date`. */
export function programWeek(startDate: string, date: string): number {
  return Math.max(0, Math.floor(diffDays(startOfWeek(startDate), startOfWeek(date)) / 7));
}

export const cyclePos = (week: number) => week % PROGRAM_WEEKS;
export const isLightWeek = (week: number) => cyclePos(week) % 4 === 3;
/** How many harder weeks have come before this one in the cycle (drives progression). */
export const level = (week: number) => {
  const c = cyclePos(week);
  return c - Math.floor(c / 4);
};
/** Level used for sizing a run: a lighter week steps back two rungs. */
const rung = (week: number) => (isLightWeek(week) ? Math.max(0, level(week) - 2) : level(week));

const min = (m: number) => m * 60;
const seg = (label: string, kind: RunSegment['kind'], durSec: number, pace?: [number, number]): RunSegment => ({
  label, kind, durSec, ...(pace ? { pace } : {}),
});
const total = (s: RunSegment[]) => s.reduce((t, x) => t + x.durSec, 0);
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

// Run blocks (minutes) for the easy run, by rung. Early rungs are run-walk with 1 minute walks.
const EASY_BLOCKS: number[][] = [[6, 6, 6, 6], [9, 9, 9], [14, 14], [30], [35], [40], [40]];

function easy(week: number, fiveKSec: number): RunSpec {
  const light = isLightWeek(week);
  const pace = paceGuide(fiveKSec).easy;
  const blocks = EASY_BLOCKS[Math.min(rung(week), EASY_BLOCKS.length - 1)]!;
  const segments: RunSegment[] = [];
  blocks.forEach((m, i) => {
    segments.push(seg('Easy run', 'steady', min(m), pace));
    if (i < blocks.length - 1) segments.push(seg('Walk 1 min', 'recovery', 60));
  });
  const runMin = blocks.reduce((a, b) => a + b, 0);
  return {
    type: 'easy', title: 'Easy run', light, segments, totalSec: total(segments),
    blurb: 'Genuinely easy: full sentences, no strain. If you cannot talk, slow down or walk. Finish able to go a little further. Do not chase 6:00/km today.',
    summary: blocks.length > 1 ? `${blocks.length} × ${blocks[0]} min easy, 1 min walks between` : `${runMin} min easy`,
    purpose: 'Builds the aerobic base that a 6:00/km 5K sits on. The talk test is the rule; the pace range is only a guide.',
    tip: 'Strava: record one activity. Check each km split stays inside the easy range.',
  };
}

function tempo(week: number, fiveKSec: number): RunSpec {
  const light = isLightWeek(week);
  const L = rung(week);
  const tempoMin = light ? 8 : Math.min(20, 8 + 2 * L);
  const coolMin = 5;
  const segments = [
    seg('Warm-up', 'warmup', min(10), paceGuide(fiveKSec).easy),
    seg('Tempo', 'work', min(tempoMin), paceGuide(fiveKSec).tempo),
    seg('Cooldown', 'cooldown', min(coolMin)),
  ];
  return {
    type: 'tempo', title: 'Tempo run', light, segments, totalSec: total(segments),
    blurb: 'Comfortably hard: short phrases only, steady effort. Start the tempo a touch slower than feels right and hold it. Sprinting the first minute costs you the last five.',
    summary: `10 min warm-up · ${tempoMin} min tempo · ${coolMin} min cooldown`,
    purpose: 'Practises holding one steady effort, which is exactly the skill a 5K needs. It fixes starting too fast.',
    tip: 'Strava: press Lap when the tempo starts and again when it ends, then compare the two halves.',
  };
}

// Interval ladder by rung: reps, rep distance (m) and walking recovery (s).
const LADDER: { reps: number; m: number; walk: number }[] = [
  { reps: 5, m: 400, walk: 120 },
  { reps: 5, m: 500, walk: 150 },
  { reps: 4, m: 600, walk: 150 },
  { reps: 5, m: 600, walk: 120 },
  { reps: 4, m: 800, walk: 150 },
  { reps: 5, m: 800, walk: 150 },
];
const LIGHT_LADDER = { reps: 4, m: 500, walk: 150 };

function intervals(week: number, fiveKSec: number): RunSpec {
  const light = isLightWeek(week);
  const { reps, m, walk } = light ? LIGHT_LADDER : LADDER[Math.min(rung(week), LADDER.length - 1)]!;
  const repSec = repSeconds(m, fiveKSec);
  const rep = paceGuide(fiveKSec).rep;
  const segments: RunSegment[] = [seg('Warm-up', 'warmup', min(8), paceGuide(fiveKSec).easy)];
  for (let i = 1; i <= reps; i++) {
    segments.push(seg(`Rep ${i} of ${reps} · ${m} m`, 'work', repSec, rep));
    if (i < reps) segments.push(seg('Walk', 'recovery', walk));
  }
  segments.push(seg('Cooldown', 'cooldown', min(5)));
  return {
    type: 'intervals', title: 'Intervals', light, segments, totalSec: total(segments),
    blurb: `${reps} controlled reps of ${m} m (about ${mmss(repSec)} each) with a walk between. Rep 1 should feel a little too easy. If rep ${reps} matches rep 1, you paced it right.`,
    summary: `8 min warm-up · ${reps} × ${m} m (${mmss(repSec)}) / ${mmss(walk)} walk · 5 min cooldown`,
    purpose: 'Short fast reps build speed and running economy. Walking recoveries are fine; steady beats sprinting.',
    tip: 'Strava: press Lap at the start of each rep and again when you start walking.',
  };
}

function long(week: number, goal: RunGoal, fiveKSec: number): RunSpec {
  const light = isLightWeek(week);
  const cap = goal === '5k' ? 60 : 75;
  const base = Math.min(cap, 30 + 5 * level(week));
  const m = light ? Math.max(25, base - 10) : base;
  const segments = [seg('Long run', 'steady', min(m), paceGuide(fiveKSec).easy)];
  return {
    type: 'long', title: 'Long run', light, segments, totalSec: total(segments),
    blurb: 'Slow and steady. Walk breaks are fine. If your legs go heavy, shorten it rather than push on.',
    summary: `${m} min steady`,
    purpose: 'Stretches endurance so that 5K feels short. Only worth doing once the easy run feels comfortable.',
    tip: 'Strava: record one activity. Slower than the easy range is fine.',
  };
}

export function buildRun(type: RunType, week: number, goal: RunGoal = 'none', fiveKSec: number = DEFAULT_FIVE_K_SEC): RunSpec {
  switch (type) {
    case 'easy': return easy(week, fiveKSec);
    case 'tempo': return tempo(week, fiveKSec);
    case 'intervals': return intervals(week, fiveKSec);
    case 'long': return long(week, goal, fiveKSec);
  }
}

/**
 * Run type for a plan slot in a given programme week. `runAType` comes from runATypeForWeek.
 * Run B is an easy run while the runner is still building (first three rungs) and in lighter weeks.
 */
export function typeForSlot(slot: 'A' | 'B', runAType: 'intervals' | 'tempo', week: number): RunType {
  if (slot === 'A') return runAType;
  return isLightWeek(week) || level(week) < 3 ? 'easy' : 'long';
}

export const RUN_TYPES: RunType[] = ['easy', 'tempo', 'intervals', 'long'];
export const RUN_TYPE_LABEL: Record<RunType, string> = {
  easy: 'Easy', tempo: 'Tempo', intervals: 'Intervals', long: 'Long',
};
