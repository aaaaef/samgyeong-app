// S6·S7·S8 화면 검사. 행사 추천의 판정은 tests/acceptance/event.spec.ts가 한다.
import { expect, test, type Page } from '@playwright/test';
import { expectNoSideScroll, lookFirst, mockEmptyReports, watchErrors } from '../../tests/acceptance/helpers';

const SCREENS = ['/report/seoul', '/report/konkuk', '/about'];
const ready = {
  '/report/seoul': (page: Page) => page.getByTestId('seoul-total'),
  '/report/konkuk': (page: Page) => page.getByTestId('event-recommendation'),
  '/about': (page: Page) => page.getByTestId('source-timetable'),
} as Record<string, (page: Page) => ReturnType<Page['getByTestId']>>;

/** 글자와 바탕의 대비가 4.5:1보다 낮거나 44px보다 작은 것을 찾는다 */
const findUnreadable = (page: Page) =>
  page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const paint = (colors: string[]) => {
      ctx.clearRect(0, 0, 1, 1);
      for (const c of colors) {
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const bad: string[] = [];
    const main = document.querySelector('main')!;
    for (const el of main.querySelectorAll<HTMLElement>('*')) {
      const box = el.getBoundingClientRect();
      if (box.width === 0) continue;
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      if (text) {
        const back: string[] = [];
        for (let p: Element | null = el; p; p = p.parentElement) {
          back.unshift(getComputedStyle(p).backgroundColor);
        }
        const [a, b] = [paint([...back, getComputedStyle(el).color]), paint(back)].sort((x, y) => y - x);
        const ratio = (a! + 0.05) / (b! + 0.05);
        if (ratio < 4.5) bad.push(`대비 ${ratio.toFixed(2)}: ${text}`);
      }
      if (el.matches('a, button, summary') && (box.height < 44 || box.width < 44)) {
        bad.push(`크기 ${box.width}x${box.height}: ${el.textContent}`);
      }
    }
    return bad;
  });

for (const path of SCREENS) {
  for (const width of [360, 430]) {
    test(`AC-06 ${path} ${width}px: 넘침, 콘솔 오류, 대비, 누르는 크기`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      const errors = watchErrors(page);
      await mockEmptyReports(page);
      await page.goto(`${path}?demo=1`);
      await expect(ready[path]!(page)).toBeVisible();
      await expectNoSideScroll(page);
      expect(await findUnreadable(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test(`AC-21 DB가 멈춰도 ${path}의 공개 자료가 보인다`, async ({ page }) => {
    await page.route('**/api/**', (route) =>
      route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: '' } } }),
    );
    await page.goto(`${path}?demo=1`);
    await expect(ready[path]!(page)).toBeVisible();
    if (path === '/about') return;
    await expect(page.getByTestId('app-records')).toContainText('공개 자료는 그대로');
    if (path === '/report/seoul') await expect(page.getByTestId('seoul-row')).toHaveCount(41);
    // DB가 돌아오면 그 자리에서 다시 불러온다
    await page.unroute('**/api/**');
    await mockEmptyReports(page);
    await page.getByRole('button', { name: '기록 다시 불러오기' }).click();
    await expect(page.getByTestId('app-records')).toContainText('아직 모인 기록이 없어요');
  });
}

test('AC-13 잘린 밤 합은 3,203시간이고 41행이 큰 순서로 나온다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.goto('/report/seoul?demo=0');
  await expect(page.getByTestId('seoul-total')).toContainText('3,203시간');
  await expect(page.getByTestId('seoul-share')).toHaveText('58%');
  const rows = page.getByTestId('seoul-row');
  await expect(rows).toHaveCount(41);
  await expect(rows.first()).toContainText('강남성남23:34');
  const hours = (await rows.locator('td:last-child').allTextContents()).map(Number);
  expect(hours).toEqual([...hours].sort((a, b) => b - a));
  const late = page.getByRole('table', { name: '자정 넘어 운행 · 알리기 먼저' });
  await expect(late.getByTestId('seoul-row')).toHaveCount(5);
  await expect(late).toContainText('다음 날 00:15');
  await expect(page.getByTestId('timetable-note')).toContainText('조회일 2026-12-04, 2026-12-06');
});

