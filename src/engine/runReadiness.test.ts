import { describe, expect, it } from 'vitest';
import { SEED_WORKOUTS } from '../data/seed';
import type { RunLog, Session } from '../data/types';
import { runReadiness } from './runReadiness';

const workouts = new Map(SEED_WORKOUTS.map((w) => [w.id, w]));
const run = (date: string, over: Partial<RunLog> = {}): RunLog => ({
  id: `r-${date}`, date, type: 'easy', durationSec: 1500, distanceM: 3100, avgPaceSecPerKm: 450, effort: 6, source: 'manual', ...over,
});
const session = (date: string, workoutId: string): Session => ({
  id: `s-${date}`, date, workoutId, status: 'done', startedAt: 1, endedAt: 2, intensity: 'normal', sets: [], totalVolume: 0,
});
const base = { today: '2026-12-16', workouts, runs: [] as RunLog[], sessions: [] as Session[] };

describe('runReadiness', () => {
  it('is go with no history', () => {
    expect(runReadiness({ ...base, type: 'intervals' })).toEqual({ level: 'go', hold: false, reasons: [] });
  });

  it('pain on the last run means rest, whatever the plan says', () => {
    const r = runReadiness({ ...base, type: 'easy', runs: [run('2026-12-14', { legs: 'pain' })] });
    expect(r.level).toBe('rest');
    expect(r.hold).toBe(true);
  });

  it('heavy legs downgrade a hard run to easy and hold progress', () => {
    const runs = [run('2026-12-15', { legs: 'heavy', endedEarly: true })];
    const hard = runReadiness({ ...base, type: 'intervals', runs });
    expect(hard.level).toBe('easy');
    expect(hard.hold).toBe(true);
    const easy = runReadiness({ ...base, type: 'easy', runs });
    expect(easy.level).toBe('go');
    expect(easy.hold).toBe(true);
  });

  it('heavy legs that are over a week old are ignored', () => {
    expect(runReadiness({ ...base, type: 'tempo', runs: [run('2026-12-01', { legs: 'heavy' })] }).level).toBe('go');
  });

  it('a leg day within 48 hours turns a hard run into an easy one, but never blocks an easy run', () => {
    const sessions = [session('2026-12-15', 'w-legs')];
    expect(runReadiness({ ...base, type: 'tempo', sessions }).level).toBe('easy');
    expect(runReadiness({ ...base, type: 'easy', sessions }).level).toBe('go');
    expect(runReadiness({ ...base, type: 'long', sessions: [session('2026-12-13', 'w-legs')] }).level).toBe('go');
    expect(runReadiness({ ...base, type: 'tempo', sessions: [session('2026-12-15', 'w-push')] }).level).toBe('go');
  });
});
