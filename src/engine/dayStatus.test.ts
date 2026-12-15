import { describe, expect, it } from 'vitest';
import { SEED_PLAN } from '../data/seed';
import type { CheckStatus, PlanOverride } from '../data/types';
import { describeAssignment, sameAssignment } from '../lib/labels';
import { dayPlan, statusForDate, type DayData } from './dayStatus';

const SATURDAY = '2026-10-10';
const game = { type: 'activity', name: 'Badminton' } as const;

function data(over: Partial<DayData> = {}): DayData {
  return {
    week: SEED_PLAN.map((d) => (d.weekday === 5 ? { ...d, assignment: game } : d)),
    overrides: new Map<string, PlanOverride>(), workouts: new Map(), prefs: new Map(),
    checks: new Map(), sessions: [], runs: [], ...over,
  };
}

describe('game day (badminton)', () => {
  it('is a single checklist item and is labelled with its name', () => {
    expect(dayPlan(SATURDAY, data()).itemIds).toEqual(['activity']);
    expect(describeAssignment(game, new Map(), 'intervals')).toMatchObject({ title: 'Badminton', kind: 'activity', hard: false });
    expect(describeAssignment({ type: 'activity', name: 'Squash' }, new Map(), 'intervals').sub).toBe('Game or sport day');
  });

  it('is pending, then completed when marked played, and missed once the day has passed', () => {
    expect(statusForDate(SATURDAY, SATURDAY, data())).toBe('pending');
    const played = new Map<string, Map<string, CheckStatus>>([[SATURDAY, new Map<string, CheckStatus>([['activity', 'done']])]]);
    expect(statusForDate(SATURDAY, SATURDAY, data({ checks: played }))).toBe('completed');
    expect(statusForDate(SATURDAY, '2026-10-12', data())).toBe('missed');
  });

  it('can be set for a single date with an override and compared by name', () => {
    const o = new Map<string, PlanOverride>([[SATURDAY, { date: SATURDAY, assignment: { type: 'rest' } }]]);
    expect(statusForDate(SATURDAY, SATURDAY, data({ overrides: o }))).toBe('rest');
    expect(sameAssignment(game, { type: 'activity', name: 'Badminton' })).toBe(true);
    expect(sameAssignment(game, { type: 'activity', name: 'Game day' })).toBe(false);
    expect(sameAssignment(game, { type: 'rest' })).toBe(false);
  });
});
