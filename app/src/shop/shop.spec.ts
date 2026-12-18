// S4 가게 QR 화면. 서버가 필요한 곳은 요청을 가로채 흉내 낸다.
import { expect, test, type Page } from '@playwright/test';
import { addMember, expectNoSideScroll, watchErrors } from '../../tests/acceptance/helpers';

interface Scan {
  scanId: string;
  shopId: string;
  isDemo: boolean;
}

/** QR 집계 요청을 모두 모은다 */
async function watchScans(page: Page, status = 204): Promise<Scan[]> {
  const scans: Scan[] = [];
  await page.route('**/api/qr', (route) => {
    scans.push(route.request().postDataJSON());
    return route.fulfill({ status });
  });
  return scans;
}
const leave = (page: Page) => page.getByTestId('group-leave');
const row = (page: Page, station: string) => page.getByTestId(`seat-time-${station}`);
/** 화면이 준비되고 남은 요청이 모두 나갈 때까지 기다린다 */
const settle = async (page: Page) => {
  await expect(page.getByTestId('add-member')).toBeVisible();
  await page.waitForLoadState('networkidle');
};

test('AC-12 없는 가게 QR은 다시 고르기를 안내하고 집계하지 않는다', async ({ page }) => {
  const scans = await watchScans(page);
  await page.goto('/s/no-such-shop?demo=0');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '이 QR은 쓸 수 없어요. 가게를 골라 주세요',
  );
  await expect(page.getByTestId(/^shop-option-/)).toHaveCount(2);
  for (const id of ['konkuk-a', 'konkuk-b']) {
    await expect(page.getByTestId(`shop-option-${id}`)).toContainText('시연용');
  }
  await expectNoSideScroll(page);
  await page.getByTestId('shop-option-konkuk-b').click();
  await expect(page.getByTestId('shop-name')).toHaveText('달빛식당 (시연용)');
  await settle(page);
  // QR을 찍은 것이 아니고, 일반 모드도 그대로다
  expect(scans).toEqual([]);
  await expect(page.getByTestId('demo-bar')).toHaveCount(0);
});

test('AC-09 대화·부평·서현의 첫 종이 가게 A 23:07, 가게 B 23:03이다', async ({ page }) => {
  await watchScans(page);
  await page.goto('/s/konkuk-a?demo=0');
  await page.getByTestId('use-example').click();
  await expect(leave(page)).toHaveAttribute('data-min', '1387');
  await expect(leave(page)).toHaveText('23:07');
  await expect(page.getByText('대화행이 먼저 일어나요')).toBeVisible();
  await expect(row(page, 'daehwa')).toContainText('막차 23:28 − 도보 6분 − 여유 15분');
  await expect(row(page, 'bupyeong')).toHaveAttribute('data-min', '1390');
  await expect(row(page, 'seohyeon')).toHaveAttribute('data-min', '1390');
  await expect(page.getByTestId('timetable-note')).toContainText('평일 지하철 막차 기준 · 조회일');

  // 기기에 일행이 있으므로 다른 가게의 QR을 찍으면 바로 계산한다
  await page.goto('/s/konkuk-b');
  await expect(leave(page)).toHaveAttribute('data-min', '1383');
  await expect(leave(page)).toHaveText('23:03');
  await expect(row(page, 'daehwa')).toContainText('막차 23:28 − 도보 10분 − 여유 15분');
});

test('AC-25 체험 진입은 집계 0건이고 새로고침해도 0건이다', async ({ page }) => {
  const scans = await watchScans(page);
  await page.goto('/?demo=1'); // 시연 일행을 넣는다
  await expect(page.getByTestId('top-hub')).toBeVisible();
  await page.goto('/start?demo=1');
  await page.getByTestId('start-shop').click();
  await expect(page).toHaveURL(/\/s\/konkuk-a\?demo=1&entry=preview$/);
  // 시연 일행 대화·부평이 이어진다
  await expect(leave(page)).toHaveAttribute('data-min', '1387');
  await settle(page);
  await page.reload();
  await settle(page);
  expect(scans).toEqual([]);
});

