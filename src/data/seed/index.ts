import type { Repos } from '../repos/interfaces';
import { SEED_EXERCISES } from './exercises';
import { SEED_WORKOUTS, SEED_PLAN } from './workouts';

/** Idempotent: only inserts what is missing, never overwrites user edits or custom items. */
export async function seedIfNeeded(repos: Repos, today: string): Promise<void> {
  const [exs, wks, week, program] = await Promise.all([
    repos.exercises.all(), repos.workouts.all(), repos.plan.week(), repos.runs.program(),
  ]);
  const haveEx = new Set(exs.map((e) => e.id));
  for (const e of SEED_EXERCISES) if (!haveEx.has(e.id)) await repos.exercises.put(e);
  // Built-in workouts are read-only in the UI, so an older non-custom copy is safe to replace.
  const haveW = new Map(wks.map((w) => [w.id, w]));
  for (const w of SEED_WORKOUTS) {
    const cur = haveW.get(w.id);
    if (!cur || (!cur.isCustom && (cur.seedVersion ?? 1) < (w.seedVersion ?? 1))) await repos.workouts.put(w);
  }
  if (week.length === 0) for (const d of SEED_PLAN) await repos.plan.setDay(d);
  if (!program) await repos.runs.setProgram({ id: 'program', startDate: today, goal: 'none' });
}
export { SEED_EXERCISES, SEED_WORKOUTS, SEED_PLAN };
