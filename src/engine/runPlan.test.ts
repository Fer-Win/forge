import { describe, expect, it } from 'vitest';
import { buildRun, isLightWeek, programWeek, RUN_TYPES, typeForSlot } from './runPlan';

const mins = (s: { totalSec: number }) => s.totalSec / 60;

describe('programWeek', () => {
  it('counts whole Monday-start weeks from the programme start', () => {
    expect(programWeek('2026-10-05', '2026-10-05')).toBe(0);
    expect(programWeek('2026-10-07', '2026-10-11')).toBe(0); // same week, Wed start
    expect(programWeek('2026-10-07', '2026-10-12')).toBe(1);
    expect(programWeek('2026-10-05', '2026-11-02')).toBe(4);
    expect(programWeek('2026-10-05', '2026-09-01')).toBe(0);
  });
});

describe('lighter weeks', () => {
  it('every 4th week of the 8-week cycle, repeating', () => {
    const light = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11].map(isLightWeek);
    expect(light).toEqual([false, false, false, true, false, false, false, true, false, true]);
  });
});

describe('buildRun', () => {
  it('every run has segments that add up to its total, with a purpose and a Strava tip', () => {
    for (const type of RUN_TYPES) {
      for (let w = 0; w < 16; w++) {
        const r = buildRun(type, w);
        expect(r.segments.length > 0).toBe(true);
        expect(r.segments.reduce((t, s) => t + s.durSec, 0)).toBe(r.totalSec);
        expect(r.segments.every((s) => s.durSec > 0)).toBe(true);
        expect(r.light).toBe(isLightWeek(w));
        expect(r.purpose.length).toBeGreaterThan(10);
        expect(r.tip).toContain('Strava');
      }
    }
  });

  it('the first easy run is run-walk: 4 × 6 min with 1 min walks, about 3 km, with the 7:50-8:30 guide', () => {
    const r = buildRun('easy', 0);
    expect(r.segments.map((s) => s.durSec / 60)).toEqual([6, 1, 6, 1, 6, 1, 6]);
    expect(mins(r)).toBe(27);
    expect(r.segments[0]!.pace).toEqual([470, 510]);
    expect(r.segments[1]).toMatchObject({ kind: 'recovery', label: 'Walk 1 min' });
    expect(r.summary).toBe('4 × 6 min easy, 1 min walks between');
  });

  it('easy runs become continuous and grow to 40 min, and a light week steps back', () => {
    expect(buildRun('easy', 2).segments.filter((s) => s.kind === 'steady')).toHaveLength(2);
    expect(buildRun('easy', 4).segments).toHaveLength(1); // level 3: 30 continuous
    expect(mins(buildRun('easy', 4))).toBe(30);
    expect(mins(buildRun('easy', 6))).toBe(40); // level 5
    expect(buildRun('easy', 3).segments.filter((s) => s.kind === 'steady').length).toBeGreaterThan(1); // light week
  });

  it('week 1 intervals repeat the 5 × 400 m already run, with walking recoveries', () => {
    const r = buildRun('intervals', 0);
    expect(r.segments[0]).toMatchObject({ kind: 'warmup', durSec: 480 });
    expect(r.segments[r.segments.length - 1]).toMatchObject({ kind: 'cooldown' });
    const reps = r.segments.filter((s) => s.kind === 'work');
    expect(reps).toHaveLength(5);
    expect(reps[0]).toMatchObject({ label: 'Rep 1 of 5 · 400 m', durSec: 125, pace: [310, 320] });
    const walks = r.segments.filter((s) => s.kind === 'recovery');
    expect(walks).toHaveLength(4); // none after the last rep
    expect(walks.every((s) => s.label === 'Walk' && s.durSec === 120)).toBe(true);
    expect(r.segments[r.segments.length - 2]!.kind).toBe('work');
    expect(r.summary).toContain('5 × 400 m');
  });

  it('interval distance goes 400 -> 500 -> 600 m and never exceeds 5 reps or 800 m', () => {
    const rep = (w: number) => buildRun('intervals', w).segments.find((s) => s.kind === 'work')!.label;
    expect(rep(0)).toContain('400 m');
    expect(rep(1)).toContain('500 m');
    expect(rep(2)).toContain('600 m');
    for (let w = 0; w < 24; w++) {
      const work = buildRun('intervals', w).segments.filter((s) => s.kind === 'work');
      expect(work.length >= 4 && work.length <= 5).toBe(true);
    }
    expect(buildRun('intervals', 3).segments.filter((s) => s.kind === 'work')).toHaveLength(4); // light week
  });

  it('interval pace follows the 5K time: faster 5K, faster reps', () => {
    const slow = buildRun('intervals', 0, 'none', 2100).segments.find((s) => s.kind === 'work')!;
    const fast = buildRun('intervals', 0, 'none', 1800).segments.find((s) => s.kind === 'work')!;
    expect(fast.pace![0]).toBeLessThan(slow.pace![0]);
  });

  it('tempo starts short (8 min) and builds to 20, with an easy-range warm-up', () => {
    const [wu, t, cd] = buildRun('tempo', 1).segments;
    expect(wu).toMatchObject({ kind: 'warmup', durSec: 600 });
    expect(t).toMatchObject({ kind: 'work', durSec: 600 });
    expect(cd).toMatchObject({ kind: 'cooldown', durSec: 300 });
    expect(buildRun('tempo', 0).segments[1]!.durSec).toBe(480);
    expect(buildRun('tempo', 3).segments[1]!.durSec).toBe(480); // light week
    for (let w = 0; w < 24; w++) expect(buildRun('tempo', w).segments[1]!.durSec).toBeLessThanOrEqual(1200);
  });

  it('long run starts at 30 min, grows 5 min a level, is capped, and eases off in light weeks', () => {
    expect(mins(buildRun('long', 0))).toBe(30);
    expect(mins(buildRun('long', 1))).toBe(35);
    expect(mins(buildRun('long', 2))).toBe(40);
    expect(mins(buildRun('long', 3))).toBe(35); // light week: 10 min off the usual 45, never under 25
    for (let w = 0; w < 24; w++) expect(mins(buildRun('long', w)) <= 75).toBe(true);
  });

  it('a 5K goal caps the long run at 60 min', () => {
    for (let w = 0; w < 24; w++) expect(mins(buildRun('long', w, '5k')) <= 60).toBe(true);
  });
});

describe('typeForSlot', () => {
  it('Run A follows the alternation; Run B is easy while building and in light weeks, then long', () => {
    expect(typeForSlot('A', 'intervals', 0)).toBe('intervals');
    expect(typeForSlot('A', 'tempo', 1)).toBe('tempo');
    expect(typeForSlot('B', 'tempo', 1)).toBe('easy'); // still building
    expect(typeForSlot('B', 'tempo', 4)).toBe('long'); // level 3
    expect(typeForSlot('B', 'intervals', 3)).toBe('easy'); // light week
  });
});
