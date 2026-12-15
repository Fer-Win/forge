import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'fs';
import { expectNoHorizontalScroll, expectTapTargets, MONDAY, onboard } from './helpers';

mkdirSync('shots', { recursive: true });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: MONDAY });
  await onboard(page);
});

const segTime = (p: Page) => p.getByTestId('segment-time');
const segLabel = (p: Page) => p.getByTestId('segment-label');

async function openRunTab(page: Page, gps: boolean) {
  await page.goto('/run/');
  await expect(page.getByRole('heading', { name: 'Run', level: 1 })).toBeVisible();
  const toggle = page.getByRole('switch', { name: 'GPS tracking' });
  if ((await toggle.getAttribute('aria-checked')) === String(!gps)) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', String(gps));
}

async function startType(page: Page, type: string | null, gps: boolean) {
  await openRunTab(page, gps);
  if (type) await page.getByRole('radio', { name: type, exact: true }).click();
  await page.getByRole('link', { name: 'Start run' }).click();
  await expect(page).toHaveURL(/\/run\/active\/\?t=/);
  await expect(page.getByRole('button', { name: 'Start run' })).toBeVisible();
  await page.getByRole('button', { name: 'Start run' }).click();
}

async function activeRunExists(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const open = indexedDB.open('forge');
        open.onerror = () => resolve(false);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('activeRun')) { db.close(); resolve(false); return; }
          const req = db.transaction('activeRun').objectStore('activeRun').get('active');
          req.onerror = () => { db.close(); resolve(false); };
          req.onsuccess = () => { db.close(); resolve(!!req.result); };
        };
      }),
  );
}

test('the Run tab recommends this week\'s run, lets you switch type, and has no layout problems', async ({ page }) => {
  await page.goto('/run/');
  await expect(page.getByText('Week 1 of 8')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Intervals', level: 2 })).toBeVisible();
  await expect(page.getByTestId('run-summary')).toContainText('5 × 400 m (2:05) / 2:00 walk');
  await expect(page.getByTestId('run-pace')).toHaveText('Target pace 5:10–5:20 /km');
  await expect(page.getByTestId('fivek-now')).toHaveText('35:00');
  await expect(page.getByText('No runs yet')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectTapTargets(page);
  await page.screenshot({ path: 'shots/run-tab.png' });

  await page.getByRole('radio', { name: 'Tempo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tempo run', level: 2 })).toBeVisible();
  await page.getByRole('radio', { name: 'Long', exact: true }).click();
  await expect(page.getByTestId('run-total')).toHaveText('30');
  await expect(page.getByRole('link', { name: 'Start run' })).toHaveAttribute('href', '/run/active/?t=long');
});

test('an interval run counts down, changes segment on time, and survives a long sleep', async ({ page }) => {
  await startType(page, null, false);
  await expect(segLabel(page)).toHaveText('Warm-up');
  await expect(segTime(page)).toHaveText(/^(8:00|7:5\d)$/);
  await expect(page.getByTestId('target-pace')).toContainText('7:50–8:30');
  await expect(page.getByTestId('next-segment')).toContainText('Rep 1 of 5 · 400 m');
  await expect(page.getByTestId('next-segment')).toContainText('5:10–5:20');
  await expectNoHorizontalScroll(page);
  await expectTapTargets(page);
  await page.screenshot({ path: 'shots/run-active-warmup.png' });

  await page.clock.fastForward('08:05');
  await expect(segLabel(page)).toHaveText('Rep 1 of 5 · 400 m');
  await expect(segTime(page)).toHaveText(/^(2:0\d|1:5\d)$/);
  await expect(page.getByTestId('target-pace')).toContainText('5:10–5:20');
  await expect(page.getByTestId('next-segment')).toContainText('Walk');
  await page.screenshot({ path: 'shots/run-active-hard.png' });

  await page.clock.fastForward('02:10'); // lands in the walking recovery
  await expect(segLabel(page)).toHaveText('Walk');

  await page.getByRole('button', { name: 'Next segment' }).click();
  await expect(segLabel(page)).toHaveText('Rep 2 of 5 · 400 m');
  await expect(segTime(page)).toHaveText(/^(2:0\d|1:5\d)$/);
});

test('pausing freezes the clock', async ({ page }) => {
  await startType(page, 'Easy', false);
  await expect(segLabel(page)).toHaveText('Easy run');
  await page.getByRole('button', { name: 'Pause run' }).click();
  const dialog = page.getByRole('dialog', { name: 'Paused' });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'shots/run-paused.png' });
  await page.clock.fastForward('05:00');
  await dialog.getByRole('button', { name: 'Resume' }).click();
  await expect(segTime(page)).toHaveText(/^(6:00|5:5\d|5:4\d)$/);
});

