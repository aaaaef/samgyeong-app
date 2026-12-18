// 이미 있는 검사가 보지 않던 완료 기준. 나머지가 어느 검사에 있는지는 README의 표에 있다.
import { expect, test } from '@playwright/test';
import { closeDb, putPass, rows } from './lib/db';
import { DEMO_DATE, STATIONS, SHOPS, lastOf, readTimes, type Station } from './lib/oracle';
import { readScreen } from './lib/screen';
import { tap } from './lib/tap';

test.afterAll(closeDb);

const scans = async (ids: string[]) =>
  (await rows('select count(*)::int as n from qr_events where scan_id = any($1::uuid[])', [ids]))[0]!.n;

test('AC-25 한 기기로 대문 → 가게 체험 → 행사 비교 → 서울 리포트까지 가고 QR 기록이 DB에 없다', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/qr') && sent.push(r.postData()!));
  await page.goto('/start?demo=1');
  await tap(page.getByRole('link', { name: /테이블 QR 체험/ }));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(SHOPS['konkuk-a'].name);
  await tap(page.getByRole('link', { name: '건대 행사 시간 비교' }));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/20분 행사/);
  await tap(page.getByRole('link', { name: '서울 리포트' }).first());
  await expect(page).toHaveURL(/\/report\/seoul$/);
  await expect(page.getByText(/3,203시간/).first()).toBeVisible();
  expect(sent).toEqual([]);
});

test('AC-25 실제 QR은 새로고침을 세 번 해도 DB에 한 건이다', async ({ page }) => {
  const ids: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/qr') && ids.push((r.postDataJSON() as { scanId: string }).scanId));
  const open = async (go: () => Promise<unknown>) => {
    const done = page.waitForResponse('**/api/qr');
    await go();
    expect((await done).status()).toBe(204);
  };
  await open(() => page.goto('/s/konkuk-a?demo=0'));
  for (let i = 0; i < 3; i += 1) await open(() => page.reload());
  expect(new Set(ids).size).toBe(1);
  expect(await scans([ids[0]!])).toBe(1);
});

test('AC-08 시간대가 다른 휴대폰에서 링크를 열어도 같은 시각이 보인다', async ({ browser }) => {
  const members: Station[] = ['sau', 'geomam'];
  const token = await putPass({
    hub: 'hongdae', members, walk: 6, date: DEMO_DATE, isDemo: true, expiresAt: new Date(Date.now() + 86_400_000),
  });
  const seen = [];
  for (const timezoneId of ['Asia/Seoul', 'America/Los_Angeles', 'Pacific/Auckland']) {
    const context = await browser.newContext({ timezoneId });
    const page = await context.newPage();
    await page.goto(`/p/${token}`);
    await expect(page.getByText('23:47', { exact: true }).first()).toBeVisible();
    const s = await readScreen(page);
    expect(s.demoText).toContain('12월 18일 금요일 18:40');
    seen.push({ leave: s.leave, last: s.last, people: s.people, words: s.text.match(/종까지 [^가-힣]*\d+시간 \d+분/)?.[0] });
    await context.close();
  }
  expect(seen[0]!.leave!.min).toBe(1427);
  expect(seen[1]).toEqual(seen[0]);
  expect(seen[2]).toEqual(seen[0]);
});

test('AC-09 두 가게의 시각이 15개 귀가역 모두에서 원자료와 맞는다', async ({ page }) => {
  await page.goto('/s/konkuk-a?demo=1&entry=preview');
  for (const [id, shop] of Object.entries(SHOPS)) {
    for (const [station] of STATIONS) {
      await page.evaluate((s) => sessionStorage.setItem('samgyeong.demo.party.v1', JSON.stringify({ members: [s], walkMin: 5 })), station);
      await page.goto(`/s/${id}?entry=preview`);
      await expect(page.getByTestId('group-leave')).toBeVisible();
      const s = await readScreen(page);
      const last = lastOf('konkuk', station)!;
      expect(s.leave!.min, `${id} ${station}`).toBe(last - shop.walk - 15);
      expect(readTimes(s.leave!.text)).toEqual([last - shop.walk - 15]);
    }
  }
});
