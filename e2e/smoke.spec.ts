import { expect, test } from '@playwright/test';
import type { App } from '../src/App';

declare global {
  interface Window {
    __game?: App;
  }
}

interface GameHandle {
  state: string;
  player: { speedKmh: number; tracker: { edge: { kind: string; line: string | null } } } | null;
  traffic: { cars: unknown[] };
}

test('loads the city, starts a drive on line A and accelerates', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __game?: GameHandle }).__game?.state === 'menu', null, { timeout: 150_000 });
  await expect(page.locator('.menu h1')).toContainText('广州内环路');
  const start = page.locator('[data-act="start"]');
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-name="quality"]')).toBeHidden();
  await page.locator('.menu summary').click();
  await page.locator('[data-name="time"] [data-v="dusk"]').click();
  await expect(page.locator('.menu summary')).toContainText('黄昏');
  await page.locator('.seg[data-name="line"] button[data-v="A"]').click();
  await expect(page.locator('[data-name="quality"]')).toBeVisible();
  await page.locator('select[data-name="start"]').selectOption('main:40');
  await start.click();
  await page.waitForFunction(() => (window as unknown as { __game?: GameHandle }).__game?.state === 'driving');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => ((window as unknown as { __game?: GameHandle }).__game?.player?.speedKmh ?? 0) > 42, null, { timeout: 90_000 });
  await page.keyboard.up('KeyW');
  const info = await page.evaluate(() => {
    const g = (window as unknown as { __game: GameHandle }).__game;
    return { kind: g.player!.tracker.edge.kind, line: g.player!.tracker.edge.line, cars: g.traffic.cars.length };
  });
  expect(info.kind).toBe('main');
  expect(info.line).toBe('A');
  expect(info.cars).toBeGreaterThan(50);
  await expect(page.locator('.linebadge')).toContainText('内环路 A线');
  // driver performance chatter from software rendering is not an application error; shader errors are
  expect(errors.filter((e) => !/GPU stall|GL Driver Message|software WebGL/i.test(e))).toEqual([]);
});

test.describe('landscape touch driving', () => {
  test.use({ viewport: { width: 800, height: 360 }, hasTouch: true });

  test('keeps all controls reachable and guides the driver past B9 to B10', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.menu h1')).toBeVisible({ timeout: 150_000 });
    await page.locator('[data-name="line"] [data-v="B"]').tap();
    await page.locator('[data-name="mode"] [data-v="trip"]').tap();
    await page.locator('[data-name="traffic"] [data-v="none"]').tap();
    await page.locator('[data-name="destination"]').selectOption('B10');
    await page.locator('[data-act="start"]').tap();
    const game = await page.evaluateHandle(() => window.__game!);
    await game.evaluate((g) => {
      const b9 = g.net.exits.find((x) => x.code === 'B9')!;
      const { edge, s } = g.net.atLineS('B', b9.s - 100);
      g.player!.placeAt(edge, s, edge.laneCenter(s, 1), 0);
    });
    await expect(page.locator('.guidance')).toContainText('直行通过 B9');
    await expect(page.locator('.lanes .recommended')).toHaveText('↑');
    for (const pad of ['.steer', '.gas', '.brk', '.nos', '[data-a="camera"]', '[data-a="signalLeft"]', '[data-a="signalRight"]', '[data-a="reset"]', '[data-a="pause"]']) {
      await expect(page.locator(`.touch ${pad}`)).toBeInViewport({ ratio: 1 });
    }
    await page.getByRole('button', { name: '左转向灯' }).tap();
    await expect.poll(() => game.evaluate((g) => g.session!.signal)).toBe(-1);
    await page.locator('.touch .gas').hover();
    await page.mouse.down();
    await page.getByRole('button', { name: '右转向灯' }).dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: false });
    await expect.poll(() => game.evaluate((g) => g.session!.signal)).toBe(1);
    await page.mouse.up();
    await page.locator('.touch .nos').hover();
    await page.mouse.down();
    await expect(page.locator('.nitro')).toHaveClass(/\bactive\b/);
    await page.mouse.move(400, 180);
    await page.mouse.up();
    await expect(page.locator('.nitro')).not.toHaveClass(/\bactive\b/);
    await page.locator('[data-a="reset"]').tap();
    await expect.poll(() => game.evaluate((g) => Math.abs(g.player!.speedKmh))).toBeLessThan(1);
    await page.locator('[data-a="pause"]').tap();
    await expect(page.locator('.touch')).toBeHidden();
    await page.locator('[data-act="resume"]').tap();
    await expect(page.locator('.touch .gas')).toBeVisible();
  });
});

