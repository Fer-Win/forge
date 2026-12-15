import { describe, expect, it } from 'vitest';
import { SEED_WORKOUTS } from '../data/seed';
import type { RunLog } from '../data/types';
import { buildCoachHandoff, COACH_SCHEMA, parseCoachPlan, resolveRun } from './coach';

const good = {
  forgeRunPlan: 1,
  runs: [{
    weekOf: '2026-12-21', type: 'easy', title: 'Easy 3 km', blurb: 'Talk test.', purpose: 'Recovery.',
    segments: [{ label: 'Easy run', kind: 'steady', durSec: 1500, pace: [470, 510] }],
  }],
};

describe('parseCoachPlan', () => {
  it('accepts the JSON on its own, in a fence, or inside a reply', () => {
    const json = JSON.stringify(good);
    for (const text of [json, '```json\n' + json + '\n```', `Here is your plan:\n${json}\nGood luck!`]) {
      const r = parseCoachPlan(text);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.runs[0]).toMatchObject({ weekOf: '2026-12-21', type: 'easy', segments: [{ durSec: 1500, pace: [470, 510] }] });
    }
  });

  it('the schema shown to Claude is itself the right shape (only its placeholders are wrong)', () => {
    expect(COACH_SCHEMA).toContain('forgeRunPlan');
    expect(parseCoachPlan(COACH_SCHEMA).ok).toBe(false);
  });

  const bad = (mut: (p: typeof good) => void) => {
    const p = structuredClone(good);
    mut(p);
    return parseCoachPlan(JSON.stringify(p));
  };
  it('rejects anything malformed with a readable reason', () => {
    expect(parseCoachPlan('hello')).toMatchObject({ ok: false });
    expect(parseCoachPlan('{ not json }')).toMatchObject({ ok: false });
    expect(parseCoachPlan('{"runs": []}')).toMatchObject({ ok: false });
    expect(bad((p) => { p.runs[0]!.weekOf = '2026-12-22'; })).toMatchObject({ ok: false, error: expect.stringContaining('Monday') });
    expect(bad((p) => { (p.runs[0] as { type: string }).type = 'sprint'; })).toMatchObject({ ok: false });
    expect(bad((p) => { p.runs[0]!.segments = []; })).toMatchObject({ ok: false });
    expect(bad((p) => { p.runs[0]!.segments[0]!.durSec = 5; })).toMatchObject({ ok: false });
    expect(bad((p) => { p.runs[0]!.segments[0]!.durSec = 90.5; })).toMatchObject({ ok: false });
    expect(bad((p) => { (p.runs[0]!.segments[0] as { kind: string }).kind = 'sprint'; })).toMatchObject({ ok: false });
    expect(bad((p) => { p.runs[0]!.segments[0]!.pace = [510, 470]; })).toMatchObject({ ok: false });
  });
});

describe('resolveRun', () => {
  const parsed = parseCoachPlan(JSON.stringify(good));
  const coachRuns = parsed.ok ? parsed.runs : undefined;
  it('uses the coach run for that week and type, and the generated one otherwise', () => {
    const c = resolveRun('easy', 2, 'none', 2100, '2026-12-23', coachRuns); // Wed of the week of 21 Dec
    expect(c.fromCoach).toBe(true);
    expect(c.title).toBe('Easy 3 km');
    expect(c.totalSec).toBe(1500);
    expect(resolveRun('tempo', 2, 'none', 2100, '2026-12-23', coachRuns).fromCoach).toBe(false);
    expect(resolveRun('easy', 2, 'none', 2100, '2026-12-30', coachRuns).fromCoach).toBe(false);
    expect(resolveRun('easy', 2, 'none', 2100, '2026-12-23', undefined).fromCoach).toBe(false);
  });
});

describe('buildCoachHandoff', () => {
  const run: RunLog = {
    id: 'r1', date: '2026-12-13', type: 'easy', durationSec: 1386, distanceM: 3100, avgPaceSecPerKm: 447, effort: 7,
    source: 'gps', legs: 'heavy', endedEarly: true, notes: 'legs heavy',
  };
  it('includes the goal, pace guide, runs with legs feedback, and the reply format', () => {
    const text = buildCoachHandoff({
      today: '2026-12-15', fiveKSec: 2100, week: 0, runs: [run], sessions: [],
      workouts: new Map(SEED_WORKOUTS.map((w) => [w.id, w])),
    });
    expect(text).toContain('under 30:00');
    expect(text).toContain('Current 5K time: 35:00');
    expect(text).toContain('easy 7:50-8:30/km');
    expect(text).toContain('2026-12-13 easy: 23:06, 3.10 km, 7:27/km, effort 7/10, legs heavy, stopped early');
    expect(text).toContain('forgeRunPlan');
  });
});