test('finishing a run shows a summary and saves it to the log', async ({ page }) => {
  await startType(page, 'Easy', false);
  await page.clock.fastForward('31:00');
  await expect(page.getByText('Run complete')).toBeVisible();
  await expect(page.getByTestId('summary-time')).toHaveText('27:00'); // 4 × 6 min run + 3 × 1 min walk
  await expect(page.getByRole('radio', { name: 'Fine' })).toBeChecked();
  await expectNoHorizontalScroll(page);
  await expectTapTargets(page);
  await page.screenshot({ path: 'shots/run-summary.png' });

  await page.getByRole('button', { name: 'Increase effort (1–10)' }).click();
  await expect(page.getByTestId('effort-value')).toHaveText('7');
  await page.getByRole('button', { name: 'Save run' }).click();
  await expect(page).toHaveURL(/\/run\/$/);
  const row = page.getByRole('button', { name: /Easy run$/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('27:00');
  await expect(row).toContainText('7/10');
  await page.reload();
  await expect(page.getByRole('button', { name: /Easy run$/ })).toBeVisible();
});

test('ending a run early offers to save what was done', async ({ page }) => {
  await startType(page, 'Easy', false);
  await page.clock.fastForward('05:00');
  await page.getByRole('button', { name: 'End run' }).click();
  await page.getByRole('dialog', { name: 'End run?' }).getByRole('button', { name: 'End and review' }).click();
  await expect(page.getByText('Run ended early')).toBeVisible();
  await expect(page.getByTestId('summary-time')).toHaveText(/^5:0\d$/);
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/run\/$/);
  await expect(page.getByText('No runs yet')).toBeVisible();
});

test('an interrupted run resumes after a reload', async ({ page }) => {
  await startType(page, 'Easy', false);
  await page.clock.fastForward('05:00');
  await expect(segTime(page)).toHaveText(/^(1:0\d|0:5\d)$/);
  await expect.poll(() => activeRunExists(page)).toBe(true);
  await page.reload();
  await expect(segLabel(page)).toHaveText('Easy run');
  await expect(segTime(page)).toHaveText(/^(1:0\d|0:5\d|0:4\d)$/);
});

test('GPS tracking measures distance and draws the route', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
  await startType(page, 'Easy', true);
  await expect(page.getByTestId('gps-status')).toHaveText('GPS on');
  for (let i = 1; i <= 5; i++) {
    await page.waitForTimeout(1200);
    await context.setGeolocation({ latitude: 12.9716 + i * 0.00006, longitude: 77.5946 });
  }
  await expect.poll(async () => page.getByTestId('distance').textContent()).not.toBe('0.00');
  await expect(page.getByTestId('route')).toBeVisible();
  await page.screenshot({ path: 'shots/run-active-gps.png' });

  await page.getByRole('button', { name: 'End run' }).click();
  await page.getByRole('dialog', { name: 'End run?' }).getByRole('button', { name: 'End and review' }).click();
  await expect(page.getByTestId('summary-distance')).toContainText('km');
  await expect(page.getByTestId('route')).toBeVisible();
  await page.screenshot({ path: 'shots/run-summary-gps.png' });
  await page.getByRole('button', { name: 'Save run' }).click();
  await expect(page.getByRole('button', { name: /Easy run$/ })).toContainText('km');
});