test('AC-25 실제 진입은 새로고침해도 같은 scanId이고 가게마다 다르다', async ({ page }) => {
  const scans = await watchScans(page);
  await page.goto('/s/konkuk-a?demo=0');
  await settle(page);
  expect(scans).toHaveLength(1);
  expect(scans[0]).toMatchObject({ shopId: 'konkuk-a', isDemo: false });
  expect(Object.keys(scans[0]!).sort()).toEqual(['isDemo', 'scanId', 'shopId']);

  await page.reload();
  await settle(page);
  expect(new Set(scans.map((s) => s.scanId)).size).toBe(1);

  // 화면 안에서 나갔다 돌아와도 더 보내지 않는다
  const before = scans.length;
  await page.getByTestId('open-konkuk-report').click();
  await expect(page).toHaveURL(/\/report\/konkuk$/);
  await page.goBack();
  await settle(page);
  expect(scans).toHaveLength(before);

  await page.goto('/s/konkuk-b?demo=1');
  await settle(page);
  expect(scans.at(-1)).toMatchObject({ shopId: 'konkuk-b', isDemo: true });
  expect(scans.at(-1)!.scanId).not.toBe(scans[0]!.scanId);
});

test('AC-21 집계가 실패해도 화면이 열리고 다시 보내지 않는다', async ({ page }) => {
  const scans = await watchScans(page, 503);
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(String(e)));
  await page.goto('/s/konkuk-a?demo=0');
  await page.getByTestId('use-example').click();
  await expect(leave(page)).toHaveText('23:07');
  // 5초 뒤의 재시도도 없어야 한다
  await page.waitForTimeout(6_000);
  expect(scans).toHaveLength(1);
  expect(crashes).toEqual([]);
});

test('AC-21 집계 응답이 오지 않아도 화면을 쓸 수 있다', async ({ page }) => {
  await page.route('**/api/qr', () => {});
  await page.goto('/s/konkuk-a?demo=0');
  await page.getByTestId('use-example').click();
  await expect(leave(page)).toHaveText('23:07');
});

test('AC-34 넓은 화면의 QR 주소로 들어오면 집계가 0건이다', async ({ page }) => {
  const scans = await watchScans(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/s/konkuk-a?demo=0');
  await settle(page);
  const qr = page.getByTestId('desktop-qr');
  await expect(qr).toHaveAttribute('data-url', /entry=preview/);
  const url = new URL((await qr.getAttribute('data-url'))!);
  scans.length = 0;

  const phone = await page.context().newPage();
  const phoneScans = await watchScans(phone);
  await phone.goto(url.pathname + url.search);
  await settle(phone);
  expect(phoneScans).toEqual([]);
  await phone.close();
});

test('AC-06 360px과 430px에서 넘침·콘솔 오류가 없고 누르는 곳이 44px 이상이다', async ({ page }) => {
  const errors = watchErrors(page);
  await watchScans(page);
  for (const width of [360, 430]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/s/konkuk-a?demo=1');
    await page.evaluate(() => sessionStorage.removeItem('samgyeong.demo.party.v1'));
    await page.reload();
    await settle(page);
    await expectSizes(page);
    for (const s of ['hanam', 'suji', 'uijeongbu', 'hanam']) await addMember(page, s);
    await expectSizes(page);
    await expectNoSideScroll(page);
    await page.goto('/s/none');
    await expect(page.getByTestId('shop-unknown')).toBeVisible();
    await expectSizes(page);
    await expectNoSideScroll(page);
  }
  expect(errors).toEqual([]);
});

async function expectSizes(page: Page) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main a, main button')]
      .map((e) => ({ name: e.textContent, box: e.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ name }) => name),
  );
  expect(small).toEqual([]);
}

test('4명까지 고르고, 자정을 넘긴 막차는 다음 날로 보인다', async ({ page }) => {
  await watchScans(page);
  await page.goto('/s/konkuk-a?demo=0');
  await addMember(page, 'hanam');
  // 하남검단산 막차 24:09, 인정 종 23:48
  await expect(leave(page)).toHaveAttribute('data-min', '1428');
  await expect(row(page, 'hanam')).toContainText('막차 다음 날 00:09 − 도보 6분 − 여유 15분');
  for (const s of ['suwon', 'suwon', 'daehwa']) await addMember(page, s);
  await expect(page.getByTestId('add-member')).toBeDisabled();
  await expect(page.getByText('4명까지 비교할 수 있어요')).toBeVisible();
  await expect(leave(page)).toHaveText('22:42');
  await expect(page.getByText('수원행 2명이 먼저 일어나요')).toBeVisible();
  await expect(row(page, 'suwon')).toContainText('수원행 2명');
  await page.getByTestId('remove-member-1').click();
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(3);
  await expect(page.getByTestId('add-member')).toBeEnabled();
});

