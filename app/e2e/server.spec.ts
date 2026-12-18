// 서버의 시계와 DB를 바꿔 가며 보는 검사. 서버를 직접 켜고 끄므로 3001의 다른 서버를 끄고 한 명으로 돌린다.
//   OWN_SERVER=1 WORKERS=1 PORT=3001 npx playwright test -c e2e --project=server   (먼저 npm run build)
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeDb, rows, savedPasses } from './lib/db';
import { koreaTime } from './lib/oracle';
import { readScreen } from './lib/screen';
import { DbGate, startServer, stopServer } from './lib/server';
import { tap } from './lib/tap';
import { PENDING } from './lib/user';

test.describe.configure({ mode: 'serial' });
const FRIDAY = '2026-12-18';
const gate = new DbGate();
test.afterAll(async () => {
  stopServer();
  await gate.close();
  await closeDb();
});

/** 기기 시계를 맞춘 새 휴대폰 */
async function phone(browser: Browser, at?: Date): Promise<Page> {
  const context = await browser.newContext();
  await context.clock.install(at ? { time: at } : undefined);
  return context.newPage();
}
const make = (page: Page) => tap(page.getByRole('button', { name: '통행첩 만들기' }));

test('AC-19 AC-29 금요일 23:10에 만든 시연 통행첩은 토요일 08:00에 열리고 23:10에 온라인과 오프라인에서 만료된다', async ({ browser }) => {
  const friday = koreaTime(FRIDAY, 23 * 60 + 10);
  await startServer({ at: friday });
  const mine = await phone(browser, friday);
  await mine.goto('/?demo=1');
  await mine.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await tap(mine.getByRole('button', { name: '서현역 친구 합류' }));
  await tap(mine.getByRole('button', { name: '다음 날 00:01' })); // 시연 시계를 옮겨도 만료는 그대로다
  await tap(mine.getByRole('link', { name: '통행첩 만들기' }));
  await mine.waitForURL(/\/make/);
  await make(mine);
  await mine.waitForURL(/\/p\//);
  const path = new URL(mine.url()).pathname;
  const { pass } = (await (await mine.request.get(`/api${path.replace('/p/', '/passes/')}`)).json()) as { pass: { expiresAt: string } };
  const lifetime = Date.parse(pass.expiresAt) - friday.getTime();
  expect(Math.abs(lifetime - 86_400_000)).toBeLessThan(60_000);
  await mine.reload(); // 휴대폰에 사본이 남는다

  // 서버와 휴대폰이 토요일 아침이 된다
  const at = async (min: number) => {
    const time = koreaTime('2026-12-19', min);
    await startServer({ at: time });
    const other = await phone(browser, time);
    const response = await other.goto(path);
    const api = await other.request.get(`/api${path.replace('/p/', '/passes/')}`);
    return { other, status: response!.status(), api: api.status() };
  };
  const morning = await at(8 * 60);
  expect(morning.api).toBe(200);
  expect((await readScreen(morning.other)).leave).toEqual({ min: 1388, text: '23:08' });
  const close = await at(23 * 60 + 9);
  expect(close.api).toBe(200);
  const after = await at(23 * 60 + 12);
  expect(after.api).toBe(410);
  expect((await readScreen(after.other)).leave).toBeNull();
  await expect(after.other.getByText(/기간이 지난|만료/).first()).toBeVisible();
  for (const p of [morning.other, close.other, after.other]) await p.context().close();

  // 사본을 가진 휴대폰은 통신이 없다
  const saturday = async (min: number) => {
    await mine.clock.setSystemTime(koreaTime('2026-12-19', min));
    await mine.reload().catch(() => undefined);
    return readScreen(mine);
  };
  await mine.context().setOffline(true);
  expect((await readScreen(mine)).leave?.min).toBe(1388);
  await saturday(8 * 60);
  // 서비스 워커의 시계는 옮길 수 없다. 화면이 실제 시각으로 닫는 것만 본다
  expect((await saturday(23 * 60 + 12)).leave).toBeNull();
  await mine.context().close();
});

test('AC-29 서버 날짜가 한 달 뒤여도 시연 통행첩은 12월 18일로 만들어지고 24시간 간다', async ({ browser }) => {
  const now = koreaTime('2027-01-20', 600);
  await startServer({ at: now });
  const page = await phone(browser, now);
  await page.goto('/?demo=1');
  await tap(page.getByRole('button', { name: '서현역 친구 합류' }));
  await tap(page.getByRole('link', { name: '통행첩 만들기' }));
  await page.waitForURL(/\/make/);
  const request = page.waitForRequest('**/api/passes');
  await make(page);
  await page.waitForURL(/\/p\//);
  const key = ((await request).postDataJSON() as { idempotencyKey: string }).idempotencyKey;
  const [row] = await rows(
    `select service_date::text as date, extract(epoch from expires_at)::float8 as expires from passes where idempotency_key = $1`,
    [key],
  );
  expect(row!.date).toBe(FRIDAY);
  expect(Math.abs((row!.expires as number) * 1000 - now.getTime() - 86_400_000)).toBeLessThan(60_000);
  await page.context().close();
});

test('AC-18 DB가 꺼진 채 만든 통행첩은 DB가 켜지면 하나만 저장된다', async ({ browser }) => {
  await gate.open();
  const db = gate.url;
  await gate.close();
  await startServer({ db });
  const page = await phone(browser);
  const keys: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/passes')) keys.push((r.postDataJSON() as { idempotencyKey: string }).idempotencyKey);
  });
  await page.goto('/?demo=1');
  await tap(page.getByRole('button', { name: '서현역 친구 합류' }));
  await tap(page.getByRole('link', { name: '통행첩 만들기' }));
  await page.waitForURL(/\/make/);
  await make(page);
  await expect(page.getByText(PENDING).first()).toBeVisible({ timeout: 15_000 });
  for (let i = 0; i < 3; i += 1) {
    const sent = keys.length;
    await page.clock.fastForward(61_000);
    await expect.poll(() => keys.length).toBeGreaterThan(sent);
    await page.waitForTimeout(500);
  }
  expect(await savedPasses([keys[0]!])).toEqual({ [keys[0]!]: 0 });

  await gate.open();
  await expect(async () => {
    await page.clock.fastForward(61_000);
    await expect(page.getByText('통행첩을 저장했어요').first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  expect(new Set(keys).size).toBe(1);
  expect(await savedPasses([keys[0]!])).toEqual({ [keys[0]!]: 1 });
  await tap(page.getByRole('link', { name: '통행첩 보기' }));
  await expect(page.getByText('23:08', { exact: true }).first()).toBeVisible();
  await page.context().close();
});

test('AC-21 DB가 꺼져도 S1, S4, S6, S7, S8이 열리고 내용이 보인다', async ({ browser }) => {
  await gate.close();
  await startServer({ db: gate.url });
  const page = await phone(browser);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  for (const [path, text] of [
    ['/?demo=1', '홍대입구'],
    ['/s/konkuk-a', '이 자리 기준'],
    ['/report/seoul', '3,203'],
    ['/report/konkuk', '22:40'],
    ['/about', 'OA-22299'],
  ] as const) {
    await page.goto(path);
    if (path === '/s/konkuk-a') {
      const first = await readScreen(page);
      expect(first.members.length).toBeGreaterThan(0);
    }
    await expect(page.getByText(text).first()).toBeVisible();
    expect((await readScreen(page)).text).not.toMatch(/NaN|undefined|Application error/);
  }
  expect(errors).toEqual([]);
  await page.context().close();
});
