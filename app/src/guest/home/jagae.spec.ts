// S1 자개 도시 그림, 인트로, 순위 줄 펼치기 (명세 S1)
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from '../../../tests/acceptance/helpers';

const intro = (page: Page) => page.getByTestId('intro');
/** 인트로가 나왔다가 사라질 때까지 기다린다. 인트로에도 같은 그림이 한 벌 있다 */
async function introOver(page: Page): Promise<void> {
  await expect(intro(page)).toBeVisible();
  await expect(intro(page)).toHaveCount(0, { timeout: 4000 });
}
const scene = (page: Page) => page.locator('[aria-hidden="true"] .jg-hit').first();
/** 화면에서 읽히는 값: 일행, 1위, 순위 */
const facts = (page: Page) =>
  page.evaluate(() => ({
    members: [...document.querySelectorAll('[data-testid^="member-"]')].map((e) => e.textContent),
    top: document.querySelector<HTMLElement>('[data-testid="top-hub"]')?.dataset.hub,
    rows: [...document.querySelectorAll<HTMLElement>('[data-testid^="hub-row-"]')].map((e) => `${e.dataset.testid}:${e.dataset.rank}`),
    stored: sessionStorage.getItem('samgyeong.demo.party.v1'),
  }));

test.describe('인트로', () => {
  test('탭에서 S1을 처음 열 때 한 번 틀고, 누르기를 막지 않고, 1.9초 뒤에 사라진다', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/?demo=1');
    await expect(intro(page)).toBeVisible();
    await expect(intro(page)).toHaveAttribute('aria-hidden', 'true');
    expect(await intro(page).evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    // 인트로 안의 어느 조각도 누름을 가로채지 않는다 (그림의 누르는 자리 포함)
    await expect(intro(page).locator('.jg-hit').first()).toBeAttached();
    expect(
      await intro(page).evaluate((el) => [...el.querySelectorAll('*')].filter((c) => getComputedStyle(c).pointerEvents !== 'none').length),
    ).toBe(0);
    // 인트로가 덮고 있어도 아래 화면이 눌린다
    await page.getByTestId('demo-add-seohyeon').click();
    await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'konkuk');
    await expect(intro(page)).toHaveCount(0, { timeout: 3000 });
    expect(await page.evaluate(() => document.querySelector('[inert]'))).toBeNull();

    // 새로고침과 다른 화면을 다녀온 뒤에는 틀지 않는다
    await page.reload();
    await expect(page.getByTestId('top-hub')).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
    await page.getByRole('link', { name: '자료 출처와 계산 방법' }).click();
    await expect(page).toHaveURL(/\/about/);
    await page.goBack();
    await expect(page.getByTestId('top-hub')).toBeVisible();
    await expect(intro(page)).toHaveCount(0);

    // 다시 보기 버튼
    await page.getByTestId('intro-replay').click();
    await expect(intro(page)).toBeVisible();
    await expect(intro(page)).toHaveCount(0, { timeout: 3000 });
    expect(errors).toEqual([]);
  });

  test('다른 화면으로 바로 들어온 탭에서는 틀지 않는다', async ({ page }) => {
    await page.goto('/report/seoul?demo=1');
    await page.getByRole('link', { name: '첫 화면' }).first().click();
    await expect(page.getByTestId('add-member')).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
  });

  test('움직임 줄이기에서는 틀지 않고 내용은 같다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?demo=1');
    await expect(page.getByTestId('top-hub')).toHaveAttribute('data-hub', 'hongdae');
    await expect(intro(page)).toHaveCount(0);
    await expect(page.getByTestId('intro-replay')).toBeHidden();
    await page.getByTestId('demo-add-seohyeon').click();
    await expect(page.getByTestId('change-reason')).toContainText('15분 더');
  });
});

test('그림을 눌러도 일행·순위·저장된 값은 바뀌지 않고 오류가 없다', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?demo=1');
  await introOver(page);
  await expect(scene(page)).toBeAttached();
  // 누르라는 안내는 적지 않는다 (명세 2.22)
  await expect(page.getByText('종, 건물, 다리를 눌러 보세요')).toHaveCount(0);
  const before = await facts(page);
  const art = page.locator('.jg-hit');

  // 건물: 그 건물의 불이 다 켜지거나 꺼진다
  const lit = () => page.locator('.jg-win[data-b="20"].jg-on').count();
  const total = await page.locator('.jg-win[data-b="20"]').count();
  await art.locator('xpath=self::*[@data-b="20"]').click({ force: true });
  await expect.poll(lit).toBe(total);
  await page.waitForTimeout(600);
  await art.locator('xpath=self::*[@data-b="20"]').click({ force: true });
  await expect.poll(lit).toBe(0);

  // 다리: 열차가 지나간다. 종: 흔들린다 (소리는 내지 않는다)
  await page.waitForTimeout(600);
  await page.locator('.jg-hit[data-bridge]').click({ force: true, position: { x: 300, y: 40 } });
  await expect(page.locator('.jg-run')).toHaveCount(1);
  await page.waitForTimeout(600);
  await page.locator('.jg-hit[data-bell]').click({ force: true });
  await expect(page.locator('.jg-ringing')).toHaveCount(1);
  // 빠르게 두 번 눌러도 오류가 없다
  await page.locator('.jg-hit[data-bell]').dblclick({ force: true });

  expect(await facts(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('순위 줄은 단추로 펼치고 접으며, 지도는 없다', async ({ page }) => {
  await page.goto('/?demo=1');
  await page.getByTestId('demo-add-seohyeon').click();
  await expect(page.getByTestId('hub-row-konkuk')).toHaveAttribute('data-rank', '1');
  await expect(page.locator('text=한강')).toHaveCount(0);

  const more = (hub: string) => page.getByTestId(`hub-more-${hub}`);
  await expect(more('gangnam')).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(600);
  await more('gangnam').click();
  await expect(more('gangnam')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#hub-more-gangnam')).toHaveText('건대입구보다 3분 먼저 일어나요');
  await page.waitForTimeout(600);
  await more('konkuk').click();
  await expect(page.locator('#hub-more-konkuk')).toHaveText('첫 막차 23:28 · 도보 5분 · 여유 15분');
  await page.waitForTimeout(600);
  await more('gangnam').click();
  await expect(more('gangnam')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#hub-more-gangnam')).toBeHidden();

  // 누르는 곳은 44px 이상이고, 동네를 누르면 S2로 간다
  const box = await more('seongsu').boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await page.waitForTimeout(600);
  await page.getByTestId('hub-row-gangnam').click();
  await expect(page).toHaveURL(/\/make\?.*hub=gangnam/);
});

test('화면에 보이는 시각이 늦을수록 불 켜진 창이 줄어든다', async ({ page }) => {
  await page.goto('/?demo=1');
  await introOver(page);
  await expect(scene(page)).toBeAttached();
  const lit = () => page.locator('.jg-win.jg-on').count();
  await expect.poll(lit).toBeGreaterThan(0);
  const evening = await lit();
  await page.getByTestId('demo-jump-0001').click();
  await expect.poll(lit).toBeLessThan(evening);
});
