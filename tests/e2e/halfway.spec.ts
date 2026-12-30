import { test, expect } from '@playwright/test';
import { onboard } from './helpers';

const FRIDAY_2027 = new Date(2027, 0, 1, 9, 0, 0);

test('on 1 Jan 2027 the app works, and a timed warm-up move double-beeps at halfway', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { beeps: number[] };
    w.beeps = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when?: number) {
      w.beeps.push(this.frequency.value);
      start.call(this, when);
    };
  });
  await page.clock.install({ time: FRIDAY_2027 });
  await onboard(page);
  await page.goto('/workout/?w=w-push&d=2027-01-01');
  await page.getByRole('button', { name: "Let's go" }).click();
  await expect(page.getByTestId('hold-seconds')).toBeVisible(); // jumping jacks, 45 s, starts itself
  const halfway = () => page.evaluate(() => (window as unknown as { beeps: number[] }).beeps.filter((f) => f === 880).length);
  await page.clock.runFor(10_000);
  expect(await halfway()).toBe(0);
  await page.clock.runFor(14_000);
  expect(await halfway()).toBe(2);
  await page.clock.runFor(6_000);
  expect(await halfway()).toBe(2);
});
