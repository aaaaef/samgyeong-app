// S1에는 가게 체험·행사 시간 비교·서울 리포트 링크와 '예시로 보기'를 두지 않는다 (명세 S1). 그 문은 대문에 있다
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from '../../../tests/acceptance/helpers';

const LINKS = ['try-shop', 'open-konkuk-report', 'open-seoul-report'];

async function expectNone(page: Page): Promise<void> {
  for (const id of LINKS) await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '다른 화면' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '예시로 보기' })).toHaveCount(0);
}

test('일반 모드의 S1에는 링크 줄과 예시로 보기가 없다', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?demo=0');
  await expect(page.getByRole('button', { name: '우리 모임 장소 찾기' })).toBeVisible();
  await expectNone(page);
  expect(errors).toEqual([]);
});

test('시연 모드의 S1에도 없다: 일행이 있을 때도, 다 뺐을 때도', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?demo=1');
  await expect(page.getByTestId('top-hub')).toBeVisible();
  await expectNone(page);

  for (const i of [1, 0]) {
    await page.waitForTimeout(600); // 같은 자리에 들어온 버튼은 0.5초 안에 눌리지 않는다
    await page.getByTestId(`remove-member-${i}`).click();
  }
  await expect(page.getByTestId(/^member-\d+$/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '귀가역 고르기' })).toBeVisible();
  await expectNone(page);
  expect(errors).toEqual([]);
});
