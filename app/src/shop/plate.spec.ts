// S5 QR 패. 검사용 빌드의 PUBLIC_BASE_URL은 https://samgyeong.example이다.
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from '../../tests/acceptance/helpers';

const setBase = (page: Page, value: string) =>
  page.route('**/qr/*', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replaceAll('https://samgyeong.example', value);
    return route.fulfill({ response: res, body });
  });

/** PDF의 장 수와 크기(pt). A5는 419.5 × 595.3이다 */
async function printed(page: Page) {
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  return {
    pages: pdf.match(/\/Type\s*\/Page\b/g)?.length ?? 0,
    box: pdf.match(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/)?.slice(1).map(Number) ?? [],
  };
}

test('F5 QR 패에 가게 정보와 쿼리 없는 가게 주소가 있다', async ({ page }) => {
  const errors = watchErrors(page);
  for (const [id, name, walk] of [
    ['konkuk-a', '청춘포차 (시연용)', '6분'],
    ['konkuk-b', '달빛식당 (시연용)', '10분'],
  ] as const) {
    await page.goto(`/qr/${id}?demo=1`);
    const plate = page.getByTestId('qr-plate');
    await expect(plate).toHaveAttribute('data-url', `https://samgyeong.example/s/${id}`);
    for (const text of [name, '건대입구', walk, '막차까지 안심하고 머무세요']) {
      await expect(plate).toContainText(text);
    }
    await expect(plate.getByRole('img')).toBeVisible();
    await expect(page.getByTestId('plate-warning')).toHaveCount(0);
    const side = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(side).toBe(0);
  }
  expect(errors).toEqual([]);
});

test('AC-34 인쇄하면 A5 세로 한 장이고 틀·QR 안내·출처 링크가 없다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const id of ['konkuk-a', 'konkuk-b']) {
    await page.goto(`/qr/${id}`);
    await expect(page.getByTestId('qr-plate').getByRole('img')).toBeVisible();
    const { pages, box } = await printed(page);
    expect(pages).toBe(1);
    expect(box[0]).toBeGreaterThan(418);
    expect(box[0]).toBeLessThan(421);
    expect(box[1]).toBeGreaterThan(594);
    expect(box[1]).toBeLessThan(597);
  }
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('qr-plate')).toBeVisible();
  await expect(page.getByTestId('phone-frame')).toHaveCount(0);
  await expect(page.getByTestId('desktop-qr')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '자료 출처와 계산 방법' })).toBeHidden();
});

for (const [name, value] of [
  ['없으면', ''],
  ['localhost면', 'http://localhost:3002'],
] as const) {
  test(`배포 주소가 ${name} 화면에만 경고하고 QR을 그리지 않는다`, async ({ page }) => {
    await setBase(page, value);
    await page.goto('/qr/konkuk-a');
    await expect(page.getByTestId('plate-warning')).toContainText('다른 휴대폰에서 열리지 않는 주소');
    await expect(page.getByTestId('qr-plate').getByRole('img')).toHaveCount(0);
    expect((await printed(page)).pages).toBe(1);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByTestId('plate-warning')).toBeHidden();
  });
}

test('없는 가게의 QR 패는 만들지 않는다', async ({ page }) => {
  await page.goto('/qr/nope');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('없는 가게예요');
  await expect(page.getByTestId('qr-plate')).toHaveCount(0);
});
