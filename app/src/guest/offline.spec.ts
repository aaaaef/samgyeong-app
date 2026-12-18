// 통신이 끊겼을 때 (명세 7번). 서비스 워커는 이 파일에서만 켠다
import { expect, test, type Page } from '@playwright/test';
import { breakPass, closeDb, count, insertPass, setExpiry } from './testing/db';
import { lookFirst, makePass, openMake, watchPosts } from './testing/page';

test.use({ serviceWorkers: 'allow' });
test.afterAll(closeDb);

const THREE = ['daehwa', 'bupyeong', 'seohyeon'];
const SCREENS = ['/', '/start', '/make', '/s/konkuk-a', '/s/konkuk-b', '/data/timetable.v1.json'];

/** 이름이 name으로 시작하는 저장 공간에 남은 주소 */
const keptIn = (page: Page, name: string) =>
  page.evaluate(async (prefix) => {
    const paths: string[] = [];
    for (const n of (await caches.keys()).filter((k) => k.startsWith(prefix))) {
      for (const r of await (await caches.open(n)).keys()) paths.push(new URL(r.url).pathname);
    }
    return paths;
  }, name);

/** 설치가 끝나고 이 화면을 맡을 때까지 기다린다 */
async function workerReady(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  expect((await keptIn(page, 'samgyeong-screens')).sort()).toEqual([...SCREENS].sort());
  // 배포 이름이 비면 새 배포를 알아보지 못한다. 배포 id를 넣어 빌드했으면 그 값이어야 한다
  const builds = [...new Set(await keptBuilds(page))];
  expect(builds).toHaveLength(1);
  expect(builds[0]).toMatch(/^[\w-]{8,}$/);
  expect(builds[0]).not.toBe('unknown');
  if (process.env.NEXT_DEPLOYMENT_ID) expect(builds[0]).toBe(process.env.NEXT_DEPLOYMENT_ID);
}
/** 저장된 화면마다 적힌 배포 이름. 막차표는 뺀다 */
const keptBuilds = (page: Page) =>
  page.evaluate(async () => {
    const builds: (string | null)[] = [];
    for (const name of await caches.keys()) {
      if (name.startsWith('samgyeong-assets')) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const copy = (await cache.match(request))!;
        if (copy.headers.get('content-type')?.includes('text/html')) {
          builds.push(copy.headers.get('x-samgyeong-build'));
        }
      }
    }
    return builds;
  });
