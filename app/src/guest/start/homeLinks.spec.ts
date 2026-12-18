// S1의 링크 셋(가게 체험, 행사 시간 비교, 서울 리포트)은 시연 모드에서만 보인다 (명세 S1)
import { expect, test } from '@playwright/test';
import { watchErrors } from '../../../tests/acceptance/helpers';

const LINKS = ['try-shop', 'open-konkuk-report', 'open-seoul-report'];

test('일반 모드의 S1에는 링크 셋이 없다: 아무도 없을 때도, 일행이 있을 때도', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?demo=0');
  await expect(page.getByTestId('add-member')).toBeVisible();
  for (const id of LINKS) await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '다른 화면' })).toHaveCount(0);

  await page.getByRole('button', { name: '예시로 보기' }).click();
  await expect(page.getByTestId('top-hub')).toBeVisible();
  for (const id of LINKS) await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '다른 화면' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('시연 모드의 S1에는 링크 셋이 있다: 일행이 있을 때도, 다 뺐을 때도', async ({ page }) => {
  await page.goto('/?demo=1');
  await expect(page.getByTestId('top-hub')).toBeVisible();
  for (const id of LINKS) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByTestId('try-shop')).toHaveAttribute('href', /^\/s\/konkuk-a\?/);
  await expect(page.getByTestId('open-konkuk-report')).toHaveAttribute('href', '/report/konkuk');
  await expect(page.getByTestId('open-seoul-report')).toHaveAttribute('href', '/report/seoul');

  for (const i of [1, 0]) {
    await page.waitForTimeout(600); // 같은 자리에 들어온 버튼은 0.5초 안에 눌리지 않는다
    await page.getByTestId(`remove-member-${i}`).click();
  }
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(0);
  for (const id of LINKS) await expect(page.getByTestId(id)).toBeVisible();
});
