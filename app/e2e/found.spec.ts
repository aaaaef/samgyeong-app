// 이 반복 테스트가 찾은 오류의 재현 검사. 고치기 전에 먼저 넣어 실패하는 것을 확인했다.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PENDING } from './lib/user';

/** 같은 자리를 사람이 빠르게 두 번 누른다 */
async function tapTwice(page: Page, target: Locator, gap: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(gap);
  await page.touchscreen.tap(...at);
}

// WebKit은 서비스 워커를 켜면 503을 만들어 넣을 수 없다. 이 오류는 서비스 워커와 관계없다
test.use({ serviceWorkers: 'block' });

// 저장이 바로 실패하면 화면이 짧아지고, 두 번째 누름이 그 자리로 올라온 '자료 출처' 링크에 닿는다
for (const down of ['통신 끊김', '503'] as const) {
  for (const demo of [0, 1]) {
    test(`F-1 ${down}, ${demo ? '시연' : '일반'}: 만들기를 빠르게 두 번 눌러도 저장 실패 안내와 글로 복사하기가 남는다`, async ({ page, context }) => {
      await page.addInitScript(() => {
        const party = JSON.stringify({ members: ['bupyeong', 'uijeongbu'], walkMin: 5 });
        sessionStorage.setItem('samgyeong.demo.party.v1', party);
        localStorage.setItem('samgyeong.party.v1', party);
      });
      await page.goto(`/make?hub=konkuk&demo=${demo}`);
      const make = page.getByRole('button', { name: '통행첩 만들기' });
      await expect(make).toBeEnabled();
      if (down === '503') {
        await page.route('**/api/passes', (r) =>
          r.fulfill({ status: 503, json: { error: { code: 'unavailable', message: '' } } }));
      } else await context.setOffline(true);
      await tapTwice(page, make, 150);
      await page.waitForTimeout(1000);
      expect(new URL(page.url()).pathname).toBe('/make');
      await expect(page.getByText(PENDING).first()).toBeVisible();
      await expect(page.getByRole('button', { name: '글로 복사하기' })).toBeVisible();
    });
  }
}

// 화면을 막 열었을 때 통신이 끊겨 만들기 화면의 내용을 미리 받아 두지 못하면, 나중에 눌렀을 때 화면이 빈 채로 남는다.
// 세 화면에서 똑같이 만들려고 통신을 다 끊지 않고 그 요청만 끊는다. 문서를 새로 여는 길은 열려 있다
for (const start of ['/?demo=1', '/s/konkuk-a?demo=1']) {
  test(`F-5 ${start}: 미리 받기가 끊긴 뒤 눌러도 만들기 화면이 비지 않는다`, async ({ page, context }) => {
    await context.clock.install();
    await page.addInitScript(() =>
      sessionStorage.setItem('samgyeong.demo.party.v1', JSON.stringify({ members: ['daehwa', 'bupyeong', 'seohyeon'], walkMin: 5 })));
    let lost = 0;
    await page.route((url) => url.pathname === '/make' && url.searchParams.has('_rsc'), (r) => {
      if (r.request().headers()['next-router-segment-prefetch'] === '/_tree') return r.continue();
      lost += 1;
      return r.abort('internetdisconnected');
    });
    await page.goto(start);
    const make = page.getByRole('link', { name: '통행첩 만들기', exact: true });
    await expect(make).toBeVisible();
    await expect.poll(() => lost).toBeGreaterThan(0);
    await context.clock.fastForward(60_000);
    await make.click();
    await expect(page).toHaveURL(/\/make/);
    await expect(page.getByText('나는 누구')).toBeVisible();
  });
}
