import { expect, test } from '@playwright/test';

for (const [width, height] of [[360, 640], [390, 844]] as const) {
  test(`일반 첫 방문에서 모임 장소 찾기와 가게 QR 안내를 구분한다 (${width}×${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?demo=0');
    await expect(page.getByRole('heading', { name: '어디서 만날까요?' })).toBeVisible();
    await expect(page.getByText('친구들과 가장 오래 함께 있을 동네를 찾아보세요.')).toBeVisible();
    const start = page.getByRole('button', { name: '우리 모임 장소 찾기' });
    const guide = page.getByText('이미 가게에 계신가요? 테이블의 삼경 QR을 찍어 주세요.');
    await expect(start).toBeInViewport({ ratio: 1 });
    await expect(guide).toBeInViewport({ ratio: 1 });
    await start.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByTestId('station-option-daehwa').tap();
    await expect(page.getByTestId('member-0')).toContainText('대화행');
    await expect(guide).toHaveCount(0);
  });
}
