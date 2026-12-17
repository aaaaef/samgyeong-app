import { expect, type Page } from '@playwright/test';

/** 콘솔 오류와 잡히지 않은 예외를 모은다. 화면을 열기 전에 부른다 */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** 서버와 DB가 없어도 같은 화면이 나오게 앱 기록을 빈 값으로 돌려준다 */
export async function mockEmptyReports(page: Page): Promise<void> {
  await page.route('**/api/report/*', (route) => {
    const area = new URL(route.request().url()).pathname.split('/').at(-1);
    return route.fulfill({
      json: {
        area,
        updatedAt: '2026-12-18T18:40:00+09:00',
        returns: [],
        qrScans: area === 'konkuk' ? { real: 0, demo: 0 } : null,
      },
    });
  });
}

export async function expectNoSideScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const boxes = [document.documentElement, document.getElementById('phone-scroll')];
    return boxes.map((b) => (b ? b.scrollWidth - b.clientWidth : 0));
  });
  expect(overflow).toEqual([0, 0]);
}

/** 일반 모드에서 귀가역을 하나 더한다 */
export async function addMember(page: Page, station: string): Promise<void> {
  const before = await page.getByTestId(/^member-\d+$/).count();
  await page.getByTestId('add-member').click();
  await page.getByTestId(`station-option-${station}`).click();
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(before + 1);
}
