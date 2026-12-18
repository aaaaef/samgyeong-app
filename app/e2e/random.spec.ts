// L3 무작위 사용. 시드 하나가 한 사람이다. 10~30번 누르고 행동마다 지켜야 할 것 6개를 검사한다.
// 하나만 다시 돌리기: L3_SEEDS=small:1025 npx playwright test -c e2e --project=l3-small
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { closeDb } from './lib/db';
import { bellOf, HUBS, ranking, STATIONS, type Blank, type ShopId, type Station } from './lib/oracle';
import { passNow } from './lib/rules';
import type { Screen } from './lib/screen';
import { tap } from './lib/tap';
import { User } from './lib/user';

const ROUND = Number(process.env.ROUND_SEED ?? 1);
/** 한 라운드의 76번. 화면 셋이 나눠 쓴다. 설정 파일이 이름으로 자기 화면 것만 고른다 */
const SCREENS = [...Array<string>(30).fill('small'), ...Array<string>(16).fill('iphone'), ...Array<string>(30).fill('large')];
const RUNS = process.env.L3_SEEDS
  ? process.env.L3_SEEDS.split(',').map((x) => ({ screen: x.split(':')[0]!, seed: Number(x.split(':')[1]) }))
  : SCREENS.map((screen, n) => ({ screen, seed: ROUND * 1000 + n }));

/** mulberry32. 같은 시드는 늘 같은 순서를 준다 */
function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, pick: <T>(list: readonly T[]): T => list[int(list.length)]!, chance: (p: number) => next() < p };
}
type Dice = ReturnType<typeof dice>;

interface Move {
  name: string;
  weight: number;
  run: () => Promise<void>;
}

