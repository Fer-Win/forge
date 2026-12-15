'use client';
import { useState } from 'react';
import { getRepos } from '@/data';
import type { RunLog, RunType } from '@/data/types';
import { dayPlan } from '@/engine/dayStatus';
import { fmtDuration, paceOf } from '@/engine/geo';
import { buildCoachHandoff, parseCoachPlan, resolveRun } from '@/engine/coach';
import { cyclePos, PROGRAM_WEEKS, programWeek, RUN_TYPE_LABEL, RUN_TYPES, typeForSlot } from '@/engine/runPlan';
import { runATypeForWeek } from '@/engine/schedule';
import { DEFAULT_FIVE_K_SEC, GOAL_FIVE_K_SEC, goalGap } from '@/engine/runPaces';
import { runReadiness } from '@/engine/runReadiness';
import { distText, distUnit, fmtDistance, paceLabel } from '@/engine/units';
import { useDayData, useRunProgram, useRuns, useSettings, useToday } from '@/hooks/useData';
import { patchSettings } from '@/lib/actions';
import { runCard } from '@/lib/shareCards';
import { shareCard } from '@/services/shareImage';
import { addDays, parseDateStr, startOfWeek } from '@/lib/dates';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { PillButton } from '@/components/ui/PillButton';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Segmented } from '@/components/ui/Segmented';
import { Stepper } from '@/components/ui/Stepper';
import { Skeleton } from '@/components/ui/Skeleton';
import { Toggle } from '@/components/ui/Toggle';
import { LEGS_LABEL, ManualRunSheet, SegmentBar, type ManualRun } from '@/components/run/parts';