test('AC-13 숫자는 파일에서 계산한다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.route('**/data/cut_rank.v1.json', async (route) => {
    const rows = (await (await route.fetch()).json()) as { hub: string; ph: number }[];
    await route.fulfill({ json: rows.filter((r) => r.hub === '건대') });
  });
  await page.goto('/report/seoul?demo=0');
  await expect(page.getByTestId('seoul-total')).toHaveAttribute('data-hours', '288');
  await expect(page.getByTestId('seoul-row')).toHaveCount(7);
});

test('AC-32 버스는 확인한 것과 확인하지 못한 것을 나눠 보여 준다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.goto('/report/seoul?demo=0');
  const bus = page.getByTestId('bus-note');
  await expect(bus).toHaveCount(1);
  for (const text of [
    '1151번 버스 · 강남역에서 다음 날 00:00까지 출발 · 서현역까지 환승 없음',
    '출처 경기버스정보 · 조회일 2026-12-17',
    '확인하지 못한 것',
    '교통 상황에 따라 막차가 달라질 수 있어요. 서현역 도착 시각은 확인하지 못했어요',
  ]) {
    await expect(bus).toContainText(text);
  }
  await expect(page.getByTestId('seoul-total')).toHaveAttribute('data-hours', '3203');
  await page.goto('/about');
  const source = page.getByTestId('source-bus-gangnam-seohyeon');
  for (const text of ['1151번', '경기버스정보', '2026-12-17', '확인 못 함']) {
    await expect(source).toContainText(text);
  }
});

test('AC-31 10건 미만은 숫자 대신 10건 미만으로 보인다', async ({ page }) => {
  await page.route('**/api/report/*', (route) =>
    route.fulfill({
      json: {
        area: 'konkuk',
        updatedAt: '2026-12-18T23:10:00+09:00',
        returns: [
          { hub: 'konkuk', region: 'hanam', n: null, few: true },
          { hub: 'konkuk', region: 'seongnam', n: 24, few: false },
        ],
        qrScans: { real: 0, demo: 37 },
      },
    }),
  );
  await page.goto('/report/konkuk?demo=0');
  await expect(page.getByTestId('return-konkuk-hanam')).toHaveText('하남10건 미만');
  await expect(page.getByTestId('return-konkuk-seongnam')).toHaveText('성남24건');
  await expect(page.getByTestId('qr-scans')).toContainText('시연 중에 들어온 횟수37회');
  // 앱 기록이 들어와도 추천은 그대로다
  await expect(page.getByTestId('event-recommendation')).toHaveAttribute('data-min', '1360');
  await page.goto('/report/seoul');
  await expect(page.getByTestId('return-konkuk-hanam')).toHaveText('건대입구 → 하남10건 미만');
});

test('AC-22 S8에 화면에서 쓴 자료와 기간이 모두 있다', async ({ page }) => {
  await page.goto('/about');
  for (const [id, ...texts] of [
    ['source-oa-22299', 'KT', '2026년 10월 16·17·23·24일', '모은 날2026-12-06 이전정확한 날짜는 기록이 없어요'],
    ['source-oa-22172', '911곳', '2025년 4분기', '모은 날2026-12-06 이전정확한 날짜는 기록이 없어요'],
    ['source-timetable', '카카오맵', '2026-12-04', '2026-12-06', '2026-12-17'],
  ] as const) {
    for (const text of texts) await expect(page.getByTestId(id)).toContainText(text);
  }
  const main = page.getByRole('main');
  for (const text of ['버스 미반영', '평일 기준', '지어낸 이름', 'SIL Open Font License 1.1']) {
    await expect(main).toContainText(text);
  }
});