/** 지금 화면에서 사람이 할 수 있는 일 */
function movesOn(u: User, s: Screen, d: Dice): Move[] {
  const moves: Move[] = [];
  const add = (name: string, weight: number, run: Move['run']) => moves.push({ name, weight, run });
  const count = u.party.members.length;
  const stations = STATIONS.map((x) => x[0]);
  const station: Station = d.pick(stations);
  const steps = d.pick([-10, -3, -1, 1, 2, 5, 12]);

  // 어느 화면에서나
  // 통신 없이 다시 여는 것은 서비스 워커가 저장한 화면만 된다
  const reopens = !u.offline || (s.kind !== 'other' && s.path !== '/s/none');
  if (reopens) add('새로고침', 3, async () => void (await u.page.reload()));
  if (!u.offline) add('뒤로 가기', 4, () => u.back());
  // 통신이 없을 때 서비스 워커가 대신 보여 주는 안내 화면. 통신이 돌아와도 눌러서 다시 연다
  const stoppedPass = s.kind === 'pass' && !s.people.length;
  if (u.worker) {
    add(u.offline ? '통신 복구' : '통신 끊기', u.offline ? 8 : 3, async () => {
      await u.setOffline(!u.offline);
      if (stoppedPass) await tap(u.page.getByRole('link', { name: '다시 시도하기' }));
    });
  }
  // WebKit은 서비스 워커를 켜면 요청을 가로챌 수 없다. 그때는 통신 끊기로만 본다
  if (!u.webkit || !u.worker) add(u.fail ? '저장 다시 됨' : '저장 실패 시작', u.fail ? 5 : s.kind === 'make' ? 8 : 2, async () => {
    const kind = d.pick(['503', '끊김', '응답 유실'] as const);
    u.setFail(u.fail ? null : kind);
    u.log.push(`  저장: ${u.fail ?? '정상'}`);
  });
  add('60초 지나기', 3, () => u.minute());
  add('화면을 가렸다가 다시 보기', 3, async () => {
    await u.setHidden(true);
    if (d.chance(0.5)) await u.minute();
    await u.setHidden(false);
  });
  const shop: ShopId = d.pick(['konkuk-a', 'konkuk-b']);
  add(`가게 QR ${shop}`, 4, () => u.go(`/s/${shop}`));
  add('첫 화면으로', 3, () => u.home());
  const to = d.pick(['18:40', '22:31', '다음 날 00:01'] as const);
  if (!stoppedPass) add(`시간 건너뛰기 ${to}`, 3, () => u.jump(to));
  if (!u.offline) {
    const path = d.pick(['/report/seoul', '/report/konkuk', '/about', '/s/none']);
    add(`둘러보기 ${path}`, 2, () => u.go(path));
  }
  const tokens = [...u.passes.keys()];
  if (tokens.length) {
    const token = d.pick(tokens);
    add(`통행첩 다시 열기 ${token}`, 4, () => u.go(`/p/${token}`));
    if (!u.offline) {
      add(`다른 탭에 통행첩 열기 ${token}`, 3, async () => {
        u.other ??= await u.context.newPage();
        await u.other.goto(`/p/${token}`);
        await u.check(u.other);
      });
    }
  }
  if (u.other) {
    add('다른 탭의 종 누르기', 2, async () => {
      if ((await u.check(u.other!)).bellEnabled) await u.toggleBell(u.other!);
    });
    add('다른 탭에서 종 시각 지나기', 2, async () => void (await u.passBell(u.other!)));
    add('다른 탭 닫기', 1, async () => {
      await u.other!.close();
      u.other = null;
    });
  }

  if (s.kind === 'home' || (s.kind === 'shop' && !s.path.endsWith('none'))) {
    if (count < 4) {
      const twice = d.chance(0.3);
      add(`${station} 더하기${twice ? ' 빠르게 두 번' : ''}`, 10, () => u.add(station, twice));
    } else add('4명이면 더할 수 없음', 2, () => expect(u.page.getByRole('button', { name: '친구 한 명 더하기' })).toBeDisabled());
    if (count) {
      const index = d.int(count);
      add(`${index}번 사람 빼기`, 5, () => u.remove(index));
    } else if (s.kind === 'shop') add('예시 일행으로 보기', 5, () => u.example());
  }
  if (s.kind === 'home') {
    if (count) {
      add(`도보 ${steps}분`, 6, () => u.walk(steps));
      const open = ranking(u.party.members, u.party.walk, u.blanks).filter((r) => r.rank !== null);
      if (open.length) {
        const hub = d.pick(open).hub;
        add(`${hub} 고르기`, 7, () => u.toMake(hub));
      }
      if (open.length && count >= 2 && s.text.includes('통행첩 만들기')) add('1위로 만들러 가기', 7, () => u.toMake());
    }
    if (s.text.includes('서현역 친구 합류')) add('서현 합류 빠르게 두 번', 6, () => u.quickJoin());
    if (u.mode === 'demo') add('예시 처음부터', 1, () => u.resetDemo());
    if (u.mode === 'demo' && !u.offline) {
      add('대문의 가게 체험', 3, async () => {
        const before = u.qr.length;
        await u.go('/start');
        await tap(u.page.getByRole('link', { name: /테이블 QR 체험/ }));
        await u.page.waitForURL(/\/s\/konkuk-a/);
        await u.page.waitForTimeout(200);
        expect(u.qr.length, 'AC-25 체험은 QR로 세지 않는다').toBe(before);
      });
    }
  }
  if (s.kind === 'shop' && count && s.leave) add('이 자리로 만들러 가기', 10, () => u.toMake());
  if (s.kind === 'make' && s.people.length) {
    const me = d.pick(s.people).station;
    add(`나는 ${me}`, 8, () => u.choose(me));
    if (!s.shop) add(`만들기에서 도보 ${steps}분`, 4, () => u.walk(steps));
    const twice = d.chance(0.4);
    add(`통행첩 만들기${twice ? ' 빠르게 두 번' : ''}`, 16, async () => void (await u.create(twice)));
    const consent = u.page.getByRole('checkbox', { name: '서울시 막차 리포트에 보태기' });
    if (u.mode === 'normal') add('동의 누르기', 2, () => tap(consent, { force: true }));
  }
  // 만들기 화면의 안내와, 다른 화면에 뜨는 나중에 저장된 통행첩의 알림
  // 지금 연 통행첩의 알림은 화면이 열리고 0.03초 안에 사라지므로 누를 것으로 치지 않는다
  const link = s.savedLinks.find((path) => path !== s.path);
  if (link) {
    add('저장된 통행첩 보기', 12, async () => {
      await tap(u.page.locator(`a[href^="${link}"]`).filter({ hasText: '통행첩 보기' }).first());
      await u.page.waitForURL((url) => url.pathname === link);
    });
  }
  if (s.kind === 'pass' && s.people.length) {
    const pass = u.passes.get(s.path.split('/')[2]!)!;
    const me = d.pick(s.people).station;
    add(`나는 ${me}`, 4, () => u.choose(me));
    if (s.bellEnabled) add('종 누르기', 8, async () => void (await u.toggleBell()));
    const mine = s.people.find((p) => p.chosen)!;
    const now = passNow(s, pass);
    add('종 시각 지나기', 8, async () => {
      const rung = u.rings.some((r) => r.token === pass.token);
      const rings = await u.passBell();
      // 켜 둔 종이 처음으로 제 시각을 맞으면 꼭 한 번 울린다
      const due =
        s.bellOn && !rung && !u.other && !u.lateOn.has(s.path) && mine.leave === pass.groupLeaveMin &&
        (s.demoMin !== null || ['before', 'soon'].includes(bellOf(mine.leave, mine.last, pass.walkMin, now)));
      if (due && !u.webkit) expect(rings, '[5] 켜 둔 종은 한 번 울린다').toEqual({ sound: 1, vibrate: 1 });
    });
  }
  return moves;
}

