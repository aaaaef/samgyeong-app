// L2 사람별 시나리오. 8명이 저마다 처음부터 끝까지 한 흐름으로 쓴다. 화면 3종에서 돌린다.
import { expect, test as base, type TestInfo } from '@playwright/test';
import { closeDb } from './lib/db';
import { bellText, clockText, type Station } from './lib/oracle';
import { readScreen } from './lib/screen';
import { tap } from './lib/tap';
import { EXAMPLE, expectLeave, PENDING, titleOf, User, type Options } from './lib/user';

interface Fixtures {
  person: (options: Options) => Promise<User>;
}
const test = base.extend<Fixtures>({
  person: async ({ browser }, use, info) => {
    const users: User[] = [];
    await use(async (options) => {
      const u = await User.start(browser, info, options);
      users.push(u);
      return u;
    });
    for (const [i, u] of users.entries()) {
      if (info.status !== info.expectedStatus) await u.saveEvidence(`${info.project.name}-${info.title.slice(0, 2)}-${i}`);
      await u.end();
    }
  },
});
test.afterAll(closeDb);

/** Windows의 WebKit에는 소리와 진동이 없다. 문구까지만 보고 확인 못 한 것으로 남긴다 */
function rangOnce(info: TestInfo, u: User, rings: { sound: number; vibrate: number }): void {
  if (u.webkit) {
    info.annotations.push({ type: '확인 못 함', description: 'WebKit에서 종소리와 진동' });
    expect(rings).toEqual({ sound: 0, vibrate: 0 });
  } else expect(rings).toEqual({ sound: 1, vibrate: 1 });
}
const THREE: Station[] = [...EXAMPLE.members, 'seohyeon'];

test('1 혼자 온 수원 준호: 동네를 고르고 종을 듣는다', async ({ person }, info) => {
  const u = await person({ mode: 'normal' });
  await u.go('/?demo=0');
  await u.check();
  await u.add('suwon');
  const s = await u.check();
  expect(s.rows).toHaveLength(6);
  expect(s.rows[0]).toMatchObject({ hub: 'hongdae', rank: '1' });
  expect(s.rows[0]!.text).toContain('23:00'); // 막차 23:20 − 5 − 15
  await expect(u.page.getByRole('heading', { name: /수원.*돌아가는 밤/ })).toBeVisible();
  await u.walk(5);
  expect((await u.check()).rows[0]!.text).toContain('22:55');

  await u.toMake('hongdae');
  expect((await u.check()).leave!.text).toBe('22:55');
  await expect(u.page.getByRole('checkbox', { name: '서울시 막차 리포트에 보태기' })).not.toBeChecked();
  await expect(u.page.getByText(/일행의 귀가역과 도보 시간, 출발 시각이 서버에 저장돼요/)).toBeVisible();
  expect(await u.create()).not.toBeNull();
  await u.check();
  await expect(u.page.getByRole('heading', { level: 1 })).toHaveText(titleOf('hongdae'));
  await u.toggleBell();
  rangOnce(info, u, await u.passBell());
  await expect(u.page.getByText('지금 일어나세요. 막차 23:20')).toBeVisible();
  await u.check();
  expect(u.returns).toEqual([]); // 동의하지 않았다
  await u.settleSaves();
});

test('2 서현 친구를 나중에 더하는 민지: 추천이 바뀐 까닭을 보고 단톡방에 보낸다', async ({ person, browserName }) => {
  const u = await person({ mode: 'demo' });
  await u.go('/?demo=1');
  expect((await u.check()).topHub).toBe('hongdae');
  await expectLeave(u.page, 1410);
  await u.quickJoin();
  const s = await u.check();
  expect([s.topHub, s.leave!.text, s.members.length]).toEqual(['konkuk', '23:08', 3]);
  expect(s.reason).toContain('서현행 막차가 홍대입구에서 23:13이라, 건대입구가 15분 더');
  await expect(u.page.getByRole('button', { name: '서현역 친구 합류' })).toHaveCount(0);
  await u.toMake();
  await u.check();
  await expect(u.page.getByText('시연 중에는 귀가 기록을 보내지 않아요')).toBeVisible();
  const token = await u.create(true);
  await u.check();

  // 공유 창이 없는 브라우저에서는 링크를 복사한다
  if (browserName === 'chromium') await u.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await tap(u.page.getByRole('button', { name: '공유하기' }));
  if (browserName === 'chromium') {
    await expect(u.page.getByText('링크를 복사했어요')).toBeVisible();
    expect(await u.page.evaluate(() => navigator.clipboard.readText())).toContain(`https://samgyeong.example/p/${token}`);
  } else test.info().annotations.push({ type: '확인 못 함', description: 'WebKit에서 공유 창과 복사된 내용' });
  await u.check();
  await u.back(); // 만들기 화면으로 돌아가도 일행은 그대로다
  await u.check();
  await u.home();
  expect((await u.check()).members).toEqual(THREE);
  await u.settleSaves();
});