test('인정 종이 자정을 넘으면 다음 날을 붙인다', async ({ page }) => {
  await page.route('**/data/timetable.v1.json', async (route) => {
    const table = await (await route.fetch()).json();
    table.last.konkuk.hanam.min = 1475;
    return route.fulfill({ json: table });
  });
  await page.goto('/s/konkuk-a?demo=0&entry=preview');
  await addMember(page, 'hanam');
  await expect(leave(page)).toHaveAttribute('data-min', '1454');
  await expect(leave(page)).toHaveText('다음 날 00:14');
});

test('막차를 모르는 일행이 있으면 첫 종과 통행첩 버튼을 내지 않는다', async ({ page }) => {
  await page.route('**/data/timetable.v1.json', async (route) => {
    const table = await (await route.fetch()).json();
    table.last.konkuk.daehwa = null;
    return route.fulfill({ json: table });
  });
  await page.goto('/s/konkuk-a?demo=0&entry=preview');
  await page.getByTestId('use-example').click();
  await expect(page.getByTestId('seat-unknown')).toContainText('대화행 막차를 아직 확인하지 못했어요');
  await expect(leave(page)).toHaveCount(0);
  await expect(page.getByTestId('make-pass')).toHaveCount(0);
  await expect(row(page, 'daehwa')).toContainText('막차 미확인');
  await expect(row(page, 'daehwa')).toHaveAttribute('data-min', '');
  await expect(row(page, 'bupyeong')).toHaveAttribute('data-min', '1390');
  await page.getByTestId('remove-member-0').click();
  await expect(leave(page)).toHaveText('23:10');
  await expect(page.getByTestId('make-pass')).toBeVisible();
});

test('시연 모드와 일반 모드의 일행이 섞이지 않고 저장된 도보도 그대로다', async ({ page }) => {
  await watchScans(page);
  const real = JSON.stringify({ members: ['suwon'], walkMin: 9 });
  await page.goto('/about?demo=0');
  await page.evaluate((v) => localStorage.setItem('samgyeong.party.v1', v), real);

  await page.goto('/s/konkuk-a?demo=1');
  await expect(page.getByTestId('use-example')).toBeVisible();
  await page.getByTestId('use-example').click();
  await expect(leave(page)).toHaveText('23:07');
  expect(await page.evaluate(() => localStorage.getItem('samgyeong.party.v1'))).toBe(real);

  await page.goto('/s/konkuk-a?demo=0');
  await expect(leave(page)).toHaveText('22:42');
  await addMember(page, 'daehwa');
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('samgyeong.party.v1')!)),
  ).toEqual({ members: ['suwon', 'daehwa'], walkMin: 9 });
  const demo = await page.evaluate(() => sessionStorage.getItem('samgyeong.demo.party.v1'));
  expect(JSON.parse(demo!).members).toEqual(['daehwa', 'bupyeong', 'seohyeon']);
});

test('통행첩 만들기는 가게를 붙여 S2로, 행사 비교는 S7로 간다', async ({ page }) => {
  await watchScans(page);
  await page.goto('/s/konkuk-b?demo=1');
  await expect(page.getByTestId('open-konkuk-report')).toHaveText('건대 행사 시간 비교');
  await expect(page.getByText('청춘포차 (시연용) 기준 예시 일행(대화·부평·서현)으로 계산해요.')).toBeVisible();
  await page.getByTestId('use-example').click();
  await expect(page.getByTestId('make-pass')).toHaveAttribute('href', '/make?hub=konkuk&shop=konkuk-b');
  await page.getByTestId('make-pass').click();
  await expect(page).toHaveURL(/\/make\?hub=konkuk&shop=konkuk-b$/);
  await page.goBack();
  await page.getByTestId('open-konkuk-report').click();
  await expect(page).toHaveURL(/\/report\/konkuk$/);
});

test('주말에는 평일 시간표와 다를 수 있다고 알리고 시연에서는 알리지 않는다', async ({ page }) => {
  await watchScans(page);
  // 12월 20일 일요일 01:00은 토요일 영업일이다
  await page.clock.install({ time: new Date('2026-12-20T01:00:00+09:00') });
  await page.goto('/s/konkuk-a?demo=0');
  await page.getByTestId('use-example').click();
  await expect(page.getByRole('note')).toContainText('오늘은 평일 시간표와 다를 수 있어요');
  await page.goto('/s/konkuk-a?demo=1');
  await page.getByTestId('use-example').click();
  await expect(leave(page)).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(0);
});