function choose(moves: Move[], d: Dice): Move {
  let left = d.next() * moves.reduce((n, m) => n + m.weight, 0);
  return moves.find((m) => (left -= m.weight) < 0) ?? moves.at(-1)!;
}

test.afterAll(closeDb);

for (const { screen, seed } of RUNS) {
  test(`L3 ${screen} 시드 ${seed}`, async ({ browser }, info) => {
    const d = dice(seed);
    const mode = d.chance(0.6) ? 'demo' : 'normal';
    const blanks: Blank[] = d.chance(0.2)
      ? Array.from({ length: 1 + d.int(8) }, () => [d.pick(HUBS)[0], d.pick(STATIONS)[0]] as const)
      : [];
    const steps = 10 + d.int(21);
    const worker = !blanks.length && (screen !== 'iphone' || d.chance(0.5));
    const u = await User.start(browser, info, { mode, blanks, worker });
    u.log.push(`시드 ${seed}, ${screen}, ${mode}, 모르는 칸 ${blanks.map((b) => b.join('|')).join(' ') || '없음'}, 서비스 워커 ${worker ? '켬' : '끔'}, ${steps}번`);
    try {
      await u.go(`/?demo=${mode === 'demo' ? 1 : 0}`);
      let s = await u.check();
      // 통신을 끊는 행동은 서비스 워커가 화면을 맡은 뒤부터 뜻이 있다
      if (worker) await u.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
      for (let i = 1; i <= steps; i += 1) {
        const move = choose(movesOn(u, s, d), d);
        u.log.push(`${i}. ${move.name}`);
        await test.step(`${i}. ${move.name}`, async () => {
          await move.run();
          s = await u.check();
        });
      }
      await test.step('마무리: 저장 건수', () => u.settleSaves());
    } catch (error) {
      await u.saveEvidence(`l3-${seed}`, { error: String(error) });
      console.log(`시드 ${seed}\n${u.log.join('\n')}`);
      throw error;
    } finally {
      // 무엇을 몇 번 했는지 남긴다. 중요한 행동이 빠진 라운드를 알아볼 수 있다
      mkdirSync('out/e2e/moves', { recursive: true });
      writeFileSync(
        `out/e2e/moves/${seed}.json`,
        JSON.stringify({ seed, screen, log: u.log, passes: u.passes.size, saves: u.saves.size, rings: u.rings.length, returns: u.returns.length, late: u.late.size }),
      );
      await u.end();
    }
  });
}
