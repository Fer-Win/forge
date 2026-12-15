import type { CoachRun, RunLog, RunSegment, RunType, Session, Workout } from '../data/types';
import { startOfWeek } from '../lib/dates';
import { isLegs } from './muscles';
import { GOAL_FIVE_K_SEC, paceGuide } from './runPaces';
import { buildRun, cyclePos, isLightWeek, level, type RunGoal, type RunSpec } from './runPlan';

/**
 * The Claude loop. The app has no server and no account, so it never talks to Claude itself:
 *  1. buildCoachHandoff() writes your progress as text you paste to Claude.
 *  2. Claude answers with a small JSON block (schema below).
 *  3. parseCoachPlan() checks it strictly and the app uses those runs instead of the generated ones.
 */

const TYPES: RunType[] = ['easy', 'tempo', 'intervals', 'long'];
const KINDS: RunSegment['kind'][] = ['warmup', 'work', 'recovery', 'steady', 'cooldown'];
const MAX_RUNS = 8;
const MAX_SEGMENTS = 40;
const MAX_SEG_SEC = 3 * 3600;

export const COACH_SCHEMA = `{
  "forgeRunPlan": 1,
  "runs": [
    {
      "weekOf": "YYYY-MM-DD (the Monday of that week)",
      "type": "easy | tempo | intervals | long",
      "title": "Short name",
      "blurb": "How it should feel and how to pace it",
      "purpose": "Why this run is in the plan",
      "segments": [
        { "label": "Easy run", "kind": "warmup | work | recovery | steady | cooldown", "durSec": 1500, "pace": [470, 510] }
      ]
    }
  ]
}`;

export type ParseResult = { ok: true; runs: CoachRun[] } | { ok: false; error: string };

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && startOfWeek(s) === s;

/** Accepts the JSON block on its own, in a code fence, or inside a reply, and validates everything. */
export function parseCoachPlan(text: string): ParseResult {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return { ok: false, error: 'No JSON block found. Paste the whole JSON from Claude.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(a, b + 1));
  } catch {
    return { ok: false, error: 'That is not valid JSON. Ask Claude to reply with the JSON block only.' };
  }
  const root = raw as { forgeRunPlan?: unknown; runs?: unknown };
  if (root.forgeRunPlan !== 1 || !Array.isArray(root.runs)) return { ok: false, error: 'Not a Forge run plan (missing "forgeRunPlan": 1 or "runs").' };
  if (root.runs.length === 0 || root.runs.length > MAX_RUNS) return { ok: false, error: `Expected 1 to ${MAX_RUNS} runs.` };

  const runs: CoachRun[] = [];
  for (const [i, r0] of root.runs.entries()) {
    const r = r0 as Record<string, unknown>;
    const at = `Run ${i + 1}`;
    if (!isDate(r.weekOf)) return { ok: false, error: `${at}: "weekOf" must be a Monday as YYYY-MM-DD.` };
    if (!TYPES.includes(r.type as RunType)) return { ok: false, error: `${at}: "type" must be easy, tempo, intervals or long.` };
    const segs = r.segments;
    if (!Array.isArray(segs) || segs.length === 0 || segs.length > MAX_SEGMENTS) return { ok: false, error: `${at}: needs 1 to ${MAX_SEGMENTS} segments.` };
    const segments: RunSegment[] = [];
    for (const [j, s0] of segs.entries()) {
      const s = s0 as Record<string, unknown>;
      const sat = `${at}, segment ${j + 1}`;
      if (typeof s.label !== 'string' || !s.label.trim() || s.label.length > 60) return { ok: false, error: `${sat}: "label" is missing or too long.` };
      if (!KINDS.includes(s.kind as RunSegment['kind'])) return { ok: false, error: `${sat}: "kind" must be one of ${KINDS.join(', ')}.` };
      if (typeof s.durSec !== 'number' || !Number.isInteger(s.durSec) || s.durSec < 10 || s.durSec > MAX_SEG_SEC) {
        return { ok: false, error: `${sat}: "durSec" must be whole seconds between 10 and ${MAX_SEG_SEC}.` };
      }
      const seg: RunSegment = { label: s.label.trim(), kind: s.kind as RunSegment['kind'], durSec: s.durSec };
      if (s.pace !== undefined) {
        const p = s.pace;
        if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && n >= 150 && n <= 900) || p[0] > p[1]) {
          return { ok: false, error: `${sat}: "pace" must be [fast, slow] in seconds per km, e.g. [470, 510].` };
        }
        seg.pace = [p[0], p[1]];
      }
      segments.push(seg);
    }
    const text2 = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 400) : fallback);
    runs.push({
      weekOf: r.weekOf, type: r.type as RunType, segments,
      title: text2(r.title, 'Run from Claude'), blurb: text2(r.blurb, ''), purpose: text2(r.purpose, 'Set by your coach.'),
    });
  }
  return { ok: true, runs };
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/** The generated run, or the one Claude wrote for this week and type. */
export function resolveRun(
  type: RunType, week: number, goal: RunGoal, fiveKSec: number, today: string, coachRuns: CoachRun[] | undefined,
): RunSpec & { fromCoach: boolean } {
  const base = buildRun(type, week, goal, fiveKSec);
  const c = coachRuns?.find((r) => r.type === type && r.weekOf === startOfWeek(today));
  if (!c) return { ...base, fromCoach: false };
  const totalSec = c.segments.reduce((t, s) => t + s.durSec, 0);
  return {
    ...base, fromCoach: true, title: c.title, blurb: c.blurb || base.blurb, purpose: c.purpose,
    segments: c.segments, totalSec, summary: `${c.segments.length} segments · ${Math.round(totalSec / 60)} min · from your coach`,
  };
}

