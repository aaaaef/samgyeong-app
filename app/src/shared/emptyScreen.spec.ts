// 미리 받기가 끊긴 뒤 링크를 눌러도 화면이 빈 채로 남지 않는다 (T6의 F-5)
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { closeDb, insertPass } from '../guest/testing/db';

test.afterAll(closeDb);

const PARTY = JSON.stringify({ members: ['daehwa', 'bupyeong', 'seohyeon'], walkMin: 7 });
async function seed(page: Page): Promise<void> {
  await page.addInitScript((value) => {
    for (const [area, key] of [[sessionStorage, 'samgyeong.demo.party.v1'], [localStorage, 'samgyeong.party.v1']] as const) {
      if (area.getItem(key) === null) area.setItem(key, value);
    }
  }, PARTY);
}
/** 화면 내용을 받는 요청만 끊는다. 주소의 구조를 묻는 요청과 문서는 그대로 둔다 */
async function cutContent(where: Page | BrowserContext, path: string): Promise<{ cut: number }> {
  const seen = { cut: 0 };
  await where.route((url) => url.pathname === path && url.searchParams.has('_rsc'), (route) => {
    if (route.request().headers()['next-router-segment-prefetch'] === '/_tree') return route.continue();
    seen.cut += 1;
    return route.abort('internetdisconnected');
  });
  return seen;
}
/** 옮겨 간 화면에서 새로 연 문서의 수 */
function watchDocuments(page: Page): { count: number } {
  const seen = { count: 0 };
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.count += 1;
  });
  return seen;
}

const MOVES = [
  ['S1→S2', '/?demo=1', 'a:text-is("통행첩 만들기")', '/make', '나는 누구'],
  ['대문→S4', '/start?demo=1', '[data-testid=start-shop]', '/s/konkuk-a', '이 자리 기준'],
  ['대문→S7', '/start?demo=1', '[data-testid=start-owner]', '/report/konkuk', '고른 시각'],
  ['S4→S2', '/s/konkuk-a?demo=1&entry=preview', '[data-testid=make-pass]', '/make', '나는 누구'],
  ['S4→S7', '/s/konkuk-a?demo=1&entry=preview', '[data-testid=open-konkuk-report]', '/report/konkuk', '고른 시각'],
  ['S2→S1', '/make?hub=konkuk&demo=1', 'a[href="/"]', '/', '동네마다 일어날 시각'],
  ['S3→S1', 'pass', 'a[href="/"]', '/', '동네마다 일어날 시각'],
] as const;

for (const [name, start, link, path, words] of MOVES) {
  // 끊긴 기록은 10초 뒤에 지워진다. 그 뒤에 누르면 Next가 다시 받지 않고 빈 화면을 남기던 때다
  for (const later of [0, 60_000]) {
    test(`${name}: 미리 받기가 끊기고 ${later / 1000}초 뒤에 눌러도 화면이 열린다`, async ({ page }) => {
      await page.clock.install();
      await seed(page);
      const content = await cutContent(page, path);
      await page.goto(start === 'pass' ? `/p/${await insertPass()}` : start);
      // 대문에는 시연 막대가 없다
      await expect(page.getByTestId(start.startsWith('/start') ? 'start-enter' : 'demo-bar')).toBeVisible();
      await expect.poll(() => content.cut).toBeGreaterThan(0);
      await page.clock.fastForward(later);
      const documents = watchDocuments(page);
      await page.locator(link).first().click();
      await page.waitForURL((url) => url.pathname === path);
      await expect(page.locator('main').getByText(words).first()).toBeVisible();
      await page.waitForTimeout(1500);
      expect(documents.count).toBe(1); // 한 번만 새로 연다
    });
  }
}

test('S2→S3: 만든 통행첩의 내용을 받지 못해도 통행첩이 열리고 한 번만 저장한다', async ({ page }) => {
  const saves: string[] = [];
  page.on('request', (r) => r.method() === 'POST' && saves.push(new URL(r.url()).pathname));
  await seed(page);
  await page.route((url) => url.pathname.startsWith('/p/') && url.searchParams.has('_rsc'), (r) => r.abort('internetdisconnected'));
  await page.goto('/make?hub=konkuk&demo=1');
  await page.getByTestId('make-pass').click();
  await page.waitForURL(/\/p\//);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1386');
  expect(saves).toEqual(['/api/passes']);
});

for (const demo of [1, 0]) {
  test(`${demo ? '시연' : '일반'}: 문서를 새로 열어도 일행·도보·동네와 모드가 남고 뒤로 갈 수 있다`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-17T20:00:00+09:00') });
    await seed(page);
    const content = await cutContent(page, '/make');
    await page.goto(`/?demo=${demo}`);
    await expect(page.getByTestId('member-2')).toBeVisible();
    await expect.poll(() => content.cut).toBeGreaterThan(0);
    await page.clock.fastForward(60_000);
    await page.getByTestId('hub-row-gangnam').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('강남에서 만나요');
    await expect(page.getByTestId('walk-value')).toHaveText('7분');
    await expect(page.getByRole('radio')).toHaveCount(3);
    await expect(page.getByTestId('demo-bar')).toHaveCount(demo);
    await page.goBack();
    await expect(page.getByTestId('member-2')).toBeVisible();
  });
}

test('제때 받은 화면은 문서를 새로 열지 않는다', async ({ page }) => {
  await seed(page);
  await page.goto('/?demo=1'); // 시연 일행을 넣는다
  await page.waitForLoadState('networkidle');
  await page.goto('/start?demo=1');
  await page.waitForLoadState('networkidle');
  const documents = watchDocuments(page);
  await page.getByTestId('start-shop').click();
  await expect(page.getByTestId('shop-name')).toBeVisible();
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('walk-value')).toHaveText('6분');
  await page.waitForTimeout(1200);
  expect(documents.count).toBe(0);
});

test.describe('서비스 워커', () => {
  test.use({ serviceWorkers: 'allow' });

  test('통신이 끊겨 있으면 저장해 둔 만들기 화면이 가게와 일행 그대로 열린다', async ({ page, context }) => {
    await page.clock.install();
    await seed(page);
    const content = await cutContent(context, '/make');
    await page.goto('/s/konkuk-a?demo=1&entry=preview');
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload(); // 첫 방문이 아니다
    await expect(page.getByTestId('make-pass')).toBeVisible();
    await expect.poll(() => content.cut).toBeGreaterThan(0);
    await page.clock.fastForward(60_000);
    await context.setOffline(true);
    await page.getByTestId('make-pass').click();
    await expect(page.getByTestId('pass-shop')).toHaveText('오늘의 자리 · 청춘포차 (시연용)');
    await expect(page.getByTestId('walk-value')).toHaveText('6분');
    await expect(page.getByRole('radio')).toHaveCount(3);
    await expect(page.getByTestId('demo-bar')).toBeVisible();
  });
});