const dateLabel = (d: string) => parseDateStr(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export default function RunPage() {
  const today = useToday();
  const settings = useSettings();
  const program = useRunProgram();
  const data = useDayData(today);
  const runs = useRuns();
  const [picked, setPicked] = useState<RunType | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [selected, setSelected] = useState<RunLog | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachText, setCoachText] = useState('');
  const [coachNote, setCoachNote] = useState<string | null>(null);
  const [fiveOpen, setFiveOpen] = useState(false);
  const [fiveMin, setFiveMin] = useState(35);
  const [fiveSecPart, setFiveSecPart] = useState(0);

  const st = settings?.value;
  if (!today || !data || !st || !runs || !program) {
    return (
      <main>
        <h1 className="text-3xl font-extrabold tracking-tight">Run</h1>
        <Skeleton className="mt-6 h-56" />
        <Skeleton className="mt-4 h-16" />
      </main>
    );
  }

  const startDate = program.value?.startDate ?? st.startDate;
  const goal = program.value?.goal ?? 'none';
  const week = programWeek(startDate, today);
  const runA = runATypeForWeek(startDate, startOfWeek(today));
  const a = dayPlan(today, data).assignment;
  const plannedType = typeForSlot(a.type === 'run' ? a.slot : 'A', runA, week);
  const readyFor = (t: RunType) => runReadiness({ today: today as string, type: t, runs: data.runs ?? [], sessions: data.sessions, workouts: data.workouts });
  const recommended: RunType = readyFor(plannedType).level === 'easy' ? 'easy' : plannedType;
  const type = picked ?? recommended;
  const fiveKSec = program.value?.fiveKSec ?? DEFAULT_FIVE_K_SEC;
  const spec = resolveRun(type, week, goal, fiveKSec, today, program.value?.coachRuns);
  const ready = readyFor(type);
  const gap = goalGap(fiveKSec);
  const mainPace = spec.segments.find((s) => s.kind === 'work' || s.kind === 'steady')?.pace;
  const paceText = (r: [number, number]) => `${paceLabel(r[0], st.units)}–${paceLabel(r[1], st.units)} /${distUnit(st.units)}`;
  const heldThisWeek = program.value?.heldOn === startOfWeek(today);
  const gpsOn = st.gps !== false;

  async function shareRun(r: RunLog) {
    try {
      const res = await shareCard(runCard(r, dateLabel(r.date), st!.units), `Forge · ${RUN_TYPE_LABEL[r.type]} run`, `forge-run-${r.date}.png`);
      setShareNote(res === 'saved' ? 'Image saved to your downloads' : null);
    } catch {
      setShareNote('Sharing is not available here');
    }
  }

  async function repeatWeek() {
    const p = program!.value ?? { id: 'program' as const, startDate, goal };
    await getRepos().runs.setProgram({ ...p, startDate: addDays(p.startDate, 7), heldOn: startOfWeek(today!) });
    setPicked(null);
  }

  async function copyForClaude() {
    const text = buildCoachHandoff({ today: today!, fiveKSec, week, runs: runs!, sessions: data!.sessions, workouts: data!.workouts });
    try {
      await navigator.clipboard.writeText(text);
      setCoachNote('Copied. Paste it into Claude, then bring the JSON it gives you back here.');
    } catch {
      setCoachText(text);
      setCoachNote('Could not copy automatically. Select all the text below and copy it.');
      setCoachOpen(true);
    }
  }

  async function importCoachPlan() {
    const r = parseCoachPlan(coachText);
    if (!r.ok) { setCoachNote(r.error); return; }
    const p = program!.value ?? { id: 'program' as const, startDate, goal };
    // New runs replace older ones for the same week and type; other weeks are kept.
    const keep = (p.coachRuns ?? []).filter((o) => !r.runs.some((n) => n.weekOf === o.weekOf && n.type === o.type));
    await getRepos().runs.setProgram({ ...p, coachRuns: [...keep, ...r.runs] });
    setCoachText('');
    setCoachOpen(false);
    setPicked(null);
    setCoachNote(`Imported ${r.runs.length} run${r.runs.length === 1 ? '' : 's'} from Claude.`);
  }

  async function clearCoachPlan() {
    const p = program!.value ?? { id: 'program' as const, startDate, goal };
    await getRepos().runs.setProgram({ ...p, coachRuns: undefined });
    setCoachNote('Back to the built-in plan.');
  }

  async function saveFiveK() {
    const p = program!.value ?? { id: 'program' as const, startDate, goal };
    await getRepos().runs.setProgram({ ...p, fiveKSec: fiveMin * 60 + fiveSecPart });
    setFiveOpen(false);
  }

  async function saveManual(m: ManualRun) {
    const durationSec = m.durationMin * 60;
    const distanceM = Math.round(m.distanceKm * 1000);
    const pace = paceOf(distanceM, durationSec * 1000);
    await getRepos().runs.add({
      id: `run-manual-${Date.now()}`, date: m.date, type: m.type, durationSec, distanceM,
      avgPaceSecPerKm: pace ? Math.round(pace) : 0, effort: m.effort, notes: m.notes.trim() || undefined, source: 'manual', legs: m.legs,
    });
    setManualOpen(false);
  }

  return (
    <main>
      <ScreenHeader
        title="Run"
        subtitle={`Week ${cyclePos(week) + 1} of ${PROGRAM_WEEKS}${spec.light ? ' · lighter week' : ''}`}
      />

      <div className="mt-5">
        <Segmented<RunType>
          label="Run type" value={type} onChange={setPicked}
          options={RUN_TYPES.map((t) => ({ value: t, label: RUN_TYPE_LABEL[t] }))}
        />
      </div>

      {(ready.reasons.length > 0 || ready.level === 'rest') && (
        <section className="mt-4 rounded-card border border-amber/40 bg-card p-4" aria-label="Recovery check" data-testid="readiness">
          <p className="text-xs font-bold uppercase tracking-wide text-amber">{ready.level === 'rest' ? 'Rest today' : 'Go easy'}</p>
          {ready.reasons.map((r) => <p key={r} className="mt-1 text-sm">{r}</p>)}
          <div className="mt-3 flex flex-wrap gap-2">
            {ready.level === 'easy' && type !== 'easy' && (
              <PillButton variant="secondary" onClick={() => setPicked('easy')}>Switch to easy run</PillButton>
            )}
            {ready.hold && !heldThisWeek && (
              <PillButton variant="secondary" onClick={() => void repeatWeek()}>Repeat this level next week</PillButton>
            )}
          </div>
        </section>
      )}

      <section className="mt-4 rounded-card border border-hair bg-card p-5" aria-labelledby="run-hero">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-muted">{spec.fromCoach ? 'From your coach' : type === recommended ? 'Recommended this week' : 'Your pick'}</span>
        </div>
        <h2 id="run-hero" className="mt-2 text-4xl font-extrabold tracking-tight">{spec.title}</h2>
        <p className="mt-4 flex items-baseline gap-2">
          <span className="num text-5xl" data-testid="run-total">{Math.round(spec.totalSec / 60)}</span>
          <span className="text-lg font-semibold text-muted">min</span>
        </p>
        <p className="mt-2 text-sm text-muted" data-testid="run-summary">{spec.summary}</p>
        <div className="mt-4"><SegmentBar segments={spec.segments} /></div>
        {mainPace && <p className="mt-4 text-sm font-bold" data-testid="run-pace">Target pace {paceText(mainPace)}</p>}
        <p className="mt-2 text-muted">{spec.blurb}</p>
        <p className="mt-3 text-sm"><span className="font-bold">Why: </span>{spec.purpose}</p>
        <p className="mt-2 text-xs text-muted">{spec.tip}</p>
      </section>

      <section className="mt-4 rounded-card border border-hair bg-card p-4" aria-labelledby="fivek-h" data-testid="fivek-card">
        <div className="flex items-center justify-between gap-3">
          <h2 id="fivek-h" className="text-lg font-extrabold">5K goal</h2>
          <button
            type="button" className="press min-h-tap rounded-full border border-hair bg-card-2 px-4 text-sm font-bold"
            onClick={() => { setFiveMin(Math.floor(fiveKSec / 60)); setFiveSecPart(fiveKSec % 60); setFiveOpen(true); }}
          >
            Update 5K time
          </button>
        </div>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="num text-3xl" data-testid="fivek-now">{fmtDuration(fiveKSec)}</span>
          <span className="text-muted">now · goal {fmtDuration(GOAL_FIVE_K_SEC)} ({paceLabel(GOAL_FIVE_K_SEC / 5, st.units)} /{distUnit(st.units)})</span>
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Progress to sub-30 5K" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gap.progress * 100)}>
          <div className="h-full rounded-full bg-accent" style={{ width: `${gap.progress * 100}%` }} />
        </div>
        <p className="mt-2 text-sm text-muted">
          {gap.secPerKm > 0 ? `${Math.round(gap.secPerKm)} s/km to go. Update this after a hard 5K and every pace guide moves with you.` : 'Goal reached. Nice work.'}
        </p>
      </section>

      <section className="mt-4 space-y-2" aria-label="Run cues">
        <Toggle label="Voice cues" hint="Speaks each change of segment" checked={st.speech} onChange={(v) => void patchSettings({ speech: v })} />
        <Toggle label="GPS tracking" hint="Distance, pace and route. Keep Chrome open in the foreground." checked={gpsOn} onChange={(v) => void patchSettings({ gps: v })} />
      </section>

      <section className="mt-8" aria-labelledby="runs-h">
        <div className="flex items-center justify-between gap-3">
          <h2 id="runs-h" className="text-lg font-extrabold">Your runs</h2>
          <button type="button" onClick={() => setManualOpen(true)} className="press min-h-tap rounded-full border border-hair bg-card px-4 text-sm font-bold">
            Log a run
          </button>
        </div>
        {runs.length === 0 ? (
          <p className="mt-3 rounded-card border border-hair bg-card p-4 text-muted">No runs yet. Your first one will show up here.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {runs.slice(0, 12).map((r) => (
              <li key={r.id}>
                <button
                  type="button" onClick={() => setSelected(r)}
                  aria-label={`${dateLabel(r.date)}, ${RUN_TYPE_LABEL[r.type]} run`}
                  className="press flex min-h-[64px] w-full items-center justify-between gap-3 rounded-card border border-hair bg-card px-4 py-2 text-left"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">{RUN_TYPE_LABEL[r.type]} · {dateLabel(r.date)}</span>
                    <span className="block text-sm text-muted">
                      {r.distanceM > 0 ? `${fmtDistance(r.distanceM, st.units)} · ` : ''}{fmtDuration(r.durationSec)}
                      {r.avgPaceSecPerKm > 0 ? ` · ${paceLabel(r.avgPaceSecPerKm, st.units)} /${distUnit(st.units)}` : ''}
                    </span>
                  </span>
                  <span className="num shrink-0 text-lg text-muted" aria-label={`Effort ${r.effort} of 10`}>{r.effort}/10</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="fixed inset-x-0 z-30 px-4" style={{ bottom: 'calc(var(--tabbar-h) + var(--safe-bottom) + 12px)' }}>
        <div className="mx-auto max-w-md">
          <PillButton href={`/run/active/?t=${type}`} className="w-full shadow-lg shadow-black/60">Start run</PillButton>
        </div>
      </div>

      <section className="mt-4 rounded-card border border-hair bg-card p-4" aria-labelledby="coach-h" data-testid="coach-card">
        <h2 id="coach-h" className="text-lg font-extrabold">Update plan with Claude</h2>
        <p className="mt-1 text-sm text-muted">
          The app adjusts on its own after heavy legs or a leg day. For a fuller update, copy your progress, paste it to Claude, and import the plan it writes. Nothing leaves your phone unless you paste it.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <PillButton variant="secondary" onClick={() => void copyForClaude()}>Copy progress for Claude</PillButton>
          <PillButton variant="secondary" onClick={() => setCoachOpen(true)}>Import plan</PillButton>
          {(program.value?.coachRuns?.length ?? 0) > 0 && <PillButton variant="secondary" onClick={() => void clearCoachPlan()}>Use built-in plan</PillButton>}
        </div>
        {coachNote && <p className="mt-3 text-sm" role="status" data-testid="coach-note">{coachNote}</p>}
      </section>

      <BottomSheet open={coachOpen} onClose={() => setCoachOpen(false)} title="Import plan from Claude">
        <p className="text-sm text-muted">Paste the reply from Claude or just its JSON block.</p>
        <textarea
          value={coachText} onChange={(e) => setCoachText(e.target.value)} rows={8} aria-label="Plan from Claude"
          className="mt-3 block w-full rounded-2xl border border-hair bg-card-2 px-4 py-3 font-mono text-sm text-fg"
        />
        {coachNote && <p className="mt-2 text-sm text-amber" role="status">{coachNote}</p>}
        <div className="mt-4 pb-2">
          <PillButton className="min-h-[56px] w-full text-lg" disabled={!coachText.trim()} onClick={() => void importCoachPlan()}>Import</PillButton>
        </div>
      </BottomSheet>

      <BottomSheet open={fiveOpen} onClose={() => setFiveOpen(false)} title="Your 5K time">
        <p className="text-sm text-muted">Use a recent, honestly paced 5K. Pace guides for every run are worked out from it.</p>
        <div className="mt-4 space-y-3 pb-2">
          <Stepper label="Minutes" value={fiveMin} step={1} min={15} max={60} format={(v) => `${v} min`} onChange={setFiveMin} testId="fivek-min" />
          <Stepper label="Seconds" value={fiveSecPart} step={5} min={0} max={55} format={(v) => `${v} s`} onChange={setFiveSecPart} testId="fivek-sec" />
          <PillButton className="min-h-[56px] w-full text-lg" onClick={() => void saveFiveK()}>Save</PillButton>
        </div>
      </BottomSheet>

      <ManualRunSheet key={manualOpen ? 'open' : 'closed'} open={manualOpen} onClose={() => setManualOpen(false)} defaultDate={today} onSave={(m) => void saveManual(m)} />

      <BottomSheet open={selected !== null} onClose={() => setSelected(null)} title={selected ? `${RUN_TYPE_LABEL[selected.type]} · ${dateLabel(selected.date)}` : 'Run'}>
        {selected && (
          <div className="pb-2">
            <dl className="grid grid-cols-3 gap-3">
              <div><dt className="text-xs font-bold uppercase text-muted">Time</dt><dd className="num text-2xl">{fmtDuration(selected.durationSec)}</dd></div>
              <div><dt className="text-xs font-bold uppercase text-muted">Distance</dt><dd className="num text-2xl">{selected.distanceM > 0 ? distText(selected.distanceM, st.units) : '—'}</dd></div>
              <div><dt className="text-xs font-bold uppercase text-muted">Pace</dt><dd className="num text-2xl">{paceLabel(selected.avgPaceSecPerKm || null, st.units)}</dd></div>
            </dl>
            {selected.legs && <p className="mt-4 text-sm"><span className="font-bold">Legs: </span>{LEGS_LABEL[selected.legs]}{selected.endedEarly ? ' · stopped early' : ''}</p>}
            {selected.notes && <p className="mt-4 text-muted">{selected.notes}</p>}
            {shareNote && <p className="mt-3 text-sm text-muted" role="status">{shareNote}</p>}
            <div className="mt-5 grid gap-3">
              <PillButton variant="secondary" onClick={() => void shareRun(selected)}>Share image</PillButton>
              <PillButton variant="secondary" onClick={() => setSelected(null)}>Close</PillButton>
              <PillButton variant="secondary" onClick={() => { const id = selected.id; setSelected(null); void getRepos().runs.remove(id); }}>Delete run</PillButton>
            </div>
          </div>
        )}
      </BottomSheet>
    </main>
  );
}
