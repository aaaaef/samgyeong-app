// 같은 자리를 빠르게 두 번 눌렀을 때, 화면이 바뀌며 그 자리로 들어온 다른 버튼이 눌리지 않는지 본다.
import { expect, test, type Page } from '@playwright/test';
import { closeDb, putPass, rows } from './lib/db';
import { DEMO_DATE, type Station } from './lib/oracle';
import { readScreen } from './lib/screen';
import { rested, tap } from './lib/tap';

test.use({ serviceWorkers: 'block' });
test.afterAll(closeDb);

const TWO: Station[] = ['daehwa', 'bupyeong'];
const FOUR: Station[] = ['daehwa', 'bupyeong', 'seohyeon', 'suwon'];

interface Case {
  name: string;
  /** 누르기 전까지 화면을 준비한다 */
  open: (page: Page) => Promise<void>;
  button: (page: Page) => ReturnType<Page['getByRole']>;
  /** 두 번 누른 뒤 있어야 할 주소 */
  path: RegExp;
  /** 두 번 누른 뒤 남아야 할 사람. 적지 않으면 보지 않는다 */
  members?: Station[];
  /** 두 번 누른 뒤 고른 행사 시작 */
  start?: string;
}

async function seed(page: Page, members: Station[], demo = true): Promise<void> {
  await page.addInitScript(
    ([party, isDemo]) => {
      const area = isDemo ? sessionStorage : localStorage;
      const key = isDemo ? 'samgyeong.demo.party.v1' : 'samgyeong.party.v1';
      if (area.getItem(key) === null) area.setItem(key, party);
    },
    [JSON.stringify({ members, walkMin: 5 }), demo] as const,
  );
}
const home = (members: Station[], demo = true) => async (page: Page) => {
  await seed(page, members, demo);
  await page.goto(`/?demo=${demo ? 1 : 0}`);
};
const shop = (members: Station[]) => async (page: Page) => {
  await seed(page, members);
  await page.goto('/s/konkuk-a?demo=1&entry=preview');
};
const pass = async (page: Page) => {
  const token = await putPass({
    hub: 'konkuk', members: ['daehwa', 'bupyeong', 'seohyeon'], walk: 5, date: DEMO_DATE, isDemo: true,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  await page.goto(`/p/${token}`);
  return token;
};
const byName = (name: string | RegExp) => (page: Page) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).or(page.getByRole('link', { name, exact: typeof name === 'string' })).first();

const without = (members: Station[], i: number) => members.filter((_, n) => n !== i);
const removal = (where: string, open: (m: Station[]) => Case['open'], members: Station[], i: number, path: RegExp): Case => ({
  name: `${where} ${members.length}명에서 ${i + 1}번째 빼기`,
  open: open(members),
  button: (page) => page.getByTestId(`remove-member-${i}`) as never,
  path,
  members: without(members, i),
});

/** 역 고르기 창이 닫히면서 그 아래 있던 버튼이 눌리는지 본다 */
const picking = (where: string, open: (m: Station[]) => Case['open'], members: Station[], station: Station, path: RegExp): Case => ({
  name: `${where} ${members.length}명에 ${station} 더하기`,
  open: async (page) => {
    await open(members)(page);
    await tap(page.getByTestId('add-member'));
  },
  button: (page) => page.getByTestId(`station-option-${station}`) as never,
  path,
  members: [...members, station],
});
const ONE_TO_THREE: Station[][] = [['daehwa'], TWO, [...TWO, 'seohyeon']];

const CASES: Case[] = [
  ...ONE_TO_THREE.flatMap((m) => (['suwon', 'donong', 'hanam'] as Station[]).flatMap((st) => [
    picking('S1', home, m, st, /^\/$/),
    picking('S4', shop, m, st, /^\/s\/konkuk-a$/),
  ])),
  { name: 'S1 서현역 친구 합류', open: home(TWO), button: byName('서현역 친구 합류'), path: /^\/$/, members: [...TWO, 'seohyeon'] },
  { name: 'S1 예시 처음부터, 2명', open: home(TWO), button: byName('예시 처음부터'), path: /^\/$/, members: TWO },
  { name: 'S1 예시 처음부터, 4명', open: home(FOUR), button: byName('예시 처음부터'), path: /^\/$/, members: TWO },
  { name: 'S1 예시로 보기', open: home([], false), button: byName('예시로 보기'), path: /^\/$/, members: TWO },
  ...[0, 1].map((i) => removal('S1', home, TWO, i, /^\/$/)),
  ...[0, 1, 2, 3].map((i) => removal('S1', home, FOUR, i, /^\/$/)),
  removal('S1', home, ['daehwa'], 0, /^\/$/),
  { name: 'S1 통행첩 만들기', open: home(FOUR), button: byName('통행첩 만들기'), path: /^\/make$/ },
  { name: 'S1 1위 동네', open: home(FOUR), button: (p) => p.getByTestId('top-hub') as never, path: /^\/make$/ },
  { name: 'S1 가게 체험', open: home(TWO), button: (p) => p.getByTestId('try-shop') as never, path: /^\/s\/konkuk-a$/ },
  ...[0, 1, 2, 3].map((i) => removal('S4', shop, FOUR, i, /^\/s\/konkuk-a$/)),
  { name: 'S4 예시 일행으로 보기', open: (p) => p.goto('/s/konkuk-a?demo=1&entry=preview').then(() => undefined), button: byName(/^예시 일행으로 보기/), path: /^\/s\/konkuk-a$/, members: [...TWO, 'seohyeon'] },
  { name: 'S4 통행첩 만들기', open: shop(TWO), button: byName('통행첩 만들기'), path: /^\/make$/ },
  { name: 'S3 내 종 켜기', open: async (p) => void (await pass(p)), button: byName('내 종 켜기'), path: /^\/p\// },
  ...['18:40', '22:31', '첫 종 5초 전', '다음 날 00:01'].map((name): Case => ({
    name: `S3 시연 ${name}`, open: async (p) => void (await pass(p)), button: byName(name), path: /^\/p\//,
  })),
  {
    name: 'S3 다시 시도하기',
    open: async (page) => {
      // DB를 멈추지 않고 이 통행첩을 읽을 때만 실패하게 했다가, 누르기 직전에 되돌린다
      const token = await pass(page);
      const [saved] = await rows('select members from passes where token = $1', [token]);
      await rows(`update passes set members = '[null]' where token = $1`, [token]);
      await page.reload();
      await expect(byName('다시 시도하기')(page)).toBeVisible();
      await rows('update passes set members = $2 where token = $1', [token, JSON.stringify(saved!.members)]);
    },
    button: byName('다시 시도하기'),
    path: /^\/p\//,
  },
  {
    name: 'S7 추천 시각 적용', open: async (p) => void (await p.goto('/report/konkuk')),
    button: (p) => p.getByTestId('apply-recommendation') as never, path: /^\/report\/konkuk$/, start: '1360',
  },
];

for (const c of CASES) {
  for (const gap of [60, 250]) {
    test(`두 번 누르기 ${c.name}: ${gap}ms 간격이어도 한 번 누른 것과 같다`, async ({ page }) => {
      const clicks: string[] = [];
      const posts: string[] = [];
      page.on('request', (r) => r.method() === 'POST' && posts.push(new URL(r.url()).pathname));
      await page.exposeFunction('sawClick', (what: string) => void clicks.push(what));
      await page.addInitScript(() => {
        document.addEventListener('click', (e) => {
          const hit = (e.target as Element).closest('a, button, label, input, summary');
          const text = hit ? (hit.getAttribute('aria-label') ?? (hit as HTMLElement).innerText).replace(/\s+/g, ' ').trim() : '';
          if (hit) {
            // detail이 2면 브라우저가 두 번째 누름으로 알려 준 것이다. 실제 휴대폰에서는 다를 수 있다
            (window as unknown as { sawClick(s: string): void }).sawClick(`${location.pathname} ${text.slice(0, 24)} (detail ${e.detail})`);
          }
        }, true);
      });
      await c.open(page);
      const button = c.button(page);
      await expect(button).toBeEnabled();
      await page.waitForLoadState('networkidle');
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
      posts.length = 0;
      await rested(page); // 준비하며 누른 것과는 띄운다
      await page.touchscreen.tap(...at);
      await page.waitForTimeout(gap);
      await page.touchscreen.tap(...at);
      await page.waitForTimeout(900);

      test.info().annotations.push({ type: '눌린 것', description: clicks.join(' → ') });
      if (c.members) {
        const stored = await page.evaluate(() => {
          const demo = document.querySelector('[data-testid="demo-bar"]') !== null;
          const text = (demo ? sessionStorage : localStorage).getItem(demo ? 'samgyeong.demo.party.v1' : 'samgyeong.party.v1');
          return (JSON.parse(text ?? '{"members":[]}') as { members: string[] }).members;
        });
        expect.soft(stored, `눌린 것: ${clicks.join(' → ')}`).toEqual(c.members);
      }
      expect.soft(new URL(page.url()).pathname, `눌린 것: ${clicks.join(' → ')}`).toMatch(c.path);
      expect.soft(posts.filter((p) => p === '/api/passes'), '누르지 않은 저장').toEqual([]);
      if (c.start) await expect.soft(page.getByTestId('event-start')).toHaveAttribute('data-min', c.start);
      // 만들기로 넘어갔으면 '나는 누구'는 가장 먼저 일어나는 사람 그대로다
      if (new URL(page.url()).pathname === '/make') {
        const s = await readScreen(page);
        const first = Math.min(...s.people.map((p) => p.leave));
        expect.soft(s.people.find((p) => p.chosen)?.leave, `눌린 것: ${clicks.join(' → ')}`).toBe(first);
      }
    });
  }
}

// 두 번 누르기를 막다가 도보 시간을 빠르게 바꾸는 것까지 막으면 안 된다
for (const [name, path] of [['S1', '/?demo=1'], ['S2', '/make?hub=konkuk&demo=1']] as const) {
  for (const gap of [60, 250]) {
    test(`이어 누르기 ${name} 도보 −/+: ${gap}ms 간격으로 눌러도 누른 만큼 바뀐다`, async ({ page }) => {
      await seed(page, TWO);
      await page.goto(path);
      const value = page.getByTestId('walk-value');
      await expect(value).toHaveText('5분');
      await page.waitForLoadState('networkidle');
      // 한 번 누를 때마다 자리를 다시 재지 않고, 손가락을 그대로 둔 채 이어 누른다
      const press = async (button: string, times: number) => {
        const target = page.getByRole('button', { name: button });
        // 아래에 붙은 막대에 가린 채로 누르지 않게, 사람이 올려 보듯 화면 가운데로 옮긴다
        await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const box = (await target.boundingBox())!;
        for (let i = 0; i < times; i += 1) {
          if (i) await page.waitForTimeout(gap);
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        }
      };
      await press('1분 늘리기', 6);
      await expect(value).toHaveText('11분');
      await press('1분 줄이기', 4);
      await expect(value).toHaveText('7분');
      // − 바로 뒤에 +를 눌러도 막지 않는다. 두 버튼은 30px보다 떨어져 있다
      await press('1분 늘리기', 1);
      await press('1분 줄이기', 2);
      await expect(value).toHaveText('6분');
      expect(new URL(page.url()).pathname).toBe(new URL(path, page.url()).pathname);
    });
  }
}
