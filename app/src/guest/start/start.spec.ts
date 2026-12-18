// 대문 /start (명세 '대문')
import { expect, test, type Page } from '@playwright/test';
import { expectNoSideScroll, mockEmptyReports, watchErrors } from '../../../tests/acceptance/helpers';
import { KONKUK_REPORT_HREF, SEOUL_REPORT_HREF, shopPreviewHref, START_HREF } from '../../contract/links';

const enter = (page: Page) => page.getByTestId('start-enter');
const owner = (page: Page) => page.getByTestId('start-owner');
const city = (page: Page) => page.getByTestId('start-city');
const shop = (page: Page) => page.getByTestId('start-shop');
const path = (page: Page) => new URL(page.url()).pathname;

/**
 * 대문을 열고 화면 코드가 움직일 때까지 기다린다. 건물이 뜨면 창과 누르는 자리가 생긴다.
 * 시연 모드는 S1을 먼저 열어 예시 일행(대화·부평)을 넣어 둔다. 대문은 이미 있는 일행을 건드리지 않는다.
 * fresh면 대문부터 연다. 그러면 S1은 빈 일행으로 시작한다.
 */
async function open(page: Page, demo: 0 | 1 = 1, fresh = false): Promise<void> {
  if (demo === 1 && !fresh) {
    await page.goto('/?demo=1');
    await expect(page.getByTestId('top-hub')).toBeVisible();
  }
  await page.goto(`${START_HREF}?demo=${demo}`);
  await expect(page.locator('main .jg-hit').first()).toBeAttached();
  // 대문에는 시연 막대를 보이지 않는다
  await expect(page.getByTestId('demo-bar')).toBeHidden();
}

/** 그 자리에서 눌리는 링크의 표식. 링크가 아니면 null */
const linkAt = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => document.elementFromPoint(px!, py!)?.closest('a')?.getAttribute('data-testid') ?? null,
    [x, y],
  );

