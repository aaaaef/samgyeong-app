// 검사기가 정말 잡아내는지 본다. 멀쩡한 화면은 통과하고, 일부러 틀린 값을 넣으면 그 번호로 실패해야 한다.
// 앱 코드는 바꾸지 않고 화면의 값, 기기 저장값만 바꾼다.
import { expect, test as base, type Page } from '@playwright/test';
import { closeDb, putPass, savedPasses } from './lib/db';
import { DEMO_DATE } from './lib/oracle';
import { User, type Options } from './lib/user';

const test = base.extend<{ person: (o: Options) => Promise<User> }>({
  person: async ({ browser }, use, info) => {
    const users: User[] = [];
    await use(async (o) => {
      const u = await User.start(browser, info, o);
      users.push(u);
      return u;
    });
    for (const u of users) await u.end();
  },
});
test.afterAll(closeDb);

/** 검사가 이 번호로 실패한다 */
async function caught(u: User, rule: number): Promise<void> {
  const message = await u.check().then(() => '', (e: Error) => e.message);
  expect(message).toContain(`[${rule}]`);
}
const setText = (page: Page, selector: string, from: string | RegExp, to: string) =>
  page.evaluate(
    ([sel, source, text]) => {
      const root = document.querySelector(sel!)!;
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) n.nodeValue = n.nodeValue!.replace(new RegExp(source!), text!);
    },
    [selector, typeof from === 'string' ? from : from.source, to],
  );
async function openPass(u: User): Promise<string> {
  const token = await putPass({
    hub: 'konkuk', members: ['daehwa', 'bupyeong', 'seohyeon'], walk: 5, date: DEMO_DATE, isDemo: true,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  await u.go(`/p/${token}`);
  await u.check();
  return token;
}
const HOME = '/?demo=1';

test('1 첫 종이 가장 이른 사람보다 늦으면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await u.go(HOME);
  await u.check();
  await u.page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('[data-testid="group-leave"]')!;
    e.dataset.min = '1411';
    e.textContent = '23:31';
  });
  await caught(u, 1);
});

test('2 도보를 늘렸는데 늦어지면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await u.go(HOME);
  await u.check();
  await u.walk(2);
  await u.check();
  await setText(u.page, '[data-testid="hub-row-konkuk"]', '23:06', '23:09'); // 5분일 때 23:08이었다
  await caught(u, 2);
});

test('3 막차를 모르는 동네에 순위가 있으면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo', blanks: [['hongdae', 'daehwa']] });
  await u.go(HOME);
  expect((await u.check()).topHub).toBe('euljiro3ga');
  await u.page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="hub-row-hongdae"]')!.dataset.rank = '1';
  });
  await caught(u, 3);
});

test('4 화면의 사람별 시각이 통행첩과 다르면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await openPass(u);
  await setText(u.page, 'main', '23:11', '23:12');
  await caught(u, 4);
});

test('4 알림에 적힌 시각이 고른 사람과 다르면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await openPass(u);
  await u.page.evaluate(() => {
    const h = [...document.querySelectorAll('h2')].find((x) => x.innerText.startsWith('내 종'))!;
    h.textContent = '내 종 · 대화행 23:11';
  });
  await caught(u, 4);
});

test("4 고른 '나는 누구'가 다른 사람으로 돌아가면 잡는다", async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await openPass(u);
  await u.choose('seohyeon');
  await u.check();
  await u.page.evaluate(() => localStorage.clear()); // 고른 사람을 잊은 앱
  await u.page.reload();
  const message = await u.check().then(() => '', (e: Error) => e.message);
  expect(message).toContain("[4] '나는 누구'가 바뀌었다");
});

test('5 울린 기록이 지워져 두 번 울리면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await openPass(u);
  await u.toggleBell();
  expect(await u.passBell()).toEqual({ sound: 1, vibrate: 1 });
  await u.check();
  await u.jump('18:40');
  await u.page.evaluate(() => localStorage.clear());
  await u.page.reload();
  await u.check();
  await u.toggleBell();
  expect(await u.passBell()).toEqual({ sound: 2, vibrate: 2 });
  await caught(u, 5);
});

test('5 종 시각보다 몇 초라도 일찍 울리면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await openPass(u);
  await u.page.getByRole('button', { name: '첫 종 5초 전' }).click();
  await u.page.evaluate(() => {
    const audio = new AudioContext();
    const sound = audio.createOscillator();
    sound.connect(audio.createGain());
    sound.start();
  });
  expect(u.rings.map((r) => r.min)).toEqual([1387]); // 23:07:55. 종은 23:08이다
  await caught(u, 5);
});

test('5 지난 종이 내일 종처럼 보이면 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await openPass(u);
  await u.jump('다음 날 00:01');
  await u.check();
  await setText(u.page, 'main', /막차를 놓쳤을 수 있어요.*/, '종까지 23시간 7분');
  await caught(u, 5);
});

test('6 잘못된 글자, 콘솔 오류, 빈 화면을 잡는다', async ({ person }) => {
  for (const spoil of [
    () => void document.querySelector('main')!.append('NaN'),
    () => console.error('시험용 오류'),
    () => void setTimeout(() => { throw new Error('시험용 예외'); }),
    () => document.body.replaceChildren(),
  ]) {
    const u = await person({ mode: 'demo' });
    await u.go(HOME);
    await u.check();
    await u.page.evaluate(spoil);
    await caught(u, 6);
  }
});

test('저장 건수 검사가 저장되지 않은 요청을 잡는다', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await u.go(HOME);
  await u.check();
  await u.toMake('hongdae');
  await u.check();
  await u.create();
  await u.settleSaves();
  const missing = '00000000-0000-4000-8000-000000000000';
  expect(await savedPasses([missing])).toEqual({ [missing]: 0 });
  u.saves.set(missing, '{}');
  await expect(u.settleSaves()).rejects.toThrow('키마다 한 줄');
});
