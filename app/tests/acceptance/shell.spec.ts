// F12 홈 화면 추가와 넓은 화면, F10 시연 막대. T0가 통과시킨다.
import { expect, test } from '@playwright/test';
import { expectNoSideScroll, mockEmptyReports, watchErrors } from './helpers';

const BASE = 'https://samgyeong.example';
const SCREENS = ['/', '/make', '/p/none', '/s/konkuk-a', '/report/seoul', '/report/konkuk', '/about'];

test('AC-33 manifest와 아이콘 4개', async ({ page, request }) => {
  await page.goto('/?demo=0');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({
    name: '삼경 三更',
    short_name: '삼경',
    start_url: '/start',
    display: 'standalone',
    background_color: '#1d2642',
    theme_color: '#1d2642',
  });
  const icons: { src: string; size: string }[] = manifest.icons.map(
    (i: { src: string; sizes: string }) => ({ src: i.src, size: i.sizes }),
  );
  expect(manifest.icons.filter((i: { purpose?: string }) => i.purpose === 'maskable')).toHaveLength(1);
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  icons.push({ src: new URL(apple!, page.url()).pathname, size: '180x180' });
  expect(icons.map((i) => i.size).sort()).toEqual(['180x180', '192x192', '512x512', '512x512']);

  for (const { src, size } of icons) {
    const actual = await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return `${img.naturalWidth}x${img.naturalHeight}`;
    }, src);
    expect(actual, src).toBe(size);
  }
});

test('AC-34 1280px에서 430px 틀이 가운데에 있고 QR 주소가 지금 화면과 같다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of ['/?demo=1', '/make?hub=konkuk&shop=konkuk-a', '/report/konkuk']) {
    await page.goto(path);
    const box = (await page.getByTestId('phone-frame').boundingBox())!;
    expect(box.width).toBe(430);
    expect(box.x + box.width / 2).toBeCloseTo(640, 0);
    const qr = page.getByTestId('desktop-qr');
    await expect(qr).toBeVisible();
    await expect(qr).toHaveAttribute('data-url', BASE + path);
    await expect(qr).toContainText('새로 시작하는 화면이 열려요');
    await expect(qr.getByRole('img')).toBeVisible();
  }
});

test('AC-34 통행첩 QR에는 새로 시작한다는 문구가 없다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/p/none');
  const qr = page.getByTestId('desktop-qr');
  await expect(qr).toHaveAttribute('data-url', `${BASE}/p/none`);
  await expect(qr).not.toContainText('새로 시작하는 화면');
});

test('AC-34 가게 화면의 QR은 집계에서 빠지는 주소다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/s/konkuk-a');
  await expect(page.getByTestId('desktop-qr')).toHaveAttribute(
    'data-url',
    `${BASE}/s/konkuk-a?entry=preview`,
  );
});

test('AC-34 좁은 화면에는 QR이 없고 430px 이하는 전체 폭을 쓴다', async ({ page }) => {
  for (const [width, frame] of [
    [390, 390],
    [430, 430],
    [600, 430],
    [899, 430],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/?demo=1');
    await expect(page.getByTestId('desktop-qr')).toBeHidden();
    const box = (await page.getByTestId('phone-frame').boundingBox())!;
    expect(box.width).toBe(frame);
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(0.5);
  }
});

test('AC-34 QR 패 화면에는 휴대폰 틀과 QR 안내가 없다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/qr/konkuk-a');
  await expect(page.getByTestId('phone-frame')).toHaveCount(0);
  await expect(page.getByTestId('desktop-qr')).toHaveCount(0);
});

test('AC-06 모든 화면에 출처 링크가 있고 360px에서 넘치지 않는다', async ({ page }) => {
  const errors = watchErrors(page);
  // 화면의 틀만 본다. 서버가 없을 때의 동작은 담당 작업의 검사가 본다
  await page.route('**/api/**', (route) => route.fulfill({ status: 204 }));
  await mockEmptyReports(page);
  for (const path of SCREENS) {
    await page.goto(`${path}?demo=1`);
    await expect(page.getByTestId('demo-bar')).toBeVisible();
    const about = page.getByRole('link', { name: '자료 출처와 계산 방법' });
    // 다른 요소에 가려 있으면 실패한다
    await about.click({ trial: true, timeout: 5_000 });
    expect((await about.boundingBox())!.height, path).toBeGreaterThanOrEqual(44);
    await expectNoSideScroll(page);
    expect(errors, path).toEqual([]);
  }
});

test.describe('시연 막대', () => {
  test('18:40에서 시작하고 22:31, 다음 날 00:01로 옮긴다', async ({ page }) => {
    await page.goto('/?demo=1');
    const clock = page.getByTestId('demo-clock');
    await expect(clock).toHaveText('시연 · 12월 18일 금요일 18:40');
    await expect(page.getByTestId('demo-jump-bell')).toHaveCount(0);
    await page.getByTestId('demo-jump-0001').click();
    await expect(clock).toHaveAttribute('data-min', '1441');
    await expect(clock).toContainText('다음 날 00:01');
    await page.getByTestId('demo-jump-2231').click();
    await expect(clock).toHaveAttribute('data-min', '1351');
    // 새로고침해도 시계가 처음으로 돌아가지 않는다
    await page.reload();
    await expect(clock).toHaveAttribute('data-min', '1351');
    await page.getByTestId('demo-jump-start').click();
    await expect(clock).toHaveAttribute('data-min', '1120');
  });

  test('선택은 탭 안에서 유지되고 다른 탭에는 옮지 않는다', async ({ page, context }) => {
    await page.goto('/?demo=1');
    await expect(page.getByTestId('demo-bar')).toBeVisible();
    await page.getByRole('link', { name: '자료 출처와 계산 방법' }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByTestId('demo-bar')).toBeVisible();
    await page.goto('/about?demo=0');
    // 막대는 화면이 준비된 뒤에 나타나므로, 준비된 것을 확인하고 없는지 본다
    await expect(page.getByTestId('desktop-qr')).not.toHaveAttribute('data-url', '');
    await expect(page.getByTestId('demo-bar')).toHaveCount(0);

    const other = await context.newPage();
    await other.goto('/about');
    await expect(other.getByTestId('desktop-qr')).not.toHaveAttribute('data-url', '');
    await expect(other.getByTestId('demo-bar')).toHaveCount(0);
  });
});

test.describe('서비스 워커', () => {
  test.use({ serviceWorkers: 'allow' });
  test('공통 레이아웃이 /sw.js를 등록한다', async ({ page }) => {
    await page.goto('/');
    const script = await page.evaluate(
      async () => (await navigator.serviceWorker.ready).active?.scriptURL,
    );
    expect(new URL(script!).pathname).toBe('/sw.js');
  });
});