test('3 자정을 넘는 사우행: 23:47에 일어나고 막차는 다음 날 00:08이다', async ({ person }, info) => {
  const u = await person({ mode: 'normal' });
  await u.go('/?demo=0');
  await u.add('sau');
  await u.walk(1);
  const s = await u.check();
  expect(s.rows[0]).toMatchObject({ hub: 'hongdae', rank: '1' });
  await u.toMake('hongdae');
  const make = await u.check();
  expect([make.leave!.text, make.last!.min]).toEqual(['23:47', 1448]);
  expect(make.last!.text).toContain('다음 날 00:08');
  await u.create();
  await u.check();
  await u.toggleBell();
  rangOnce(info, u, await u.passBell());
  if (!u.webkit) expect(u.rings.every((r) => r.min === 1427)).toBe(true);
  await expect(u.page.getByText('지금 일어나세요. 막차 다음 날 00:08')).toBeVisible();
  await u.jump('다음 날 00:01');
  await u.check();
  await u.page.reload();
  await u.check();
  await u.settleSaves();
});

test('4 막차를 모르는 역이 낀 일행: 그 동네를 추천하지 않고 까닭을 말한다', async ({ person }) => {
  const all = ['hongdae', 'jongno3ga', 'euljiro3ga', 'gangnam', 'seongsu', 'konkuk'] as const;
  const u = await person({
    mode: 'normal',
    blanks: [['konkuk', 'seohyeon'], ...all.map((h) => [h, 'giheung'] as const)],
  });
  await u.go('/?demo=0');
  for (const s of THREE) await u.add(s);
  const s = await u.check();
  expect(s.topHub).toBe('gangnam'); // 건대입구가 빠지면 강남과 성수가 공동 1위
  expect(s.rows.at(-1)).toMatchObject({ hub: 'konkuk', rank: '', clickable: false });
  expect(s.rows.at(-1)!.text).toContain('막차 미확인');
  await expect(u.page.getByText(/공동 1위/).first()).toBeVisible();
  await u.add('giheung');
  const none = await u.check();
  expect(none.topHub).toBeNull();
  expect(none.text).toContain('이 일행은 아직 막차를 확인하지 못했어요');
  await expect(u.page.getByRole('link', { name: '통행첩 만들기' })).toHaveCount(0);
  await u.go('/s/konkuk-a');
  await u.check();
  await expect(u.page.getByRole('link', { name: '통행첩 만들기' })).toHaveCount(0);
  await u.remove(3);
  await u.remove(2);
  expect((await u.check()).leave!.text).toBe('23:07');
});

test('5 통행첩 링크만 받은 사람: 같은 시각을 보고 내 종을 켠다 (AC-08)', async ({ person }, info) => {
  const host = await person({ mode: 'normal' });
  await host.go('/?demo=0');
  for (const s of THREE) await host.add(s);
  await host.walk(1);
  await host.toMake('konkuk');
  const token = (await host.create())!;
  const sent = await host.check();

  const guest = await person({ mode: 'normal' });
  await guest.go(`/p/${token}`);
  const got = await guest.check();
  const times = (s: typeof sent) => [s.title, s.leave, s.last, s.people.map((p) => [p.station, p.leave, p.last])];
  expect(times(got)).toEqual(times(sent));
  await guest.choose('seohyeon');
  await guest.check();
  await guest.toggleBell();
  const early = await guest.passBell(); // 가장 이른 대화행의 시각. 서현행의 종은 아직이다
  expect(early).toEqual({ sound: 0, vibrate: 0 });
  await expect(guest.page.getByText('곧 일어날 시간이에요')).toBeVisible();
  await guest.context.clock.fastForward(181_000);
  await guest.page.waitForTimeout(500);
  await guest.check();
  await expect(guest.page.getByText('지금 일어나세요. 막차 23:31')).toBeVisible();
  const count = (kind: string) => guest.rings.filter((r) => r.kind === kind).length;
  rangOnce(info, guest, { sound: count('sound'), vibrate: count('vibrate') });
  if (!guest.webkit) expect(guest.rings.every((r) => r.min === 1390)).toBe(true);
  // 통행첩을 보기만 해도 내 일행은 생기지 않는다
  await guest.home();
  expect((await guest.check()).members).toEqual([]);
});