async function center(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = (await page.locator(selector).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('보이는 것: 로고와 三更, 한 줄, 안내, 버튼 셋. 기준 안내는 없다', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/삼경\s*三更/);
  await expect(page.getByText('막차 전까지, 가장 오래 함께')).toBeVisible();
  await expect(enter(page)).toHaveText('화면을 누르면 시작해요');
  await expect(enter(page)).toHaveAttribute('href', '/');
  await expect(owner(page)).toHaveText('점주용 · 건대 상권 리포트');
  await expect(owner(page)).toHaveAttribute('href', KONKUK_REPORT_HREF);
  await expect(city(page)).toHaveText('서울시용 · 서울 리포트');
  await expect(city(page)).toHaveAttribute('href', SEOUL_REPORT_HREF);
  await expect(shop(page)).toHaveText('가게에 있다면 · 테이블 QR 체험 (시연용)');
  await expect(shop(page)).toHaveAttribute('href', shopPreviewHref('konkuk-a'));
  await expect(page.getByTestId('timetable-note')).toHaveCount(0);
  // 그림은 장식이다
  expect(await page.locator('main .jg-hit').first().evaluate((el) => el.closest('[aria-hidden="true"]') !== null)).toBe(true);
  await expect(page.getByTestId('phone-frame')).toBeVisible();
  await expect(page.getByRole('link', { name: '자료 출처와 계산 방법' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('화면 아무 곳이나 누르면 손님 화면으로 간다', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  const gate = (await page.locator('main > div').boundingBox())!;
  const spots = [
    await center(page, 'main h1'), // 로고
    await center(page, 'main .jg-hit[data-bell]'), // 그림의 종. 눌러도 그림이 아니라 링크가 받는다
    await center(page, 'main .jg-hit[data-bridge]'),
    { x: gate.x + 6, y: gate.y + 6 }, // 모서리
    { x: gate.x + gate.width - 6, y: gate.y + 6 },
    { x: gate.x + gate.width / 2, y: (await owner(page).boundingBox())!.y - 6 }, // 안내와 버튼 사이
  ];
  for (const { x, y } of spots) {
    await open(page);
    expect(await linkAt(page, x, y), `${x},${y}`).toBe('start-enter');
    await page.mouse.click(x, y);
    await expect(page.getByTestId('top-hub'), `${x},${y}`).toBeVisible();
    expect(path(page)).toBe('/');
    await page.waitForTimeout(600); // 다음 누름이 두 번 누르기로 묶이지 않게 쉰다
  }
  expect(errors).toEqual([]);
});

test('시연 막대는 대문에서 안 보이고 손님 화면으로 들어가면 보인다', async ({ page }) => {
  await open(page, 1);
  await enter(page).click();
  await expect(page.getByTestId('top-hub')).toBeVisible();
  await expect(page.getByTestId('demo-bar')).toBeVisible();
});

test('리포트 버튼 둘은 각 리포트로 간다', async ({ page }) => {
  const errors = watchErrors(page);
  await mockEmptyReports(page);
  await open(page);
  await owner(page).click();
  await expect(page).toHaveURL(/\/report\/konkuk$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await open(page);
  await city(page).click();
  await expect(page).toHaveURL(/\/report\/seoul$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [430, 932],
] as const) {
  test(`${width}px: 가로 넘침이 없고, 누르는 곳이 44px 이상이고, 겹치지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const demo of [1, 0] as const) {
      await open(page, demo);
      await expectNoSideScroll(page);
      for (const link of [enter(page), shop(page), owner(page), city(page)]) {
        const box = (await link.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      // 버튼과 출처 링크는 화면을 덮는 링크에 가리지 않는다
      await shop(page).click({ trial: true, timeout: 5_000 });
      await owner(page).click({ trial: true, timeout: 5_000 });
      await city(page).click({ trial: true, timeout: 5_000 });
      await page.getByRole('link', { name: '자료 출처와 계산 방법' }).click({ trial: true, timeout: 5_000 });

      // 위에서 아래로 차례로 놓이고 서로 겹치지 않는다. 글자가 칸 밖으로 나가지 않는다
      const layout = await page.evaluate(() => {
        const gate = document.querySelector('main > div')!;
        const rows = [...gate.children].map((el) => el.getBoundingClientRect());
        const doors = [...gate.querySelectorAll('nav a')].map((a) => a.getBoundingClientRect());
        const spill = [...gate.querySelectorAll<HTMLElement>('a, p, h1')].filter(
          (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
        ).length;
        return {
          tops: rows.map((r) => r.top),
          bottoms: rows.map((r) => r.bottom),
          // 가게 버튼이 한 줄을 쓰고 그 아래에 두 버튼이 나란히 있다
          doorRowGap: doors[1]!.top - doors[0]!.bottom,
          doorGap: doors[2]!.left - doors[1]!.right,
          gateBottom: gate.getBoundingClientRect().bottom,
          footerTop: document.querySelector('footer')!.getBoundingClientRect().top,
          pageScroll: document.documentElement.scrollHeight - window.innerHeight,
          spill,
        };
      });
      for (let i = 1; i < layout.tops.length; i++) {
        expect(layout.tops[i]!, `${i}번째 줄`).toBeGreaterThanOrEqual(layout.bottoms[i - 1]! - 0.5);
      }
      expect(layout.doorRowGap).toBeGreaterThanOrEqual(4);
      expect(layout.doorGap).toBeGreaterThanOrEqual(4);
      expect(layout.spill).toBe(0);
      // 대문이 출처 링크 바로 위까지 차고, 한 화면에 다 들어온다
      expect(Math.abs(layout.gateBottom - layout.footerTop)).toBeLessThanOrEqual(1);
      expect(layout.pageScroll).toBeLessThanOrEqual(0);
    }
  });
}

test('글자 대비가 4.5:1 이상이다', async ({ page }) => {
  await open(page);
  const ratios = await page.evaluate(() => {
    const light = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const parse = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    /** 글자 아래에 실제로 깔린 바탕색: 투명하지 않은 가장 가까운 조상 */
    const backdrop = (el: Element): number[] => {
      for (let at: Element | null = el; at; at = at.parentElement) {
        const [r, g, b, a = 1] = parse(getComputedStyle(at).backgroundColor);
        if (a === 1) return [r!, g!, b!];
        if (a !== 0) throw new Error('반투명 바탕은 이 검사가 읽지 못한다');
      }
      throw new Error('바탕색이 없다');
    };
    const gate = document.querySelector('main > div')!;
    return [...gate.querySelectorAll<HTMLElement>('*')]
      .filter((el) => !el.closest('[aria-hidden="true"]'))
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== ''))
      .map((el) => {
        const [a, b] = [light(parse(getComputedStyle(el).color).slice(0, 3)), light(backdrop(el))].sort((x, y) => y - x);
        return { text: el.textContent!.trim(), ratio: (a! + 0.05) / (b! + 0.05) };
      });
  });
  // 三更, 한 줄, 안내, 버튼의 네 글자 조각 (읽어 주기에만 있는 '삼경'과 ' · ' 포함)
  expect(ratios.length).toBeGreaterThanOrEqual(8);
  for (const { text, ratio } of ratios) expect(ratio, text).toBeGreaterThanOrEqual(4.5);
});

test('두 번 누르기: 대문을 빠르게 두 번 눌러도 손님 화면의 버튼이 같이 눌리지 않는다', async ({ page }) => {
  // 손님 화면에서 1위 카드(누르면 통행첩 만들기로 간다)가 놓이는 자리를 잰다
  await page.goto('/?demo=1');
  await expect(page.getByTestId('intro')).toHaveCount(0, { timeout: 4_000 });
  const spot = await center(page, '[data-testid=top-hub]');
  expect(await linkAt(page, spot.x, spot.y)).toBe('top-hub');

  for (const gap of [40, 120, 250, 400]) {
    await open(page);
    expect(await linkAt(page, spot.x, spot.y), '대문에서는 같은 자리가 시작 링크다').toBe('start-enter');
    await page.mouse.click(spot.x, spot.y);
    await page.waitForTimeout(gap);
    await page.mouse.click(spot.x, spot.y);
    await expect(page.getByTestId('top-hub'), `${gap}ms`).toBeVisible();
    await page.waitForTimeout(700);
    expect(path(page), `${gap}ms`).toBe('/');
    await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(2);
    await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'hongdae');
  }

  // 쉬었다가 같은 자리를 누르면 1위 카드가 눌린다. 위의 검사가 빈 곳을 누른 것이 아니다
  expect(await linkAt(page, spot.x, spot.y)).toBe('top-hub');
  await page.mouse.click(spot.x, spot.y);
  await expect(page).toHaveURL(/\/make\?hub=hongdae/);
});

test('두 번 누르기: 세 번 이어 눌러도 손님 화면의 버튼은 눌리지 않는다', async ({ page }) => {
  await page.goto('/?demo=1');
  await expect(page.getByTestId('intro')).toHaveCount(0, { timeout: 4_000 });
  const spot = await center(page, '[data-testid=top-hub]');
  await open(page);
  for (let i = 0; i < 3; i++) {
    await page.mouse.click(spot.x, spot.y);
    await page.waitForTimeout(150);
  }
  await expect(page.getByTestId('top-hub')).toBeVisible();
  await page.waitForTimeout(700);
  expect(path(page)).toBe('/');
});

test('키보드와 화면 읽기로도 들어간다', async ({ page }) => {
  await open(page, 0);
  // 화면 읽기가 읽는 이름과 차례
  await expect(page.getByRole('link', { name: '화면을 누르면 시작해요' })).toHaveAttribute('data-testid', 'start-enter');
  await expect(page.getByRole('link', { name: '점주용 · 건대 상권 리포트' })).toHaveAttribute('data-testid', 'start-owner');
  await expect(page.getByRole('link', { name: '서울시용 · 서울 리포트' })).toHaveAttribute('data-testid', 'start-city');

  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('start-enter');
  // 초점이 눈에 보인다
  expect(await enter(page).evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('start-shop');
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('start-owner');
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('start-city');

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe('start-enter');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('add-member')).toBeVisible();
  expect(path(page)).toBe('/');

  await open(page, 0);
  await owner(page).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/report\/konkuk$/);
});

test('가게에 있다면 버튼은 가게 A 체험으로 가고 QR 집계에 들어가지 않는 주소다', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  const at = await center(page, '[data-testid=start-shop]');
  expect(await linkAt(page, at.x, at.y)).toBe('start-shop');
  await shop(page).click();
  await expect(page).toHaveURL(/\/s\/konkuk-a\?demo=1&entry=preview$/);
  await expect(page.getByTestId('shop-name')).toBeVisible();
  expect(errors).toEqual([]);
});

test('시연 모드에서 대문으로 처음 들어오면 예시 없이 빈 첫 화면에서 시작하고, 예시 처음부터로 예시를 넣는다', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, 1, true);
  await enter(page).click();
  await expect(page.getByRole('button', { name: '귀가역 고르기' })).toBeVisible();
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(0);
  await expect(page.getByTestId('top-hub')).toHaveCount(0);
  // 새로고침해도 예시가 들어오지 않는다
  await page.reload();
  await expect(page.getByRole('button', { name: '귀가역 고르기' })).toBeVisible();
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: '예시 처음부터' }).click();
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(2);
  await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'hongdae');
  await expect(page.getByTestId('demo-add-seohyeon')).toBeVisible();
  // 일행이 생긴 뒤에는 대문을 다녀와도 그대로다
  await page.goto(`${START_HREF}?demo=1`);
  await enter(page).click();
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('대문에서는 인트로를 틀지 않고, 누르고 손님 화면으로 넘어갈 때 한 번 튼다', async ({ page }) => {
  const errors = watchErrors(page);
  // 인트로가 잠깐이라도 나오면 적어 둔다
  await page.addInitScript(() => {
    const w = window as unknown as { introSeen: number };
    w.introSeen = 0;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="intro"]')) w.introSeen += 1;
    }).observe(document, { childList: true, subtree: true });
  });
  const introSeen = () => page.evaluate(() => (window as unknown as { introSeen: number }).introSeen);

  await open(page, 1, true);
  await page.waitForTimeout(500);
  expect(await introSeen()).toBe(0);
  await enter(page).click();
  await expect(page.getByTestId('intro')).toBeVisible();
  expect(path(page)).toBe('/');
  // 같은 문서 안에서 옮겨 왔다
  expect(await page.evaluate(() => performance.getEntriesByType('navigation')[0]!.name)).toContain(START_HREF);
  // 인트로는 누르기를 막지 않고 1.9초 뒤에 사라진다
  await expect(page.getByTestId('add-member')).toBeVisible();
  await expect(page.getByTestId('intro')).toHaveCount(0, { timeout: 4_000 });

  // 새로고침하거나 대문으로 돌아갔다 와도 다시 틀지 않는다
  await page.reload();
  await expect(page.getByTestId('add-member')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await introSeen()).toBe(0);
  await page.goBack();
  await expect(enter(page)).toBeVisible();
  await page.waitForTimeout(600);
  await enter(page).click();
  await expect(page.getByTestId('add-member')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await introSeen()).toBe(0);
  // 다시 보기 버튼은 그대로 된다
  await page.waitForTimeout(600);
  await page.getByTestId('intro-replay').click();
  await expect(page.getByTestId('intro')).toBeVisible();
  expect(errors).toEqual([]);
});

test('움직임 줄이기에서는 움직이지 않는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.waitForTimeout(300);
  const moving = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && document.querySelector('main')!.contains((a.effect as KeyframeEffect).target))
        .length,
  );
  expect(moving).toBe(0);
  await expect(page.locator('main .jg-train')).toBeHidden();
  // 내용과 조작은 같다
  await enter(page).click();
  await expect(page.getByTestId('top-hub')).toBeVisible();
});

test('넓은 화면에서도 휴대폰 틀 안에 있고 아무 곳이나 누르면 들어간다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const frame = (await page.getByTestId('phone-frame').boundingBox())!;
  expect(frame.width).toBe(430);
  const gate = (await page.locator('main > div').boundingBox())!;
  expect(gate.x).toBeGreaterThanOrEqual(frame.x);
  expect(gate.x + gate.width).toBeLessThanOrEqual(frame.x + frame.width);
  expect(gate.y + gate.height).toBeLessThanOrEqual(frame.y + frame.height);
  await expect(page.getByTestId('desktop-qr')).toHaveAttribute('data-url', /\/start(\?|$)/);
  // 틀 밖은 눌리지 않는다
  expect(await linkAt(page, frame.x - 40, 400)).toBeNull();
  await page.mouse.click(frame.x + 30, gate.y + 30);
  await expect(page.getByTestId('top-hub')).toBeVisible();
  expect(path(page)).toBe('/');
});

test('캔버스를 쓸 수 없어도 대문과 첫 화면의 야경이 다시 열린다', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 375, height: 635 });
  await page.addInitScript(() => {
    // SVG를 캔버스에 그릴 수 없는 환경에서도 무늬가 빠지지 않아야 한다.
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null });
  });

  const checkArt = async () => {
    await expect(page.locator('main .jg-win.jg-on').first()).toBeAttached();
    const images = page.locator('main img:is(.jg-layer, .jg-moon, .jg-bell, .jg-train)');
    await expect(images).toHaveCount(5);
    const ready = await images.evaluateAll(async (nodes: HTMLImageElement[]) => {
      await Promise.all(nodes.map((img) => img.decode()));
      return nodes.every((img) => img.naturalWidth > 0 && new URL(img.src).origin === location.origin);
    });
    expect(ready).toBe(true);
  };

  await open(page, 1, true);
  await checkArt();
  await expect(page.locator('.jg-shine')).toHaveCount(0);
  await enter(page).click();
  await expect(page.getByTestId('add-member')).toBeVisible();
  await expect(page.getByTestId('intro')).toHaveCount(0);
  await checkArt();
  await page.goBack();
  await expect(enter(page)).toBeVisible();
  await checkArt();
  await page.reload();
  await checkArt();
  expect(errors).toEqual([]);
});
