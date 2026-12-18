// S1 첫 화면. 두 안을 같은 기준으로 판정한다. 배치와 디자인은 보지 않고 명세의 표식만 본다.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addMember, expectNoSideScroll, watchErrors } from './helpers';

const top = (page: Page) => page.getByTestId('top-hub');
const members = (page: Page) => page.getByTestId(/^member-\d+$/);
const expectMembers = async (page: Page, names: string[]) => {
  await expect(members(page)).toHaveCount(names.length);
  for (const [i, name] of names.entries()) {
    await expect(page.getByTestId(`member-${i}`)).toContainText(name);
  }
};

test.describe('일반 모드', () => {
  test('AC-02 대화·부평이면 홍대입구, 첫 막차 23:50', async ({ page }) => {
    await page.goto('/?demo=0');
    await expect(page.getByTestId('add-member')).toBeVisible();
    await expect(members(page)).toHaveCount(0);
    await expect(top(page)).toHaveCount(0);
    await addMember(page, 'daehwa');
    await addMember(page, 'bupyeong');
    await expect(top(page)).toHaveAttribute('data-hub', 'hongdae');
    await expect(page.getByTestId('group-last')).toHaveAttribute('data-min', '1430');
    await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1410');
    await expect(page.getByTestId('group-leave')).toContainText('23:30');
    await expect(page.getByTestId('timetable-note')).toContainText('평일');
    await expect(page.getByTestId('timetable-note')).toContainText('2026-12-04');
  });

  test('AC-03 서현을 더하면 건대입구로 바뀌고 이유가 보인다', async ({ page }) => {
    await page.goto('/?demo=0');
    for (const s of ['daehwa', 'bupyeong', 'seohyeon']) await addMember(page, s);
    await expect(top(page)).toHaveAttribute('data-hub', 'konkuk');
    await expect(page.getByTestId('group-last')).toHaveAttribute('data-min', '1408');
    await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
    await expect(page.getByTestId('change-reason')).toContainText('서현행');
    await expect(page.getByTestId('change-reason')).toContainText('15분');
    for (const [hub, rank] of Object.entries({
      konkuk: '1',
      gangnam: '2',
      seongsu: '2',
      euljiro3ga: '4',
      jongno3ga: '5',
      hongdae: '6',
    })) {
      await expect(page.getByTestId(`hub-row-${hub}`)).toHaveAttribute('data-rank', rank);
    }
  });

  test('AC-04 서현을 빼면 다시 홍대입구', async ({ page }) => {
    await page.goto('/?demo=0');
    for (const s of ['daehwa', 'bupyeong', 'seohyeon']) await addMember(page, s);
    await expect(top(page)).toHaveAttribute('data-hub', 'konkuk');
    await page.getByTestId('remove-member-2').click();
    await expect(top(page)).toHaveAttribute('data-hub', 'hongdae');
    await expectMembers(page, ['대화', '부평']);
  });

  test('AC-05 막차를 모르는 동네는 순위가 없고 누를 수 없다', async ({ page }) => {
    const table = JSON.parse(
      readFileSync(new URL('../../public/data/timetable.v1.json', import.meta.url), 'utf8'),
    );
    table.last.hongdae.daehwa = null;
    await page.route('**/data/timetable.v1.json', (route) => route.fulfill({ json: table }));
    await page.goto('/?demo=0');
    await addMember(page, 'daehwa');
    await addMember(page, 'bupyeong');
    await expect(top(page)).toHaveAttribute('data-hub', 'euljiro3ga');
    const row = page.getByTestId('hub-row-hongdae');
    await expect(row).toHaveAttribute('data-rank', '');
    await expect(row).toContainText('막차 미확인');
    await expect(row).toContainText('대화');
    const before = page.url();
    await row.click({ force: true });
    await page.waitForTimeout(500);
    expect(page.url()).toBe(before);
    // 같은 방법으로 순위 있는 동네를 누르면 S2로 간다
    await page.getByTestId('hub-row-euljiro3ga').click();
    await expect(page).toHaveURL(/\/make\?.*hub=euljiro3ga/);
  });

  test('AC-06 360px에서 가로 넘침과 콘솔 오류가 없다', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/?demo=0');
    await expect(page.getByTestId('add-member')).toBeVisible();
    await expectNoSideScroll(page);
    await page.getByTestId('add-member').click();
    await expect(page.getByTestId('station-option-hanam')).toBeVisible();
    await expectNoSideScroll(page);
    await page.getByTestId('station-option-hanam').click();
    for (const s of ['suji', 'sau', 'seohyeon']) await addMember(page, s);
    await expectNoSideScroll(page);
    expect(errors).toEqual([]);
  });
});

