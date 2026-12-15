import { describe, expect, it } from 'vitest';
import { DEFAULT_FIVE_K_SEC, goalGap, paceGuide, repSeconds } from './runPaces';

describe('paceGuide', () => {
  it('at a 35:00 5K gives the coached easy range and the rep pace seen in the handoff data', () => {
    const g = paceGuide(DEFAULT_FIVE_K_SEC);
    expect(g.easy).toEqual([470, 510]); // 7:50-8:30
    expect(g.rep).toEqual([310, 320]); // reps were run at 5:09-5:14
    expect(g.tempo[0]).toBeLessThan(g.easy[0]);
  });
  it('gets faster as the 5K time drops', () => {
    expect(paceGuide(1800).easy[0]).toBeLessThan(paceGuide(2100).easy[0]);
  });
  it('rep lengths match the sessions already run (400 m about 2:05, 500 m about 2:35)', () => {
    expect(repSeconds(400, 2100)).toBe(125);
    expect(Math.abs(repSeconds(500, 2100) - 156)).toBeLessThanOrEqual(5);
  });
});

describe('goalGap', () => {
  it('is 0% at 35:00 and 100% at 30:00', () => {
    expect(goalGap(2100).progress).toBe(0);
    expect(goalGap(1800).progress).toBe(1);
    expect(goalGap(1950).progress).toBeCloseTo(0.5);
    expect(goalGap(2100).secPerKm).toBe(60);
  });
});