test('heavy legs after a run turn the next hard run into an easy one and offer to hold progress', async ({ page }) => {
  await page.goto('/run/');
  await expect(page.getByRole('heading', { name: 'Intervals', level: 2 })).toBeVisible();
  await expect(page.getByTestId('readiness')).toHaveCount(0);

  await page.getByRole('button', { name: 'Log a run' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log a run' });
  await dialog.getByRole('radio', { name: 'Heavy' }).click();
  await dialog.getByRole('button', { name: 'Save run' }).click();

  await expect(page.getByRole('heading', { name: 'Easy run', level: 2 })).toBeVisible();
  const card = page.getByTestId('readiness');
  await expect(card).toContainText('legs heavy');
  await expectNoHorizontalScroll(page);
  await page.screenshot({ path: 'shots/run-readiness.png' });

  await page.getByRole('radio', { name: 'Intervals', exact: true }).click();
  await card.getByRole('button', { name: 'Switch to easy run' }).click();
  await expect(page.getByRole('heading', { name: 'Easy run', level: 2 })).toBeVisible();

  await card.getByRole('button', { name: 'Repeat this level next week' }).click();
  await expect(page.getByText('Week 1 of 8')).toBeVisible(); // still week 1: next week will repeat it
  await expect(card.getByRole('button', { name: 'Repeat this level next week' })).toHaveCount(0);
});

test('a plan imported from Claude replaces the generated run and can be removed', async ({ page }) => {
  await page.goto('/run/');
  await page.getByRole('button', { name: 'Import plan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import plan from Claude' });
  await dialog.getByLabel('Plan from Claude').fill('not a plan');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog.getByRole('status')).toContainText('No JSON block');

  const plan = {
    forgeRunPlan: 1,
    runs: [{
      weekOf: '2026-10-05', type: 'intervals', title: 'Gentle 400s', blurb: 'Hold 5:20.', purpose: 'Consolidate.',
      segments: [
        { label: 'Warm-up', kind: 'warmup', durSec: 480 },
        { label: 'Rep 1 of 2 · 400 m', kind: 'work', durSec: 130, pace: [320, 330] },
        { label: 'Walk', kind: 'recovery', durSec: 120 },
        { label: 'Rep 2 of 2 · 400 m', kind: 'work', durSec: 130, pace: [320, 330] },
        { label: 'Cooldown', kind: 'cooldown', durSec: 300 },
      ],
    }],
  };
  await dialog.getByLabel('Plan from Claude').fill('Here you go:\n```json\n' + JSON.stringify(plan) + '\n```');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(page.getByTestId('coach-note')).toContainText('Imported 1 run');
  await expect(page.getByRole('heading', { name: 'Gentle 400s', level: 2 })).toBeVisible();
  await expect(page.getByText('From your coach', { exact: true })).toBeVisible();
  await expect(page.getByTestId('run-pace')).toHaveText('Target pace 5:20–5:30 /km');

  await page.getByRole('button', { name: 'Use built-in plan' }).click();
  await expect(page.getByRole('heading', { name: 'Intervals', level: 2 })).toBeVisible();
});

test('the 5K time can be updated and the pace guide follows it', async ({ page }) => {
  await page.goto('/run/');
  await page.getByRole('button', { name: 'Update 5K time' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your 5K time' });
  for (let i = 0; i < 5; i++) await dialog.getByRole('button', { name: 'Decrease Minutes' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('fivek-now')).toHaveText('30:00');
  await expect(page.getByTestId('run-pace')).toHaveText('Target pace 4:10–4:20 /km');
});

test('a run done without the app can be logged by hand', async ({ page }) => {
  await page.goto('/run/');
  await page.getByRole('button', { name: 'Log a run' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log a run' });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'shots/run-manual.png' });
  await dialog.getByRole('radio', { name: 'Tempo', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save run' }).click();
  const row = page.getByRole('button', { name: /Tempo run$/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('5.00 km');
  await expect(row).toContainText('30:00');
  await expect(row).toContainText('6:00 /km');
  await row.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete run' }).click();
  await expect(page.getByText('No runs yet')).toBeVisible();
});