test.describe('S1 경계', () => {
  const walkNotice = '모든 동네에 같은 도보 시간을 적용했어요';

  test('4명이면 더할 수 없고 이유가 보인다', async ({ page }) => {
    await page.goto('/?demo=0');
    for (const s of ['suwon', 'suwon', 'daehwa', 'seohyeon']) await addMember(page, s);
    await expect(page.getByTestId('add-member')).toBeDisabled();
    await expect(page.getByText('4명까지 비교할 수 있어요')).toBeVisible();
    await page.getByTestId('remove-member-0').click();
    await expect(page.getByTestId('add-member')).toBeEnabled();
  });

  test('도보는 0분과 30분에서 멈추고 일행은 그대로다', async ({ page }) => {
    await page.goto('/?demo=0');
    await addMember(page, 'daehwa');
    const walk = page.getByTestId('walk-value');
    const press = (id: string, times: number) =>
      page.getByTestId(id).evaluate(async (el: HTMLElement, n) => {
        for (let i = 0; i < n; i++) {
          el.click();
          await new Promise(requestAnimationFrame);
        }
      }, times);
    await press('walk-minus', 7);
    await expect(walk).toHaveText(/(^|\D)0\s*분?/);
    await press('walk-plus', 33);
    await expect(walk).toContainText('30');
    await expectMembers(page, ['대화']);
  });

  test('1위와 다음 동네의 차이가 1~3분일 때만 도보 안내가 붙는다', async ({ page }) => {
    await page.goto('/?demo=0');
    for (const s of ['daehwa', 'bupyeong']) await addMember(page, s);
    await expect(top(page)).toHaveAttribute('data-hub', 'hongdae'); // 12분 차이
    await expect(page.getByText(walkNotice)).toHaveCount(0);
    await addMember(page, 'seohyeon'); // 건대입구와 강남이 3분 차이
    await expect(page.getByText(walkNotice)).toBeVisible();
  });

  test('가게 체험은 QR 집계에 들어가지 않는 주소로 연다', async ({ page }) => {
    // 명세 2.25: 가게 체험은 S1이 아니라 대문에 있다
    await page.goto('/start?demo=1');
    await page.getByTestId('start-shop').click();
    await expect(page).toHaveURL(/\/s\/konkuk-a\?(.*&)?entry=preview/);
  });
});

test.describe('시연 모드', () => {
  test('AC-06 시연 첫 화면과 친구 합류 뒤에도 넘침과 오류가 없다', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/?demo=1');
    await expect(top(page)).toBeVisible();
    await expectNoSideScroll(page);
    await page.getByTestId('demo-add-seohyeon').click();
    await expect(page.getByTestId('change-reason')).toBeVisible();
    await expectNoSideScroll(page);
    // 명세 2.25: S1에는 다른 화면으로 가는 링크 줄을 두지 않는다
    for (const id of ['try-shop', 'open-konkuk-report', 'open-seoul-report']) {
      await expect(page.getByTestId(id)).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

  test('AC-23 서현 합류 한 번으로 건대입구 23:08, 15분 차이가 보인다', async ({ page }) => {
    await page.goto('/?demo=1');
    await expectMembers(page, ['대화', '부평']);
    await expect(top(page)).toHaveAttribute('data-hub', 'hongdae');
    await expect(page.getByTestId('group-leave')).toContainText('23:30');
    await expect(page.getByTestId('change-reason')).toHaveCount(0);

    // 화면이 다시 그려지기 전에 세 번 누른다
    await page.getByTestId('demo-add-seohyeon').evaluate((el: HTMLElement) => {
      el.click();
      el.click();
      el.click();
    });
    await expectMembers(page, ['대화', '부평', '서현']);
    await expect(top(page)).toHaveAttribute('data-hub', 'konkuk');
    await expect(page.getByTestId('group-leave')).toContainText('23:08');
    await expect(page.getByTestId('change-reason')).toContainText('15분');
    // 어디에 적을지는 자유다. 화면 어딘가에 홍대의 새 출발 시각이 보이면 된다
    await expect(page.getByText('22:53').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByTestId('demo-add-seohyeon')).toHaveCount(0);
  });

  test('AC-24 편집과 비우기는 유지되고 초기화는 시연 상태만 되돌린다', async ({ context }) => {
    const normal = await context.newPage();
    await normal.goto('/?demo=0');
    await addMember(normal, 'suwon');
    await normal.getByTestId('walk-plus').click();
    await expect(normal.getByTestId('walk-value')).toContainText('6');

    const demo = await context.newPage();
    await demo.goto('/?demo=1');
    await expectMembers(demo, ['대화', '부평']);

    // 편집 후 새로고침
    await demo.getByTestId('remove-member-0').click();
    await demo.getByTestId('walk-plus').click();
    await expectMembers(demo, ['부평']);
    await demo.reload();
    await expectMembers(demo, ['부평']);
    await expect(demo.getByTestId('walk-value')).toContainText('6');

    // 전원 삭제 후 새로고침
    await demo.getByTestId('remove-member-0').click();
    await expect(members(demo)).toHaveCount(0);
    await demo.reload();
    await expect(demo.getByTestId('add-member')).toBeVisible();
    await expect(demo.getByTestId('demo-clock')).toBeVisible();
    await expect(members(demo)).toHaveCount(0);

    // 시계를 옮긴 뒤 예시 처음부터
    await demo.getByTestId('demo-jump-2231').click();
    await expect(demo.getByTestId('demo-clock')).toHaveAttribute('data-min', '1351');
    await demo.getByTestId('demo-reset').click();
    await expectMembers(demo, ['대화', '부평']);
    await expect(demo.getByTestId('walk-value')).toContainText('5');
    await expect(demo.getByTestId('demo-clock')).toHaveAttribute('data-min', '1120');

    // 일반 모드에 저장한 일행은 그대로다
    await normal.reload();
    await expectMembers(normal, ['수원']);
    await expect(normal.getByTestId('walk-value')).toContainText('6');
  });
});