export interface HandoffInput {
  today: string;
  fiveKSec: number;
  week: number;
  runs: RunLog[];
  sessions: Session[];
  workouts: Map<string, Workout>;
}

/** Plain-text progress report for pasting to Claude, ending with the request and the reply format. */
export function buildCoachHandoff(i: HandoffInput): string {
  const guide = paceGuide(i.fiveKSec);
  const runs = [...i.runs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const sessions = [...i.sessions].filter((s) => i.today >= s.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
  const pace = (r: [number, number]) => `${mmss(r[0])}-${mmss(r[1])}/km`;
  const lines: string[] = [
    '# Running progress update from my Forge app',
    '',
    `Date: ${i.today}`,
    `Goal: 5K in under ${mmss(GOAL_FIVE_K_SEC)} (6:00/km). Current 5K time: ${mmss(i.fiveKSec)} (${mmss(i.fiveKSec / 5)}/km).`,
    `Plan position: week ${cyclePos(i.week) + 1} of 8, level ${level(i.week) + 1}${isLightWeek(i.week) ? ' (lighter week)' : ''}.`,
    `Current pace guide: easy ${pace(guide.easy)}, tempo ${pace(guide.tempo)}, interval reps ${pace(guide.rep)}.`,
    'Constraints: 2-3 runs and 2-3 gym days a week, walking recoveries are fine, keep most running easy, no hard run near leg day.',
    '',
    '## Recent runs (newest first)',
  ];
  if (runs.length === 0) lines.push('No runs logged yet.');
  for (const r of runs) {
    const km = r.distanceM > 0 ? `${(r.distanceM / 1000).toFixed(2)} km` : 'no distance';
    const p = r.avgPaceSecPerKm > 0 ? `${mmss(r.avgPaceSecPerKm)}/km` : 'no pace';
    lines.push(
      `- ${r.date} ${r.type}: ${mmss(r.durationSec)}, ${km}, ${p}, effort ${r.effort}/10, legs ${r.legs ?? 'not recorded'}${r.endedEarly ? ', stopped early' : ''}${r.notes ? `, notes: ${r.notes}` : ''}`,
    );
  }
  lines.push('', '## Gym sessions (newest first)');
  if (sessions.length === 0) lines.push('None logged.');
  for (const s of sessions) {
    const w = i.workouts.get(s.workoutId);
    lines.push(`- ${s.date} ${w?.name ?? s.workoutId}${w && isLegs(w) ? ' (legs)' : ''}, ${s.status}`);
  }
  lines.push(
    '',
    '## What I need',
    'Act as my running coach. Look at how the last runs went, especially heavy legs, stopped-early runs and effort. Then write my runs for the next 1-2 weeks. Progress distance or intensity gradually, never both at once. If legs were heavy, repeat or ease the level instead of progressing. Explain each run in one or two sentences.',
    '',
    'Reply with a short explanation, then ONE JSON block in exactly this format (durations in whole seconds, pace in seconds per km, weekOf is a Monday):',
    '',
    '```json',
    COACH_SCHEMA,
    '```',
  );
  return lines.join('\n');
}
