// S3 통행첩 보기와 인정 종 (명세 S3, B1~B5)
import { expect, test, type Page } from '@playwright/test';
import { expectNoSideScroll, watchErrors } from '../../../tests/acceptance/helpers';
import { breakPass, closeDb, insertPass, setExpiry } from '../testing/db';
import { countRings, makePass, openMake } from '../testing/page';

test.afterAll(closeDb);

const THREE = ['daehwa', 'bupyeong', 'seohyeon'];
const bell = (page: Page) => page.getByTestId('bell');
const words = (page: Page) => page.getByTestId('bell-words');
const at = (hhmm: string, date = '2026-12-18') => new Date(`${date}T${hhmm}:00+09:00`);

/**
 * 화면을 가리거나 다시 보이게 한다. 창이 없는 브라우저는 탭을 바꿔도 hidden이 되지 않아
 * 화면이 읽는 값과 사건을 바꾼다. 타이머는 계속 돈다.
 */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }, hidden);
}

async function turnOn(page: Page): Promise<void> {
  await page.getByTestId('bell-toggle').click();
  await expect(bell(page)).toHaveAttribute('data-on', 'true');
  await expect(bell(page)).toContainText('화면이 꺼지거나 닫히면 제때 울리지 않아요');
}

test('AC-10 종은 한 번만 울리고, 새로고침하거나 00:01이 되어도 다시 울리지 않는다', async ({ page }) => {
  const errors = watchErrors(page);
  const rings = await countRings(page);
  await page.goto(`/p/${await insertPass()}`);
  await expect(page.getByTestId('demo-bar')).toBeVisible(); // 시연 통행첩은 탭을 시연 모드로 바꾼다
  await expect(words(page)).toHaveText('종까지 4시간 28분');
  await turnOn(page);

  await page.getByTestId('demo-jump-bell').click();
  await expect(words(page)).toHaveText('곧 일어날 시간이에요');
  expect(rings).toEqual({ sound: 0, vibrate: 0 });
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:28', { timeout: 8000 });
  await expect.poll(() => rings).toEqual({ sound: 1, vibrate: 1 });
  await expect(bell(page)).toHaveAttribute('data-rung', 'true');

  await page.reload();
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:28');
  await expect(bell(page)).toContainText('종이 한 번 울렸어요');
  await page.getByTestId('demo-jump-0001').click();
  await expect(words(page)).toHaveText('막차를 놓쳤을 수 있어요. 실제 운행을 확인하세요');
  await page.getByTestId('demo-jump-bell').click();
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:28', { timeout: 8000 });
  await page.waitForTimeout(500);
  expect(rings).toEqual({ sound: 1, vibrate: 1 });
  expect(errors).toEqual([]);
});

test('AC-09 가게 A에서 B로 옮기면 첫 종이 23:07에서 23:03이 되고 종은 한 번만 울린다', async ({ page, context }) => {
  const ringsB = await countRings(page);
  await openMake(page, { demo: true, members: THREE, query: 'hub=konkuk&shop=konkuk-a' });
  await makePass(page);
  await expect(page.getByTestId('group-leave')).toHaveText('23:07');
  await expect(page.getByTestId('pass-shop')).toHaveText('오늘의 자리 · 청춘포차 (시연용)');
  await turnOn(page);

  // A의 통행첩을 다른 탭에도 열어 둔다
  const tabA = await context.newPage();
  const ringsA = await countRings(tabA);
  await tabA.goto(page.url());
  await expect(bell(tabA)).toHaveAttribute('data-on', 'true');

  await page.goto('/make?hub=konkuk&shop=konkuk-b');
  await makePass(page);
  await expect(page.getByTestId('group-leave')).toHaveText('23:03');
  await expect(bell(page)).toHaveAttribute('data-on', 'false');
  await turnOn(page);
  await expect(bell(tabA)).toHaveAttribute('data-on', 'false'); // B2 이전 종은 꺼진다

  for (const tab of [page, tabA]) await tab.getByTestId('demo-jump-bell').click();
  await expect(words(page)).toContainText('지금 일어나세요', { timeout: 8000 });
  await expect(words(tabA)).toContainText('지금 일어나세요', { timeout: 8000 });
  await page.waitForTimeout(500);
  expect(ringsB).toEqual({ sound: 1, vibrate: 1 });
  expect(ringsA).toEqual({ sound: 0, vibrate: 0 });
});