/** 저장된 화면이 쓰는데 저장되지 않은 파일. 브라우저 캐시에 가려지지 않게 직접 대조한다 */
const missingAssets = (page: Page) =>
  page.evaluate(async () => {
    const missing: string[] = [];
    let used = 0;
    for (const name of await caches.keys()) {
      if (name.startsWith('samgyeong-assets')) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const html = await (await cache.match(request))!.text();
        for (const path of html.match(/\/_next\/static\/[^"'\\\s<>()]+/g) ?? []) {
          used += 1;
          if (!(await caches.match(path))) missing.push(path);
        }
      }
    }
    return { used, missing: [...new Set(missing)] };
  });

const passKept = (page: Page, token: string) =>
  expect.poll(async () => (await keptIn(page, 'samgyeong-passes')).includes(`/p/${token}`));

test('AC-17 통신을 끊고 새로고침해도 순위가 계산된다', async ({ page, context }) => {
  await page.goto('/?demo=1');
  await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'hongdae');
  await workerReady(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'hongdae');
  await page.getByTestId('demo-add-seohyeon').click();
  await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'konkuk');
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('AC-17 S1만 연 적이 있어도 통신 없이 S2와 S4가 열린다', async ({ page, context }) => {
  await page.goto('/?demo=1');
  await workerReady(page);
  await context.setOffline(true);
  await page.goto('/make?hub=konkuk&shop=konkuk-b');
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1383');
  await expect(page.getByTestId('walk-value')).toHaveText('10분');
  await page.goto('/s/konkuk-a?demo=1&entry=preview');
  await expect(page.getByRole('heading').first()).toBeVisible();
});

test('AC-18 통신 없이 S1에서 S2로 가서 만든 통행첩이 연결된 뒤 하나만 저장된다', async ({ page, context }) => {
  const sent = watchPosts(page);
  await page.goto('/?demo=1');
  await workerReady(page);
  await context.setOffline(true);
  await page.reload();
  await page.getByTestId('demo-add-seohyeon').click();
  await lookFirst(page);
  await page.getByRole('link', { name: '통행첩 만들기' }).click();
  await lookFirst(page);
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  await page.goto('/');
  await expect(page.getByTestId('outbox-pending')).toHaveText(
    '아직 저장하지 못했어요. 연결되면 자동으로 보낼게요',
  );
  await context.setOffline(false);
  await page.getByTestId('outbox-link').click();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  const keys = new Set(sent.map((s) => s.body.idempotencyKey as string));
  expect(keys.size).toBe(1);
  expect(await count('passes', [...keys][0]!)).toBe(1);
});

test('연 적 있는 통행첩만 통신 없이 다시 열린다', async ({ page, context }) => {
  // 화면 안에서 옮겨 온 통행첩도 남는다
  await openMake(page, { demo: true, members: THREE });
  await workerReady(page);
  const token = await makePass(page);
  await passKept(page, token).toBe(true);
  const unseen = await insertPass();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  await page.getByTestId('bell-toggle').click();
  await expect(page.getByTestId('bell')).toHaveAttribute('data-on', 'true');
  await page.goto(`/p/${unseen}`);
  await expect(page.getByTestId('offline-page')).toContainText('연결이 끊겨 통행첩을 열 수 없어요');
  await context.setOffline(false);
  await page.getByRole('link', { name: '다시 시도하기' }).click();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('서비스 워커가 맡기 전에 바로 연 통행첩도 통신 없이 다시 열린다', async ({ page, context }) => {
  const token = await insertPass();
  await page.goto(`/p/${token}`);
  await passKept(page, token).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('AC-19 AC-29 통신이 없어도 실제 만료 시각이 지나면 사본을 버린다. 시연 시계는 만료를 늘리지 않는다', async ({ page, context }) => {
  const token = await insertPass({ expiresInMs: 9000 });
  const until = Date.now() + 9000;
  await page.goto(`/p/${token}`);
  await workerReady(page);
  await passKept(page, token).toBe(true);
  await context.setOffline(true);
  await page.getByTestId('demo-jump-start').click();
  await page.reload();
  await expect(page.getByTestId('group-leave')).toBeVisible(); // 만료 전에는 열린다
  await page.goto('/');
  await page.waitForTimeout(Math.max(0, until - Date.now()) + 300);

  await page.goto(`/p/${token}`);
  await expect(page.getByTestId('offline-page')).toContainText('기간이 지난 통행첩이에요');
  await page.getByRole('link', { name: '만날 동네 고르기' }).click();
  await expect(page.getByTestId('top-hub')).toBeVisible();
  expect(await keptIn(page, 'samgyeong-passes')).not.toContain(`/p/${token}`);

  await context.setOffline(false);
  await page.goto(`/p/${token}`);
  await expect(page.getByTestId('pass-problem')).toContainText('기간이 지난 통행첩이에요');
});

test('통신이 될 때 만료를 확인하면 남겨 둔 사본도 버린다', async ({ page }) => {
  const token = await insertPass();
  await page.goto(`/p/${token}`);
  await workerReady(page);
  await passKept(page, token).toBe(true);
  await setExpiry(token, new Date(Date.now() - 1000));
  await page.reload();
  await expect(page.getByTestId('pass-problem')).toBeVisible();
  await passKept(page, token).toBe(false);
});

test('서버가 통행첩을 읽지 못하면 남겨 둔 사본을 보여 주고 덮어쓰지 않는다', async ({ page }) => {
  const token = await insertPass();
  await page.goto(`/p/${token}`);
  await workerReady(page);
  await passKept(page, token).toBe(true);
  const fix = await breakPass(token);
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  }
  await fix();
});

test('AC-18 일시 오류였다가 저절로 열린 통행첩도 통신 없이 다시 열린다', async ({ page, context }) => {
  const token = await insertPass();
  const fix = await breakPass(token);
  await page.goto(`/p/${token}`);
  await expect(page.getByTestId('pass-problem')).toBeVisible();
  await workerReady(page);
  expect(await keptIn(page, 'samgyeong-passes')).toEqual([]);
  await fix();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388', { timeout: 25_000 });
  await passKept(page, token).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('새로 배포하면 저장된 옛 화면과 옛 파일을 모두 바꾼다', async ({ page, context }) => {
  const token = await insertPass();
  await page.goto(`/p/${token}`);
  await workerReady(page);
  await passKept(page, token).toBe(true);
  // 저장된 화면을 모두 옛 배포의 것으로 바꿔 둔다
  await page.evaluate(async () => {
    const old = '/_next/static/chunks/old-build.js';
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      if (name.startsWith('samgyeong-assets')) await cache.put(old, new Response('', { status: 200 }));
      else {
        for (const request of await cache.keys()) {
          const copy = (await cache.match(request))!;
          if (!copy.headers.has('x-samgyeong-build')) continue;
          const headers = new Headers(copy.headers);
          headers.set('x-samgyeong-build', 'old');
          await cache.put(request, new Response(`<h1>옛 화면</h1><script src="${old}"></script>`, { headers }));
        }
      }
    }
  });

  await page.goto('/make?hub=konkuk'); // 통신이 되면 저장된 것보다 새 화면이 먼저다
  await expect(page.getByText('옛 화면')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const left: string[] = [];
        for (const name of await caches.keys()) {
          const cache = await caches.open(name);
          for (const request of await cache.keys()) {
            const copy = (await cache.match(request))!;
            if (copy.headers.get('x-samgyeong-build') === 'old' || request.url.includes('old-build')) {
              left.push(request.url);
            }
          }
        }
        return left;
      }),
    )
    .toEqual([]);
  // 옛 파일을 지우면서 지금 쓰는 파일까지 지우지 않았다
  const assets = await missingAssets(page);
  expect(assets.used).toBeGreaterThan(0);
  expect(assets.missing).toEqual([]);

  await context.setOffline(true);
  await page.goto('/?demo=1');
  await expect(page.getByTestId('top-hub')).toBeVisible();
  await page.goto(`/p/${token}`);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('통신은 되는데 답이 늦으면 저장된 화면을 먼저 보여 준다', async ({ page, context }) => {
  await page.goto('/?demo=1');
  await workerReady(page);
  let held = 0;
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (request.serviceWorker() && new URL(request.url()).pathname === '/') {
      held += 1;
      await new Promise((r) => setTimeout(r, 15_000));
    }
    await route.continue().catch(() => {});
  });
  const from = Date.now();
  await page.reload({ waitUntil: 'commit' });
  await expect(page.getByTestId('top-hub')).toBeVisible({ timeout: 9000 });
  expect(held).toBe(1);
  expect(Date.now() - from).toBeLessThan(10_000);
  await context.unrouteAll({ behavior: 'ignoreErrors' });
});

test('저장 요청은 서비스 워커를 거치지 않고 남지도 않는다', async ({ page }) => {
  await openMake(page, { demo: true, members: THREE });
  await workerReady(page);
  const response = page.waitForResponse('**/api/passes');
  await makePass(page);
  expect((await response).fromServiceWorker()).toBe(false);
  expect((await keptIn(page, '')).filter((p) => p.startsWith('/api/'))).toEqual([]);
});