test.describe('첫 인정 종이 지난 뒤의 안내', () => {
  const notice = (page: Page) => page.getByTestId('bell-notice');
  const NOW = '지금 일어나세요. 막차 23:28';
  const LATE = '막차를 놓쳤을 수 있어요. 실제 운행을 확인하세요';
  /** 일반 모드로 그 시각에 가게 A를 열고 예시 일행(첫 종 23:07, 막차 23:28)을 넣는다 */
  const openAt = async (page: Page, time: string) => {
    await watchScans(page);
    await page.clock.install({ time: new Date(time) });
    await page.goto('/s/konkuk-a?demo=0');
    await page.getByTestId('use-example').click();
    await expect(leave(page)).toHaveText('23:07');
    // 기준 안내도 같은 시계를 읽는다. 이것이 보이면 시계가 준비된 것이다
    await expect(page.getByTestId('timetable-note')).toBeVisible();
  };

  for (const [time, state, text] of [
    ['2026-12-18T23:06:00+09:00', null, ''],
    ['2026-12-18T23:07:00+09:00', 'now', NOW],
    ['2026-12-18T23:22:00+09:00', 'now', NOW],
    ['2026-12-18T23:23:00+09:00', 'late', LATE],
    ['2026-12-19T00:01:00+09:00', 'late', LATE],
  ] as const) {
    test(`${time.slice(5, 16)}에는 ${state ?? '안내 없음'}`, async ({ page }) => {
      await openAt(page, time);
      if (!state) return expect(notice(page)).toHaveCount(0);
      await expect(notice(page)).toHaveAttribute('data-state', state);
      await expect(notice(page)).toHaveText(text);
      // 큰 시각 바로 다음에 온다
      await expect(page.locator('[data-testid="group-leave"] + [data-testid="bell-notice"]')).toBeVisible();
      // 360px에서도 한 줄이다
      const lines = await notice(page).evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        return new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines).toBe(1);
      await expectNoSideScroll(page);
    });
  }

  test('화면을 켜 둔 채 시각이 지나면 문구가 바뀐다', async ({ page }) => {
    await openAt(page, '2026-12-18T23:06:30+09:00');
    await expect(notice(page)).toHaveCount(0);
    await page.clock.runFor(40_000);
    await expect(notice(page)).toHaveText(NOW);
    await page.clock.runFor(16 * 60_000);
    await expect(notice(page)).toHaveText(LATE);
  });

  test('일반 모드 토요일에는 주말 안내만 보인다', async ({ page }) => {
    for (const time of ['2026-12-19T23:10:00+09:00', '2026-12-20T00:01:00+09:00']) {
      await openAt(page, time);
      await expect(page.getByRole('note')).toContainText('평일 시간표와 다를 수 있어요');
      await expect(notice(page)).toHaveCount(0);
      await page.evaluate(() => localStorage.clear());
    }
  });

  test('시연에서는 시연 시계를 따른다', async ({ page }) => {
    await watchScans(page);
    // 실제로는 일요일 낮이다
    await page.clock.install({ time: new Date('2026-12-20T12:00:00+09:00') });
    await page.goto('/s/konkuk-a?demo=1');
    await page.getByTestId('use-example').click();
    await page.getByTestId('demo-jump-2231').click();
    await expect(leave(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await page.getByTestId('demo-jump-0001').click();
    await expect(notice(page)).toHaveText(LATE);
    await page.getByTestId('demo-jump-start').click();
    await expect(notice(page)).toHaveCount(0);
  });

  test('안내의 글자 대비가 4.5:1 이상이다', async ({ page }) => {
    await openAt(page, '2026-12-18T23:07:00+09:00');
    const ratio = await notice(page).evaluate((el) => {
      const light = (color: string) => {
        const [r, g, b] = color.match(/\d+/g)!.map((v) => {
          const c = Number(v) / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const { color, backgroundColor } = getComputedStyle(el);
      const [a, b] = [light(color), light(backgroundColor)].sort((x, y) => y - x);
      return (a! + 0.05) / (b! + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

test('막차표를 못 읽으면 다시 불러올 수 있다', async ({ page }) => {
  let broken = true;
  await page.route('**/data/timetable.v1.json', (route) =>
    broken ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.goto('/s/konkuk-a?demo=0&entry=preview');
  await page.getByTestId('use-example').click();
  await expect(page.getByRole('alert').filter({ hasText: '막차표' })).toBeVisible();
  broken = false;
  await page.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(leave(page)).toHaveText('23:07');
});