test('B3 같은 통행첩을 탭 두 개에 열어도 한 곳에서만 울린다', async ({ page, context }) => {
  const path = `/p/${await insertPass()}`;
  const other = await context.newPage();
  const rings = [await countRings(page), await countRings(other)];
  await page.goto(path);
  await turnOn(page);
  await other.goto(path);
  await expect(bell(other)).toHaveAttribute('data-on', 'true');
  await other.getByRole('heading', { level: 1 }).click(); // 새 탭의 소리를 푼다
  for (const tab of [page, other]) await tab.getByTestId('demo-jump-bell').click();
  for (const tab of [page, other]) {
    await expect(words(tab)).toContainText('지금 일어나세요', { timeout: 8000 });
  }
  await page.waitForTimeout(500);
  expect(rings[0]!.sound + rings[1]!.sound).toBe(1);
  expect(rings[0]!.vibrate + rings[1]!.vibrate).toBe(1);
});

test('AC-11 사우행 종은 23:47에 울리고 막차는 다음 날 00:08로 보인다', async ({ page }) => {
  const rings = await countRings(page);
  await openMake(page, { demo: true, members: ['sau'], walkMin: 6, query: 'hub=hongdae' });
  await expect(page.getByTestId('last-sau')).toHaveText('막차 다음 날 00:08');
  await makePass(page);
  await expect(page.getByTestId('group-leave')).toHaveText('23:47');
  await expect(page.getByTestId('group-last')).toHaveText('첫 막차 다음 날 00:08');
  await turnOn(page);
  await page.getByTestId('demo-jump-bell').click();
  await expect(page.getByTestId('demo-clock')).toHaveAttribute('data-min', '1426');
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 다음 날 00:08', { timeout: 8000 });
  await expect(page.getByTestId('demo-clock')).toHaveAttribute('data-min', '1427');
  await expect.poll(() => rings).toEqual({ sound: 1, vibrate: 1 });
});

test('B4 이미 종 시각이 지난 화면을 열면 소리 없이 문구만 보여 준다', async ({ page }) => {
  const rings = await countRings(page);
  const path = `/p/${await insertPass()}`;
  await page.goto(path);
  await turnOn(page);
  // 화면을 닫은 사이에 종 시각이 지났다
  await page.evaluate(() => {
    const offset = Date.parse('2026-12-18T23:10:00+09:00') - Date.now();
    sessionStorage.setItem('samgyeong.demo.offset.v1', String(offset));
  });
  await page.reload();
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:28');
  await page.getByRole('heading', { level: 1 }).click();
  await page.waitForTimeout(700);
  expect(rings).toEqual({ sound: 0, vibrate: 0 });
  await expect(page.getByTestId('bell-toggle')).toBeDisabled();
  await expect(bell(page)).not.toContainText('종을 켰어요');
});