test('6 가게 A에서 B로 옮긴 일행: 23:07이 23:03이 되고 새 종만 울린다 (AC-09)', async ({ person }, info) => {
  const u = await person({ mode: 'demo' });
  await u.go('/s/konkuk-a?demo=1');
  await u.check();
  await u.example();
  expect((await u.check()).leave!.text).toBe('23:07');
  await u.toMake();
  const inA = await u.check();
  expect(inA.leave!.text).toBe('23:07');
  await expect(u.page.getByRole('button', { name: '1분 늘리기' })).toHaveCount(0); // 가게가 정한 도보
  const a = (await u.create())!;
  await u.check();
  await u.toggleBell();

  await u.go('/s/konkuk-b'); // 새 가게의 QR을 찍었다
  expect((await u.check()).leave!.text).toBe('23:03');
  await u.toMake();
  await u.check();
  const b = (await u.create())!;
  expect((await u.check()).leave!.text).toBe('23:03');
  await expect(u.page.getByRole('button', { name: '내 종 켜기' })).toBeVisible();
  await u.toggleBell();
  rangOnce(info, u, await u.passBell());
  await u.check();

  await u.go(`/p/${a}`); // 앞 통행첩의 종은 꺼져 있고 시각이 지나도 울리지 않는다
  expect((await u.check()).bellOn).toBe(false);
  await u.passBell();
  await u.check();
  expect(u.rings.filter((r) => r.token === a)).toEqual([]);
  expect(u.rings.every((r) => r.token === b)).toBe(true);
  expect(u.qr.map((q) => q.shopId)).toEqual(['konkuk-a', 'konkuk-b']);
  await u.settleSaves();
});

test('7 지하 술집에서 통신이 끊긴 사람: 계산을 이어 하고 통행첩은 나중에 하나만 저장된다 (AC-17, AC-18)', async ({ person }) => {
  const u = await person({ mode: 'demo' });
  await u.go('/?demo=1');
  await u.check();
  await u.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await u.setOffline(true);
  await u.page.reload();
  await u.check();
  await u.add('hanam');
  await u.walk(2);
  await u.check();
  await u.remove(0);
  const s = await u.check();
  await u.toMake(s.topHub as never);
  // 가장 먼저 일어나는 사람이 아니라 다른 사람이 나다. 저장이 늦어져도 그대로여야 한다
  const me = (await u.check()).people.find((p) => !p.chosen)!.station;
  await u.choose(me);
  await u.check();
  expect(await u.create()).toBeNull();
  await expect(u.page.getByText(PENDING).first()).toBeVisible();
  await expect(u.page.getByRole('button', { name: '글로 복사하기' })).toBeVisible();
  await expect(u.page.getByText(`${clockText(s.leave!.min)} `, { exact: false }).first()).toBeVisible();
  await u.check();
  await u.page.reload(); // 기다리는 동안 앱을 다시 열어도 사라지지 않는다
  await u.check();

  await u.setOffline(false);
  await u.minute();
  await tap(u.page.getByRole('link', { name: '통행첩 보기' }).first());
  await u.page.waitForURL(/\/p\//);
  const opened = await u.check();
  expect(opened.leave!.min).toBe(s.leave!.min);
  const chosen = (x: typeof opened) => x.people.find((p) => p.chosen)!.station;
  expect(chosen(opened)).toBe(me);
  expect(u.saves.size).toBe(1);
  await u.settleSaves();

  await u.setOffline(true); // 한 번 연 통행첩은 통신 없이도 열린다
  await u.page.reload();
  const again = await u.check();
  expect(again.leave!.min).toBe(s.leave!.min);
  expect(chosen(again)).toBe(me);
});

test('8 23:59에 열어 00:01까지 켜 둔 사람: 자정에 한 번 울리고 다시 울리지 않는다 (AC-10)', async ({ person }, info) => {
  const u = await person({ mode: 'normal', startMin: 1438 });
  await u.go('/?demo=0');
  await u.add('dongtan');
  await u.walk(-5);
  const s = await u.check();
  expect(s.rows[0]).toMatchObject({ hub: 'gangnam', rank: '1' });
  await u.toMake('gangnam');
  expect((await u.check()).leave).toEqual({ min: 1440, text: '다음 날 00:00' }); // 막차 다음 날 00:15 − 0 − 15
  await u.create();
  await u.check();
  await u.toggleBell();
  const at = async (min: number) => {
    const now = await u.page.evaluate(() => Date.now());
    await u.context.clock.fastForward(Date.parse(`${u.date}T00:00:00+09:00`) + min * 60_000 + 2_000 - now);
    const text = bellText(1440, 1455, 0, min);
    await expect(u.page.getByText(text)).toBeVisible();
    return u.check();
  };
  await at(1439);
  expect(u.rings).toEqual([]);
  await at(1440);
  await at(1441); // 00:01
  const count = (kind: string) => u.rings.filter((r) => r.kind === kind).length;
  rangOnce(info, u, { sound: count('sound'), vibrate: count('vibrate') });
  await u.page.reload();
  await u.check();
  await at(1456); // 막차 뒤
  await at(1440 + 240); // 04:00에 영업일이 바뀌어도 내일 종이 되지 않는다
  await u.page.reload();
  await u.check();
  expect((await readScreen(u.page)).text).not.toContain('종까지');
  rangOnce(info, u, { sound: count('sound'), vibrate: count('vibrate') });
  await u.settleSaves();
});