test('C6 앱 기록은 한 번만 묻고, 방향과 예시 일행의 조회일을 따로 적는다', async ({ page }) => {
  let asked = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/report/')) asked += 1;
  });
  await mockEmptyReports(page);
  await page.goto('/report/konkuk?demo=1');
  await expect(page.getByTestId('event-dates')).toHaveText(
    '귀가 방향은 2026-12-04, 2026-12-06, 예시 일행은 2026-12-04에 조회했어요.',
  );
  await expect(page.getByTestId('app-records')).toContainText('아직 모인 기록이 없어요');
  expect(asked).toBe(1);
});

test('AC-26 적용한 추천을 되돌리고, 두 번 두드려도 적용이 남는다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.goto('/report/konkuk?demo=1');
  const start = page.getByTestId('event-start');
  await page.getByTestId('event-option-1400').click();
  await page.getByTestId('apply-recommendation').dblclick();
  await expect(start).toHaveAttribute('data-min', '1360');
  await expect(page.getByTestId('early-directions')).toHaveText('수원행 22:42');
  await expect(page.getByTestId('event-verdict')).toContainText('수원행만 22:42에 먼저');
  await page.getByTestId('undo-recommendation').click();
  await expect(start).toHaveAttribute('data-min', '1400');
  await expect(page.getByTestId('undo-recommendation')).toHaveCount(0);
  await expect(page.getByTestId('apply-recommendation')).toBeFocused();
});

test('AC-26 23:00이 안 되는 까닭과 22:40이 가장 늦은 까닭을 첫 화면에서 읽는다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.goto('/report/konkuk?demo=1');
  const verdict = page.getByTestId('event-verdict');
  const why = page.getByTestId('event-why');
  await expect(verdict).toContainText('23:00에 시작하면 7개 중 5개 방향이 끝나기 전에');
  await expect(why).toContainText('22:50에 시작하면 4개로 줄어요');
  const bar = (await page.getByTestId('apply-recommendation').boundingBox())!;
  const text = (await why.boundingBox())!;
  expect(text.y + text.height).toBeLessThan(bar.y);
  expect(bar.y + bar.height).toBeLessThanOrEqual(740);
});

test('AC-25 S7에서 S6으로, 두 화면에서 S1과 S8로 간다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.goto('/report/konkuk?demo=1');
  await page.getByRole('link', { name: '서울 리포트' }).first().click();
  await expect(page).toHaveURL(/\/report\/seoul$/);
  await lookFirst(page);
  await page.getByRole('link', { name: '건대 행사 시간' }).first().click();
  await expect(page).toHaveURL(/\/report\/konkuk$/);
  await page.getByRole('link', { name: '자료 기간과 출처 보기' }).click();
  await expect(page.getByTestId('source-oa-22172')).toBeVisible();
  for (const path of ['/report/konkuk', '/report/seoul']) {
    await page.goto(path);
    await page.getByRole('link', { name: '첫 화면' }).first().click();
    await expect(page.getByTestId('top-hub')).toBeVisible();
  }
});

test('막차 자료를 못 읽으면 다시 불러올 수 있다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.route('**/data/cut_rank.v1.json', (route) => route.abort());
  await page.goto('/report/konkuk?demo=0');
  const retry = page.getByRole('button', { name: '다시 불러오기', exact: true });
  await expect(retry).toBeVisible();
  await page.unroute('**/data/cut_rank.v1.json');
  await retry.click();
  await expect(page.getByTestId('event-recommendation')).toHaveAttribute('data-min', '1360');
});

test('주말에는 주의 문구가 붙고 시연 모드에는 없다', async ({ page }) => {
  await mockEmptyReports(page);
  await page.clock.setFixedTime(new Date('2026-12-19T20:00:00+09:00'));
  await page.goto('/report/konkuk?demo=0');
  const note = page.getByTestId('timetable-note');
  await expect(note).toContainText('오늘은 평일 시간표와 다를 수 있어요');
  await page.goto('/report/konkuk?demo=1');
  await expect(note).toContainText('조회일');
  await expect(note).not.toContainText('오늘은 평일 시간표와');
});