test('B5 잠든 사이 종 시각이 지나고 다시 보이면 그때 한 번 울리고, 막차 뒤면 울리지 않는다', async ({ page }) => {
  const rings = await countRings(page);
  await page.clock.install({ time: at('22:50') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}?demo=0`);
  await expect(words(page)).toHaveText('종까지 18분');
  await turnOn(page);
  await page.clock.fastForward('20:00'); // 화면이 멈춰 있던 20분
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:28');
  await expect.poll(() => rings).toEqual({ sound: 1, vibrate: 1 });

  await page.goto(`/p/${await insertPass({ isDemo: false, serviceDate: '2026-12-21' })}`);
  await page.clock.setSystemTime(at('23:00', '2026-12-21'));
  await expect(words(page)).toHaveText('곧 일어날 시간이에요');
  await turnOn(page);
  await page.clock.setSystemTime(at('23:50', '2026-12-21'));
  await page.clock.runFor(1000);
  await expect(words(page)).toContainText('막차를 놓쳤을 수 있어요');
  await page.waitForTimeout(500);
  expect(rings).toEqual({ sound: 1, vibrate: 1 });
});

test('B5 가려진 사이 now가 되면 울리지 않고, 다시 보이는 순간 한 번 울린다', async ({ page }) => {
  const rings = await countRings(page);
  await page.clock.install({ time: at('23:00') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}?demo=0`);
  await turnOn(page);
  await setHidden(page, true);
  await page.clock.runFor('09:00');
  await expect(bell(page)).toHaveAttribute('data-state', 'now'); // 가려져 있어도 시각은 흐른다
  await page.waitForTimeout(300);
  expect(rings).toEqual({ sound: 0, vibrate: 0 });
  await expect(bell(page)).toHaveAttribute('data-rung', 'false');

  await setHidden(page, false);
  await expect.poll(() => rings).toEqual({ sound: 1, vibrate: 1 });
  await expect(bell(page)).toHaveAttribute('data-rung', 'true');
  await setHidden(page, true);
  await setHidden(page, false);
  await page.waitForTimeout(300);
  expect(rings).toEqual({ sound: 1, vibrate: 1 });
});

test('B5 late가 될 때까지 가려져 있었으면 다시 보여도 울리지 않는다', async ({ page }) => {
  const rings = await countRings(page);
  await page.clock.install({ time: at('23:00') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}?demo=0`);
  await turnOn(page);
  await setHidden(page, true);
  await page.clock.runFor('09:00');
  await expect(bell(page)).toHaveAttribute('data-state', 'now');
  await page.clock.runFor('16:00');
  await setHidden(page, false);
  await expect(words(page)).toContainText('막차를 놓쳤을 수 있어요');
  await page.waitForTimeout(300);
  expect(rings).toEqual({ sound: 0, vibrate: 0 });
});

test('B5 가려진 탭이 먼저 시각을 봐도 보고 있는 탭이 울린다', async ({ page, context }) => {
  const path = `/p/${await insertPass()}`;
  const back = await context.newPage();
  const [rings, ringsBack] = [await countRings(page), await countRings(back)];
  await back.goto(path);
  await turnOn(back);
  await page.goto(path);
  await page.getByRole('heading', { level: 1 }).click();
  await expect(bell(page)).toHaveAttribute('data-on', 'true');
  await setHidden(back, true);
  await back.getByTestId('demo-jump-bell').click();
  await expect(words(back)).toContainText('지금 일어나세요', { timeout: 8000 });
  await page.getByTestId('demo-jump-bell').click();
  await expect(words(page)).toContainText('지금 일어나세요', { timeout: 8000 });
  await expect.poll(() => rings).toEqual({ sound: 1, vibrate: 1 });
  await setHidden(back, false); // 이미 다른 탭이 울렸다
  await page.waitForTimeout(500);
  expect(ringsBack).toEqual({ sound: 0, vibrate: 0 });
});

test('종 상태는 명세의 경계에서 바뀐다', async ({ page }) => {
  await page.clock.install({ time: at('22:57') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}?demo=0`);
  for (const [time, state] of [
    ['22:57', 'before'],
    ['22:58', 'soon'],
    ['23:08', 'now'],
    ['23:23', 'now'],
    ['23:24', 'late'],
  ] as const) {
    await page.clock.setSystemTime(at(time));
    await page.clock.runFor(1000);
    await expect(bell(page), time).toHaveAttribute('data-state', state);
  }
});

test('영업일 전에 연 통행첩은 before다', async ({ page }) => {
  await page.clock.install({ time: at('23:30', '2026-12-17') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}?demo=0`);
  await expect(bell(page)).toHaveAttribute('data-state', 'before');
  await expect(words(page)).toHaveText('종까지 23시간 38분');
  await expect(page.getByTestId('bell-toggle')).toBeEnabled();
});

test('주말 영업일에는 주의 문구를 보이고 종을 켤 수 없다', async ({ page }) => {
  await page.clock.install({ time: at('20:00', '2026-12-19') });
  await page.goto(`/p/${await insertPass({ isDemo: false, serviceDate: '2026-12-19' })}?demo=0`);
  await expect(page.getByTestId('timetable-note')).toContainText('오늘은 평일 시간표와 다를 수 있어요');
  await expect(page.getByTestId('bell-toggle')).toBeDisabled();
});

test('일반 통행첩을 열면 시연 탭도 일반 모드가 된다', async ({ page }) => {
  await page.goto('/?demo=1');
  await expect(page.getByTestId('demo-bar')).toBeVisible();
  await page.clock.install({ time: at('22:00') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}`);
  await expect(page.getByTestId('demo-bar')).toHaveCount(0);
  await expect(words(page)).toHaveText('종까지 1시간 8분');
});