interface BikeHandle {
  state: string;
  player: { speedKmh: number; dyn: { spec: { electric?: unknown }; boostOut: number } } | null;
  nitro: { level: number; active: boolean };
}

test('rides an e-bike ("电鸡") and lights the nitro', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __game?: BikeHandle }).__game?.state === 'menu', null, { timeout: 150_000 });
  await page.locator('.seg[data-name="mode"] button[data-v="free"]').click();
  await page.locator('.seg[data-name="traffic"] button[data-v="none"]').click();
  await page.locator('.seg[data-name="car"] button[data-v="ebike"]').click();
  await page.locator('select[data-name="start"]').selectOption('main:40');
  await page.locator('[data-act="start"]').click();
  await page.waitForFunction(() => (window as unknown as { __game?: BikeHandle }).__game?.state === 'driving');
  expect(await page.evaluate(() => !!(window as unknown as { __game: BikeHandle }).__game.player!.dyn.spec.electric)).toBe(true);
  await expect(page.locator('.nitro')).toBeVisible();
  // the demo autopilot keeps it in lane (and asks for the 60 km/h limit)
  await page.evaluate(() => ((window as unknown as { __game: { autopilot: boolean } }).__game.autopilot = true));
  await page.waitForFunction(() => ((window as unknown as { __game: BikeHandle }).__game.player?.speedKmh ?? 0) > 35, null, { timeout: 90_000 });
  // the limiter holds an e-bike to some 55 km/h...
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => (window as unknown as { __game: BikeHandle }).__game.player!.speedKmh)).toBeLessThan(56.5);
  // ...until the nitro lifts it
  await page.keyboard.down('ShiftLeft');
  await page.waitForFunction(() => (window as unknown as { __game: BikeHandle }).__game.nitro.active, null, { timeout: 10_000 });
  await page.waitForFunction(() => ((window as unknown as { __game: BikeHandle }).__game.player?.speedKmh ?? 0) > 57.5, null, { timeout: 20_000 });
  await page.keyboard.up('ShiftLeft');
  expect(errors.filter((e) => !/GPU stall|GL Driver Message|software WebGL/i.test(e))).toEqual([]);
});

interface RaceHandle {
  state: string;
  race: { state: string; clock: number; rivals: { car: { dyn: { vx: number } } }[] } | null;
}

test('starts a race against AI drivers with the rules switched off', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __game?: RaceHandle }).__game?.state === 'menu', null, { timeout: 150_000 });
  await page.locator('.seg[data-name="mode"] button[data-v="race"]').click();
  await expect(page.locator('[data-act="start"]')).toBeInViewport({ ratio: 1 });
  await page.locator('.seg[data-name="raceRivals"] button[data-v="3"]').click();
  await expect(page.locator('.menu .note')).toContainText('无视一切交通法规');
  // races start on the main line only
  expect(await page.locator('select[data-name="start"] option[value^="ramp:"]').count()).toBe(0);
  await page.locator('[data-act="start"]').click();
  await page.waitForFunction(() => (window as unknown as { __game: RaceHandle }).__game.race?.state === 'countdown');
  await expect(page.locator('.countdown')).toBeVisible();
  await expect(page.locator('.limit')).toBeHidden();
  await page.waitForFunction(() => (window as unknown as { __game: RaceHandle }).__game.race?.state === 'racing', null, { timeout: 30_000 });
  // the rivals get going
  await page.waitForFunction(() => (window as unknown as { __game: RaceHandle }).__game.race!.rivals.every((r) => r.car.dyn.vx > 8), null, { timeout: 60_000 });
  await expect(page.locator('.racepanel .pos')).toContainText('/4');
  expect(await page.locator('.stats .standing').count()).toBe(4);
  // one line per car in the standings
  const rowHeight = await page.locator('.stats .standing').first().evaluate((el) => el.getBoundingClientRect().height);
  expect(rowHeight).toBeLessThan(32);
  expect(errors.filter((e) => !/GPU stall|GL Driver Message|software WebGL/i.test(e))).toEqual([]);
});
