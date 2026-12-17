// 통행첩 주소가 Referer로 나가지 않는다. 브라우저가 알려 주는 값이 아니라 서버가 받은 머리글을 본다
import { createServer, request as ask, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { closeDb, insertPass } from './testing/db';
import { lookFirst, makePass, openMake } from './testing/page';

interface Seen {
  path: string;
  referer: string;
}
let server: Server;
let seen: { path: string; referer: string | undefined }[] = [];
const leaked = (): Seen[] => seen.filter((s): s is Seen => s.referer !== undefined);

/** 앱 앞에 서서 받은 머리글을 적고 그대로 넘긴다. 서비스 워커의 요청도 여기를 지난다 */
test.beforeEach(async ({ baseURL }) => {
  seen = [];
  const app = new URL(baseURL!);
  server = createServer((req, res) => {
    seen.push({ path: req.url!, referer: req.headers.referer });
    const on = ask(
      { host: app.hostname, port: app.port, path: req.url, method: req.method, headers: req.headers },
      (from) => {
        res.writeHead(from.statusCode!, from.headers);
        from.pipe(res);
      },
    );
    on.on('error', () => res.destroy());
    res.on('close', () => on.destroy());
    req.pipe(on);
  });
  await new Promise<void>((done) => server.listen(0, 'localhost', done));
});
test.afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});
test.afterAll(closeDb);

const origin = () => `http://localhost:${(server.address() as AddressInfo).port}`;

for (const serviceWorkers of ['block', 'allow'] as const) {
  test.describe(`서비스 워커 ${serviceWorkers === 'allow' ? '켬' : '끔'}`, () => {
    test.use({ serviceWorkers });

    test('통행첩을 열고, 옮겨 다니고, 새 창으로 열어도 Referer가 없다', async ({ page, context }) => {
      const token = await insertPass();
      await page.goto(`${origin()}/p/${token}`);
      await expect(page.getByTestId('timetable-note')).toContainText('조회');
      if (serviceWorkers === 'allow') {
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
        await page.reload(); // 이제 서비스 워커가 받아 온다
        await expect(page.getByTestId('timetable-note')).toContainText('조회');
      }

      // 화면 안에서 옮기기
      await page.getByTestId('open-konkuk-report').click();
      await page.waitForURL(/\/report\/konkuk/);
      await page.goBack();
      await expect(page.getByTestId('bell')).toBeVisible();

      // 문서를 새로 여는 이동과 새 창
      const opened = context.waitForEvent('page');
      await page.evaluate(() => {
        const link = Object.assign(document.createElement('a'), { href: '/about', target: '_blank', rel: 'opener' });
        document.body.append(link);
        link.click();
      });
      const other = await opened;
      await other.waitForLoadState('networkidle');
      expect(await other.evaluate(() => document.referrer)).toBe('');
      await page.evaluate(() => window.location.assign('/report/seoul'));
      await page.waitForURL(/\/report\/seoul/);
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.referrer)).toBe('');

      expect(seen.some((s) => s.path.startsWith('/_next/static/'))).toBe(true);
      expect(seen.some((s) => s.path.startsWith('/data/timetable'))).toBe(true);
      expect(leaked()).toEqual([]);

      // 이 방법으로 Referer가 보이는지 확인한다
      await page.evaluate(() => fetch('/api/report/seoul', { referrerPolicy: 'unsafe-url' }));
      expect(leaked()).toEqual([{ path: '/api/report/seoul', referer: `${origin()}/report/seoul` }]);
    });
  });
}

test('방금 만든 통행첩으로 옮겨 가도 Referer가 없다', async ({ page }) => {
  // openMake는 baseURL로 연다. 같은 길을 기록하는 주소로 연다
  const goto = page.goto.bind(page);
  page.goto = (url, options) => goto(new URL(url, origin()).href, options);
  await openMake(page, { demo: true, members: ['daehwa', 'bupyeong'] });
  await lookFirst(page);
  await makePass(page);
  await expect(page.getByTestId('timetable-note')).toContainText('조회');
  await page.waitForLoadState('networkidle');
  expect(seen.some((s) => s.path === '/api/passes')).toBe(true);
  expect(leaked()).toEqual([]);
});