test('링크만 받은 사람도 나를 고르고 종을 켠다. 종은 고른 사람의 시각에 울린다', async ({ page }) => {
  const rings = await countRings(page);
  await page.clock.install({ time: at('23:00') });
  await page.goto(`/p/${await insertPass({ isDemo: false })}?demo=0`);
  await expect(page.getByTestId('person-daehwa').getByRole('radio')).toBeChecked();
  await turnOn(page);
  await page.getByTestId('person-seohyeon').click();
  await expect(bell(page)).toHaveAttribute('data-on', 'true'); // 켜 둔 종은 나를 따라온다
  await page.clock.setSystemTime(at('23:09'));
  await page.clock.runFor(1000);
  await expect(bell(page)).toHaveAttribute('data-state', 'soon');
  expect(rings.sound).toBe(0);
  await page.clock.setSystemTime(at('23:11'));
  await page.clock.runFor(1000);
  await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:31');
  await expect.poll(() => rings).toEqual({ sound: 1, vibrate: 1 });
});

test('공유하기는 기기 공유 창을 열고, 안 되면 링크를 복사한다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const w = window as unknown as { shared: string[]; shareFails: string | null };
    w.shared = [];
    w.shareFails = null;
    Navigator.prototype.share = async (data) => {
      if (w.shareFails) throw new DOMException('', w.shareFails);
      w.shared.push(data!.text!);
    };
  });
  const token = await insertPass();
  const url = `https://samgyeong.example/p/${token}`;
  await page.goto(`/p/${token}`);
  await page.getByTestId('share').click();
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual([
    `[삼경] 건대입구에서 만나요\n23:08 대화행 (막차 23:28)\n23:11 서현행 (막차 23:31)\n평일 지하철 막차 기준\n${url}`,
  ]);

  const failWith = (name: string) =>
    page.evaluate((n) => {
      (window as unknown as { shareFails: string }).shareFails = n;
    }, name);
  await failWith('AbortError'); // 공유 창을 그냥 닫았다
  await page.getByTestId('share').click();
  await expect(page.getByTestId('pass-message')).toBeEmpty();
  await failWith('NotAllowedError');
  await page.getByTestId('share').click();
  await expect(page.getByTestId('pass-message')).toHaveText('링크를 복사했어요');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
});

test('공유하기를 빠르게 두 번 눌러도 링크 복사로 넘어가지 않는다', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { calls: number; finish?: () => void };
    w.calls = 0;
    Navigator.prototype.share = () => {
      w.calls += 1;
      if (w.finish) return Promise.reject(new DOMException('', 'InvalidStateError'));
      return new Promise<void>((resolve) => {
        w.finish = () => {
          w.finish = undefined;
          resolve();
        };
      });
    };
  });
  const calls = () => page.evaluate(() => (window as unknown as { calls: number }).calls);
  await page.goto(`/p/${await insertPass()}`);
  await page.getByTestId('share').dblclick();
  await page.waitForTimeout(300);
  expect(await calls()).toBe(1);
  await expect(page.getByTestId('pass-message')).toBeEmpty();
  // 공유 창을 닫으면 다시 열 수 있다
  await page.evaluate(() => (window as unknown as { finish(): void }).finish());
  await page.getByTestId('share').click();
  expect(await calls()).toBe(2);
});

