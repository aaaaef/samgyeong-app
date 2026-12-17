// S7 건대 행사 시간 비교. 기본안과 선택 비교 2-D의 대안이 같은 파일을 쓴다.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectNoSideScroll, mockEmptyReports, watchErrors } from './helpers';

interface Row {
  hub: string;
  dir: string;
  last: string;
}
const rows = (): Row[] =>
  JSON.parse(readFileSync(new URL('../../public/data/cut_rank.v1.json', import.meta.url), 'utf8'));

/** 앱 기록은 이 검사의 대상이 아니다 */
async function open(page: Page, data?: Row[]): Promise<void> {
  await mockEmptyReports(page);
  if (data) {
    await page.route('**/data/cut_rank.v1.json', (route) => route.fulfill({ json: data }));
  }
  await page.goto('/report/konkuk?demo=1');
}

const pick = (page: Page, min: number) => page.getByTestId(`event-option-${min}`).click();

async function expectEvent(page: Page, start: number, directions: number, members: number) {
  await expect(page.getByTestId('event-start')).toHaveAttribute('data-min', String(start));
  await expect(page.getByTestId('event-end')).toHaveAttribute('data-min', String(start + 20));
  const d = page.getByTestId('event-directions');
  await expect(d).toHaveAttribute('data-count', String(directions));
  await expect(d).toHaveAttribute('data-total', '7');
  const m = page.getByTestId('event-members');
  await expect(m).toHaveAttribute('data-count', String(members));
  await expect(m).toHaveAttribute('data-total', '3');
}

for (const width of [360, 430]) {
  test(`AC-06 ${width}px에서 가로 넘침과 콘솔 오류가 없다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const errors = watchErrors(page);
    await open(page);
    await expect(page.getByTestId('event-recommendation')).toBeVisible();
    await expectNoSideScroll(page);
    await page.getByTestId('apply-recommendation').click();
    await expect(page.getByTestId('event-start')).toHaveAttribute('data-min', '1360');
    await expectNoSideScroll(page);
    expect(errors).toEqual([]);
  });
}

test('AC-14 예시 일행은 23:00 시작에 0명, 22:40 시작에 3명', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('event-members')).toHaveAttribute('data-count', '0');
  await pick(page, 1360);
  await expect(page.getByTestId('event-members')).toHaveAttribute('data-count', '3');
});

test('AC-26 추천 적용과 시작 시각별 참여 가능 수', async ({ page }) => {
  await open(page);
  await expectEvent(page, 1380, 2, 0);
  const rec = page.getByTestId('event-recommendation');
  await expect(rec).toHaveAttribute('data-status', 'ok');
  await expect(rec).toHaveAttribute('data-min', '1360');
  await expect(rec).toContainText('22:40');

  await page.getByTestId('apply-recommendation').click();
  await expectEvent(page, 1360, 6, 3);
  await expect(page.getByTestId('event-option-1360')).toHaveAttribute('aria-pressed', 'true');

  // 23:10에 나가야 하는 부평·서현은 23:10에 끝나는 행사에 참여할 수 있다
  await pick(page, 1370);
  await expectEvent(page, 1370, 4, 2);
  await pick(page, 1340);
  await expectEvent(page, 1340, 7, 3);

  // 원래 시각으로 돌아갈 수 있고 추천은 그대로다
  await pick(page, 1380);
  await expectEvent(page, 1380, 2, 0);
  await expect(rec).toHaveAttribute('data-min', '1360');
});

test('AC-27 후보 16개 중 추천보다 늦은 시각은 모두 6방향 미만이다', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId(/^event-option-\d+$/)).toHaveCount(16);
  const counts = new Map<number, number>();
  for (let min = 1260; min <= 1410; min += 10) {
    await pick(page, min);
    await expect(page.getByTestId('event-start')).toHaveAttribute('data-min', String(min));
    counts.set(min, Number(await page.getByTestId('event-directions').getAttribute('data-count')));
  }
  expect(Math.max(...[...counts].filter(([, n]) => n >= 6).map(([min]) => min))).toBe(1360);
});

const isKonkuk = (r: Row, dir: string) => r.hub === '건대' && r.dir === dir;
for (const [name, data, problem] of [
  ['누락', rows().filter((r) => !isKonkuk(r, '하남')), '하남'],
  ['중복', [...rows(), rows().find((r) => isKonkuk(r, '수원'))!], '수원'],
] as const) {
  test(`AC-27 방향 ${name}이면 자료 확인 중이고 추천을 적용할 수 없다`, async ({ page }) => {
    await open(page, [...data]);
    const rec = page.getByTestId('event-recommendation');
    await expect(rec).toHaveAttribute('data-status', 'incomplete');
    await expect(rec).toHaveAttribute('data-min', '');
    await expect(rec).toContainText('막차 자료 확인 중');
    await expect(rec).toContainText(problem);
    await expect(page.getByTestId('apply-recommendation')).toBeDisabled();
  });
}

test('AC-27 조건에 맞는 시각이 없으면 추천을 적용할 수 없다', async ({ page }) => {
  await open(
    page,
    rows().map((r) => (r.hub === '건대' ? { ...r, last: '21:00' } : r)),
  );
  const rec = page.getByTestId('event-recommendation');
  await expect(rec).toHaveAttribute('data-status', 'no_candidate');
  await expect(rec).toContainText('조건을 만족하는 시간이 없어요');
  await expect(page.getByTestId('apply-recommendation')).toBeDisabled();
});