test('건대 통행첩에만 행사 시간 비교 링크가 있다', async ({ page }) => {
  await page.goto(`/p/${await insertPass()}`);
  await expect(page.getByTestId('open-konkuk-report')).toHaveAttribute('href', '/report/konkuk');
  await openMake(page, { demo: true, members: THREE, query: 'hub=seongsu' });
  await makePass(page);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1385');
  await expect(page.getByTestId('open-konkuk-report')).toHaveCount(0);
});

test('없음, 만료, 일시 오류를 나눠 안내하고 일시 오류는 다시 시도한다', async ({ page }) => {
  const errors = watchErrors(page);
  const title = page.getByRole('heading', { level: 1 });
  await page.goto('/p/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(title).toHaveText('통행첩을 찾을 수 없어요');
  await page.goto(`/p/${await insertPass({ expiresInMs: -1000 })}`);
  await expect(title).toHaveText('기간이 지난 통행첩이에요');
  await expectNoSideScroll(page);
  expect(errors).toEqual([]);

  const token = await insertPass();
  const fix = await breakPass(token);
  await page.goto(`/p/${token}`);
  await expect(title).toHaveText('지금은 통행첩을 불러오지 못했어요');
  await page.getByTestId('pass-retry').click();
  await expect(page.getByTestId('pass-retry')).toBeEnabled();
  await fix();
  await page.getByTestId('pass-retry').click();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('AC-19 열어 둔 화면도 실제 만료 시각이 되면 닫힌다', async ({ page }) => {
  await page.goto(`/p/${await insertPass({ expiresInMs: 4000 })}`);
  await page.getByTestId('demo-jump-start').click(); // 시연 시계를 되돌려도 늘지 않는다
  await expect(page.getByTestId('group-leave')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('기간이 지난 통행첩이에요', {
    timeout: 8000,
  });
});

/** 통행첩을 다시 조회한 횟수 */
function watchLookups(page: Page): { count: number } {
  const seen = { count: 0 };
  page.on('request', (r) => {
    if (r.method() === 'GET' && new URL(r.url()).pathname.startsWith('/api/passes/')) seen.count += 1;
  });
  return seen;
}
const goOnline = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));
/** 열고 화면 코드가 움직일 때까지 기다린다. 그 전에 시계를 돌리면 화면이 세지 못한다 */
async function openAndWait(page: Page, token: string): Promise<void> {
  await page.goto(`/p/${token}?demo=1`);
  await expect(page.getByTestId('demo-bar')).toBeVisible();
}

test('AC-18 일시 오류로 연 통행첩은 5초·15초·60초 뒤, 그 뒤 60초마다 조회해 저절로 열린다', async ({ page }) => {
  const token = await insertPass();
  const fix = await breakPass(token);
  const lookups = watchLookups(page);
  await page.clock.install();
  await openAndWait(page, token);
  const problem = page.getByTestId('pass-problem');
  await expect(problem).toContainText('누르지 않아도 저절로 다시 열어 볼게요');
  await expectNoSideScroll(page);
  await page.getByTestId('pass-retry').focus();
  // 조회하는 동안 화면이 조금이라도 바뀌면 센다
  await problem.evaluate((box) => {
    const w = window as unknown as { changes: number };
    w.changes = 0;
    new MutationObserver((list) => (w.changes += list.length)).observe(box, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  });
  for (const [seconds, total] of [[5, 1], [15, 2], [60, 3], [60, 4], [60, 5]] as const) {
    await page.clock.runFor((seconds - 2) * 1000);
    expect(lookups.count).toBe(total - 1);
    const answered = page.waitForResponse('**/api/passes/*');
    await page.clock.runFor(2000);
    expect((await answered).status()).toBe(503);
    await page.waitForTimeout(100);
    expect(lookups.count).toBe(total);
  }
  expect(await page.evaluate(() => (window as unknown as { changes: number }).changes)).toBe(0);
  await expect(page.getByTestId('pass-retry')).toBeFocused();

  await fix();
  await page.clock.runFor(60_000);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  await page.clock.runFor(180_000);
  await goOnline(page);
  expect(lookups.count).toBe(6);
});

test('AC-18 통신이 돌아오거나 화면이 다시 보이면 바로 조회하고, 가려진 화면과 떠난 화면은 조회하지 않는다', async ({ page }) => {
  const token = await insertPass();
  await breakPass(token);
  const lookups = watchLookups(page);
  await page.clock.install();
  await openAndWait(page, token);
  await expect(page.getByTestId('pass-problem')).toBeVisible();
  const expectLookups = async (total: number) => {
    await expect.poll(() => lookups.count).toBe(total);
    await page.waitForTimeout(150);
    expect(lookups.count).toBe(total);
  };
  await page.clock.runFor(5000);
  await expectLookups(1);
  await goOnline(page);
  await expectLookups(2);
  await page.clock.runFor(5000); // 처음부터 다시 센다
  await expectLookups(3);

  await setHidden(page, true);
  await page.clock.runFor(300_000);
  await goOnline(page);
  await expectLookups(3);
  await setHidden(page, false);
  await expectLookups(4);
  await page.clock.runFor(5000);
  await expectLookups(5);

  await page.getByRole('link', { name: '만날 동네 고르기' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByTestId('pass-problem')).toHaveCount(0);
  await page.clock.runFor(300_000);
  await goOnline(page);
  await expectLookups(5);
});

test('AC-18 조회하는 동안에는 누르거나 통신이 돌아와도 또 조회하지 않는다', async ({ page }) => {
  const token = await insertPass();
  const fix = await breakPass(token);
  await page.clock.install();
  const lookups = watchLookups(page);
  let answer = () => {};
  await page.route('**/api/passes/*', async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  });
  await openAndWait(page, token);
  await page.clock.runFor(5000);
  await expect.poll(() => lookups.count).toBe(1);
  await goOnline(page);
  await page.getByTestId('pass-retry').click();
  await expect(page.getByTestId('pass-retry')).toHaveText('불러오는 중');
  expect(lookups.count).toBe(1);
  await fix();
  answer();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  expect(lookups.count).toBe(1);
});

test('AC-19 없음과 만료는 다시 조회하지 않고, 조회하다가 만료를 알게 되면 멈춘다', async ({ page }) => {
  const lookups = watchLookups(page);
  const title = page.getByRole('heading', { level: 1 });
  await page.clock.install();
  const stayQuiet = async (words: string, total: number) => {
    await expect(title).toHaveText(words);
    await page.clock.runFor(300_000);
    await goOnline(page);
    await setHidden(page, true);
    await setHidden(page, false);
    await page.waitForTimeout(200);
    expect(lookups.count).toBe(total);
  };
  await openAndWait(page, 'AAAAAAAAAAAAAAAAAAAAAA');
  await stayQuiet('통행첩을 찾을 수 없어요', 0);
  await openAndWait(page, await insertPass({ expiresInMs: -1000 }));
  await stayQuiet('기간이 지난 통행첩이에요', 0);

  const token = await insertPass();
  const fix = await breakPass(token);
  await openAndWait(page, token);
  await expect(title).toHaveText('지금은 통행첩을 불러오지 못했어요');
  await setExpiry(token, new Date(Date.now() - 1000));
  await fix();
  await page.clock.runFor(5000);
  await stayQuiet('기간이 지난 통행첩이에요', 1);
});

test('AC-18 B4 종 시각이 지난 뒤 저절로 열린 통행첩은 소리를 내지 않는다', async ({ page }) => {
  const rings = await countRings(page);
  const token = await insertPass({ isDemo: false });
  await page.clock.install({ time: at('23:00') });
  await page.goto(`/p/${token}?demo=0`);
  await turnOn(page);
  const fix = await breakPass(token);
  await page.reload();
  await expect(page.getByTestId('pass-problem')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).click(); // 소리를 막아 둔 것이 아니다
  await page.clock.setSystemTime(at('23:09'));
  await fix();
  await expect(async () => {
    await goOnline(page);
    await expect(words(page)).toHaveText('지금 일어나세요. 막차 23:28', { timeout: 1000 });
  }).toPass();
  await page.clock.runFor(3000);
  await page.waitForTimeout(500);
  expect(rings).toEqual({ sound: 0, vibrate: 0 });
  await expect(bell(page)).toHaveAttribute('data-rung', 'false');
});
