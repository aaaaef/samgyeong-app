// 앱을 쓰는 사람 한 명. 누른 것과 그 결과로 있어야 할 상태를 함께 기억하고, 행동마다 검사한다.
import { expect, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { rows, savedPasses } from './db';
import {
  BUFFER, bellOf, clockText, DEMO_DATE, hubName, koreaTime, lastOf, minutesFrom, nearWeekday, ranking, SHOPS,
  stationName, type Blank, type Hub, type ShopId, type Station,
} from './oracle';
import { broken, checkRings, passNow, seenOn, type Expected, type Party, type PassData, type Ring } from './rules';
import { readScreen, type Screen } from './screen';
import { rested, tap, tapped } from './tap';

export const PENDING = '아직 저장하지 못했어요. 연결되면 자동으로 보낼게요';
export const EXAMPLE: Party = { members: ['daehwa', 'bupyeong'], walk: 5 };
const NETWORK = /Failed to load resource|Failed to fetch|Load failed|Cannot load|net::ERR_|internal error/i;
type Fail = null | '503' | '끊김' | '응답 유실';
type Mode = 'demo' | 'normal';

export interface Options {
  mode: Mode;
  blanks?: readonly Blank[];
  /** 일반 모드에서 화면 시계를 맞출 분. 기본 18:40 */
  startMin?: number;
  /** 서비스 워커. 시험용 막차표를 쓸 때는 끈다 */
  worker?: boolean;
}

export class User {
  readonly passes = new Map<string, PassData>();
  readonly rings: Ring[] = [];
  readonly log: string[] = [];
  /** 보낸 저장 요청. 키마다 처음 본문 */
  readonly saves = new Map<string, string>();
  readonly returns: Record<string, unknown>[] = [];
  readonly qr: { scanId: string; shopId: string }[] = [];
  readonly problems: string[] = [];
  private posts = 0;
  readonly date: string;
  page!: Page;
  other: Page | null = null;
  mode: Mode;
  fail: Fail = null;
  offline = false;
  /** 종 시각이 지난 뒤에 켠 적이 있는 통행첩. 울려야 한다고 기대하지 않는다 */
  readonly lateOn = new Set<string>();
  readonly toggled = new Set<string>();
  /** 통행첩마다 마지막으로 고른 '나는 누구' */
  private readonly who = new Map<string, Station>();
  /** 저장이 늦어져 나중에 링크가 생긴 통행첩. 만들 때 고른 사람이 남아야 한다 */
  readonly late = new Set<string>();
  /** 저장 요청의 키마다 만들 때 고른 사람 */
  private readonly made = new Map<string, Station>();
  private making: Station | null = null;
  /** 이 기기에서 마지막으로 사람을 고른 통행첩과 종을 켜 둔 통행첩 */
  private lastWho: string | null = null;
  private bell: string | null = null;
  private readonly parties: Record<Mode, Party | null> = { demo: null, normal: { members: [], walk: 5 } };
  private readonly histories: Record<Mode, Expected['history']> = { demo: [], normal: [] };
  private errors: string[] = [];
  private quietUntil = 0;

  private constructor(
    readonly context: BrowserContext,
    readonly base: string,
    readonly webkit: boolean,
    readonly blanks: readonly Blank[],
    readonly worker: boolean,
    mode: Mode,
  ) {
    this.mode = mode;
    this.date = mode === 'demo' ? DEMO_DATE : nearWeekday();
  }

  static async start(browser: Browser, info: TestInfo, options: Options): Promise<User> {
    const blanks = options.blanks ?? [];
    const worker = options.worker ?? !blanks.length;
    const context = await browser.newContext({ serviceWorkers: worker ? 'allow' : 'block' });
    const base = info.project.use.baseURL!;
    const u = new User(context, base, info.project.use.browserName === 'webkit', blanks, worker, options.mode);
    await context.clock.install(options.mode === 'demo' ? undefined : { time: koreaTime(u.date, options.startMin ?? 1120) });
    await u.listen();
    if (blanks.length) {
      const table = (await (await fetch(`${base}/data/timetable.v1.json`)).json()) as {
        last: Record<string, Record<string, unknown>>;
      };
      for (const [hub, station] of blanks) table.last[hub]![station] = null;
      await context.route('**/data/timetable.v1.json', (r) => r.fulfill({ json: table }));
    }
    u.page = await context.newPage();
    return u;
  }

  private async listen(): Promise<void> {
    const { context } = this;
    context.on('console', (m) => {
      if (m.type() === 'error') this.addError(m.text());
    });
    context.on('weberror', (e) => this.errors.push(`예외: ${e.error()}`));
    context.on('request', (r) => {
      if (r.method() !== 'POST') return;
      const path = new URL(r.url()).pathname;
      const body = r.postDataJSON() as Record<string, string>;
      if (path === '/api/passes') {
        this.posts += 1;
        const text = JSON.stringify(body);
        const first = this.saves.get(body.idempotencyKey!);
        if (first && first !== text) this.problems.push(`다시 보낸 내용이 바뀌었다: ${first} → ${text}`);
        this.saves.set(body.idempotencyKey!, first ?? text);
        if (!first && this.making) this.made.set(body.idempotencyKey!, this.making);
      }
      if (path === '/api/returns') this.returns.push(body);
      if (path === '/api/qr') this.qr.push(body as never);
    });
    await context.route('**/api/passes', async (route) => {
      if (this.fail === '503') {
        return route.fulfill({ status: 503, headers: { 'Retry-After': '5' }, json: { error: { code: 'unavailable', message: '' } } });
      }
      if (this.fail === '끊김') return route.abort();
      if (this.fail === '응답 유실') await route.fetch().catch(() => undefined); // 서버에는 저장된다
      return this.fail ? route.abort() : route.continue();
    });
    await context.exposeBinding('reportRing', (_, kind: Ring['kind'], path: string, now: number, demoNow: number | null) => {
      const token = path.split('/')[2] ?? path;
      const pass = this.passes.get(token);
      const at = pass?.isDemo ? demoNow : now;
      this.rings.push({
        kind, token, min: pass && at !== null ? minutesFrom(pass.serviceDate, at) : -1,
        station: this.bell === token ? this.who.get(token) : undefined,
      });
    });
    await context.addInitScript(() => {
      // 울린 바로 그때의 시각을 적는다. 시연 막대의 글자는 제 박자로 바뀌어 종보다 0.25초까지 늦다
      const report = (kind: string) => {
        const offset = sessionStorage.getItem('samgyeong.demo.offset.v1');
        (window as unknown as { reportRing(k: string, p: string, now: number, demo: number | null): void }).reportRing(
          kind, location.pathname, Date.now(), offset === null ? null : Date.now() + Number(offset),
        );
      };
      if (typeof AudioScheduledSourceNode !== 'undefined') {
        for (const type of [AudioBufferSourceNode, OscillatorNode]) {
          const start = type.prototype.start;
          type.prototype.start = function (...args: []) {
            report('sound');
            return start.apply(this, args);
          };
        }
      }
      // 진동을 지원하는 브라우저에서만 센다. 지원하지 않는 곳에 만들어 넣지 않는다
      if ('vibrate' in navigator) {
        Navigator.prototype.vibrate = () => {
          report('vibrate');
          return true;
        };
      }
    });
  }

  private addError(text: string): void {
    const ours = this.offline || this.fail !== null || Date.now() < this.quietUntil;
    // 일부러 끊은 동안 브라우저가 남기는 통신 실패 기록만 뺀다
    if (ours && NETWORK.test(text)) return;
    this.errors.push(text);
  }

  get party(): Party {
    return this.parties[this.mode] ?? { members: [], walk: 5 };
  }
  private setParty(change: Partial<Party>): void {
    this.parties[this.mode] = { ...this.party, ...change };
  }

  private expected(): Expected {
    return {
      party: this.party, blanks: this.blanks, history: this.histories[this.mode], passes: this.passes,
      rings: this.rings, errors: this.errors, offline: this.offline,
      // 바로 저장된 앞의 통행첩으로 돌아갔을 때는 누구를 보여 줄지 정해져 있지 않아 보지 않는다
      who: new Map([...this.who].filter(([t]) => this.late.has(t) || t === this.lastWho || t === this.bell)),
    };
  }

  /** 주소와 열린 통행첩으로 지금 모드를 정한다 */
  private async follow(page: Page): Promise<void> {
    const url = new URL(page.url());
    const demo = url.searchParams.get('demo');
    const token = url.pathname.match(/^\/p\/([\w-]{22})$/)?.[1];
    if (token) {
      const pass = await this.learn(token);
      if (pass && page === this.page) this.mode = pass.isDemo ? 'demo' : 'normal';
    } else if (demo && page === this.page) this.mode = demo === '1' ? 'demo' : 'normal';
    // 대문으로 처음 들어온 시연 탭은 빈 일행으로 시작한다 (명세 2.25)
    if (url.pathname === '/start' && this.mode === 'demo') this.parties.demo ??= { ...EXAMPLE, members: [] };
    if (url.pathname === '/' && this.mode === 'demo') this.parties.demo ??= EXAMPLE;
  }

  /** 화면을 거치지 않고 서버의 통행첩을 읽어 정답과 대조한다 */
  async learn(token: string): Promise<PassData | null> {
    if (!this.passes.has(token)) {
      const response = await fetch(`${this.base}/api/passes/${token}`);
      if (!response.ok) return null;
      const { pass } = (await response.json()) as { pass: PassData };
      for (const m of pass.members) {
        const last = lastOf(pass.hub, m.station)!;
        expect(m, `[4] 통행첩의 ${m.station}`).toEqual({ station: m.station, lastMin: last, leaveMin: last - pass.walkMin - BUFFER });
      }
      expect(pass.groupLeaveMin, '[1] 통행첩의 첫 종').toBe(Math.min(...pass.members.map((m) => m.leaveMin)));
      this.passes.set(token, pass);
      const [row] = await rows('select idempotency_key::text as key from passes where token = $1', [token]);
      const me = this.made.get(row?.key as string);
      if (me) {
        this.who.set(token, me);
        this.late.add(token); // 만들자마자 열렸으면 create가 지운다
      }
    }
    return this.passes.get(token)!;
  }

  async note(text: string): Promise<void> {
    this.log.push(text);
  }

  /** 지켜야 할 것 6개와 화면에 있어야 할 상태. 화면이 바뀌는 동안만 잠깐 기다린다 */
  async check(page = this.page): Promise<Screen> {
    const until = Date.now() + 5_000;
    let bad: string[] = [];
    for (;;) {
      try {
        await this.follow(page);
        const s = await readScreen(page);
        bad = [...broken(s, this.expected()), ...this.problems];
        if (page === this.page && s.kind !== 'pass' && s.kind !== 'other' && (s.demoMin !== null) !== (this.mode === 'demo')) {
          bad.push(`[4] 모드가 다르다. 기대 ${this.mode}`);
        }
        if (this.mode === 'demo' && this.returns.length) bad.push('시연 중에 귀가 기록을 보냈다');
        if (s.kind === 'pass' && s.bellOn && !this.toggled.has(s.path)) bad.push('[5] 켜지 않은 종이 켜져 있다');
        if (!bad.length) {
          if (s.kind === 'home' && s.members.length) this.histories[this.mode].push(seenOn(s));
          return s;
        }
      } catch (error) {
        if (!/navigation|context was destroyed|귀가역을 읽지/.test(String(error))) throw error;
        bad = [`[6] 화면을 읽지 못했다: ${error}`];
      }
      if (Date.now() > until) throw new Error(`지켜야 할 것을 어겼다\n${[...new Set(bad)].join('\n')}\n순서:\n${this.log.join('\n')}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  // ── 화면 옮기기 ──
  async go(path: string): Promise<void> {
    await this.page.goto(path);
  }
  async home(): Promise<void> {
    const link = this.page.getByRole('link', { name: /삼경|첫 화면/ }).first();
    if (await link.isVisible()) {
      await tap(link);
      await this.page.waitForURL((u) => u.pathname === '/');
    } else await this.go('/');
  }
  async back(): Promise<void> {
    await this.page.goBack().catch(async (error: Error) => {
      // Windows의 WebKit은 연달아 뒤로 갈 때 화면은 제대로 옮겨 놓고 '취소됐다'고 답할 때가 있다.
      // 빈 화면으로 끝나는 일은 없었다(120번 중 4번). 옮겨 간 화면은 바로 다음 check가 그대로 검사한다
      if (!this.webkit || !/cancell?ed/i.test(error.message)) throw error;
      this.log.push('  WebKit이 뒤로 가기를 취소됐다고 답함');
      await this.page.waitForTimeout(500);
      await this.page.waitForLoadState('load');
    });
    if (this.page.url() === 'about:blank') await this.go('/');
  }

  /** 앞의 누름과는 띄우고, 그 자리를 빠르게 두 번 누른다 */
  private async twice(target: Locator): Promise<void> {
    await rested(this.page);
    await target.dblclick({ delay: 5 }).catch(() => undefined);
    tapped(this.page);
  }

  // ── S1·S4에서 일행 ──
  async add(station: Station, twice = false): Promise<void> {
    await tap(this.page.getByRole('button', { name: /^(친구 한 명 더하기|귀가역 고르기|우리 모임 장소 찾기)$/ }));
    const option = this.page.getByTestId(`station-option-${station}`);
    if (twice) await this.twice(option);
    else await tap(option);
    // 고르면 창이 닫히므로 두 번 눌러도 한 명이다. 두 번째 누름이 그 아래의 더하기 버튼에 닿으면 창이 다시 열린다
    const close = this.page.getByRole('dialog').getByRole('button', { name: '닫기' });
    if (twice && (await close.isVisible())) await tap(close);
    this.setParty({ members: [...this.party.members, station] });
  }
  async remove(index: number): Promise<void> {
    await tap(this.page.getByTestId(`remove-member-${index}`));
    this.setParty({ members: this.party.members.filter((_, i) => i !== index) });
  }
  async walk(by: number): Promise<void> {
    const button = this.page.getByRole('button', { name: by > 0 ? '1분 늘리기' : '1분 줄이기' });
    // 같은 버튼을 이어 누르는 것은 사람도 빠르게 한다. 앞의 다른 누름과만 띄운다
    await rested(this.page);
    for (let i = 0; i < Math.abs(by); i += 1) {
      if (await button.isEnabled()) await button.click();
    }
    tapped(this.page);
    this.setParty({ walk: Math.min(30, Math.max(0, this.party.walk + by)) });
  }
  async quickJoin(): Promise<void> {
    await this.twice(this.page.getByRole('button', { name: '서현역 친구 합류' }));
    this.setParty({ members: [...this.party.members, 'seohyeon'] }); // 부평, 대화 순서로 더한 두 명에게도 보인다
  }
  /** 가게 화면의 '예시 일행으로 보기'. S1의 '예시로 보기'는 명세 2.25에서 없어졌다 */
  async example(): Promise<void> {
    await tap(this.page.getByRole('button', { name: '예시 일행으로 보기' }));
    this.setParty({ members: [...EXAMPLE.members, 'seohyeon'] });
  }
  async resetDemo(): Promise<void> {
    await tap(this.page.getByRole('button', { name: '예시 처음부터' }));
    this.parties.demo = EXAMPLE;
  }

  // ── 통행첩 ──
  async toMake(hub?: Hub): Promise<void> {
    if (hub) await tap(this.page.getByTestId(`hub-row-${hub}`).getByRole('link').or(this.page.locator(`a[data-testid="hub-row-${hub}"]`)).first());
    else await tap(this.page.getByRole('link', { name: '통행첩 만들기' }).or(this.page.getByRole('button', { name: '통행첩 만들기' })).first());
    await this.page.waitForURL(/\/make\?/);
  }
  /** 만들기를 누른다. 저장됐으면 토큰, 보낼 목록에 남았으면 null */
  async create(twice = false): Promise<string | null> {
    const before = this.saves.size;
    const party = this.party;
    const query = new URL(this.page.url()).searchParams;
    const button = this.page.getByRole('button', { name: '통행첩 만들기' });
    await expect(button).toBeEnabled();
    this.making = (await readScreen(this.page)).people.find((p) => p.chosen)!.station;
    if (twice) await this.twice(button);
    else await tap(button);
    const saved = this.page.waitForURL(/\/p\/[\w-]{22}$/).then(() => true);
    const waiting = this.page.getByRole('button', { name: '글로 복사하기' }).waitFor().then(() => false);
    saved.catch(() => undefined);
    waiting.catch(() => undefined);
    const ok = await Promise.race([saved, waiting]);
    expect(this.saves.size - before, 'AC-07 한 번 만들 때 키는 하나').toBeLessThanOrEqual(1);
    if (!ok) return null;
    const token = this.page.url().split('/p/')[1]!;
    const pass = (await this.learn(token))!;
    this.late.delete(token);
    this.who.set(token, this.making);
    this.lastWho = token;
    const shop = query.get('shop') as ShopId | null;
    expect({ ...pass, members: pass.members.map((m) => m.station).sort() }, '[4] 저장된 통행첩').toMatchObject({
      hub: query.get('hub'), shopId: shop, serviceDate: this.date, walkMin: shop ? SHOPS[shop].walk : party.walk,
      bufferMin: BUFFER, members: [...party.members].sort(), isDemo: this.mode === 'demo',
    });
    return token;
  }
  async choose(station: Station, page = this.page): Promise<void> {
    // 누르는 곳은 동그라미가 아니라 이름이 적힌 줄 전체다
    const name = new RegExp(`^${stationName(station)}행`);
    const before = await readScreen(page);
    await tap(page.locator('label').filter({ has: page.getByRole('radio', { name }) }));
    await expect(page.getByRole('radio', { name })).toBeChecked();
    // 이미 고른 사람을 다시 누르는 것은 새로 고른 것이 아니다
    if (before.kind !== 'pass' || before.people.find((p) => p.chosen)?.station === station) return;
    const token = before.path.split('/')[2]!;
    this.who.set(token, station);
    this.lastWho = token;
    // 켜 둔 종은 고른 사람을 따라가고, 그 사람의 시각이 지났으면 꺼진다
    if (this.bell === token && !(await readScreen(page)).bellOn) this.bell = null;
  }
  async toggleBell(page = this.page): Promise<boolean> {
    const s = await readScreen(page);
    const turnOn = s.bellOn === false;
    await tap(page.getByRole('button', { name: turnOn ? '내 종 켜기' : '내 종 끄기' }));
    this.toggled.add(s.path);
    await expect.poll(async () => (await readScreen(page)).bellOn).toBe(turnOn);
    if (turnOn) await expect(page.getByText(/화면이 꺼지거나 닫히면 제때 울리지 않아요/)).toBeVisible();
    const pass = this.passes.get(s.path.split('/')[2]!)!;
    const me = s.people.find((p) => p.chosen)!;
    this.bell = turnOn ? pass.token : null;
    if (turnOn) {
      this.who.set(pass.token, me.station);
      this.lastWho = pass.token;
    }
    if (turnOn && ['now', 'late'].includes(bellOf(me.leave, me.last, pass.walkMin, passNow(s, pass)))) this.lateOn.add(s.path);
    return turnOn;
  }
  /** 첫 종 5초 전으로 옮기고 종 시각이 지날 때까지 본다. 울린 횟수를 준다 */
  async passBell(page = this.page): Promise<{ sound: number; vibrate: number }> {
    const token = page.url().split('/p/')[1]!;
    const pass = this.passes.get(token)!;
    const count = () => ({
      sound: this.rings.filter((r) => r.token === token && r.kind === 'sound').length,
      vibrate: this.rings.filter((r) => r.token === token && r.kind === 'vibrate').length,
    });
    const s = await readScreen(page);
    if (s.demoMin !== null) await tap(page.getByRole('button', { name: '첫 종 5초 전' }));
    else {
      const left = koreaTime(pass.serviceDate, pass.groupLeaveMin, -5).getTime() - s.now;
      if (left > 0) await this.context.clock.fastForward(left);
    }
    const first = pass.members.reduce((a, b) => (b.leaveMin < a.leaveMin ? b : a));
    await expect.poll(async () => passNow(await readScreen(page), pass), { timeout: 12_000 }).toBeGreaterThanOrEqual(first.leaveMin);
    await page.waitForTimeout(700);
    return count();
  }
  /** 시간 건너뛰기. 시연은 화면의 버튼, 일반은 기기 시계 */
  async jump(to: '18:40' | '22:31' | '다음 날 00:01'): Promise<void> {
    if (this.mode === 'demo') {
      await tap(this.page.getByRole('button', { name: to, exact: true }));
      return;
    }
    const min = { '18:40': 1120, '22:31': 1351, '다음 날 00:01': 1441 }[to];
    const left = koreaTime(this.date, min).getTime() - (await this.page.evaluate(() => Date.now()));
    if (left > 0) await this.context.clock.fastForward(left);
  }

  // ── 통신 ──
  async setOffline(offline: boolean): Promise<void> {
    if (!offline) this.quietUntil = Date.now() + 3_000;
    this.offline = offline;
    await this.context.setOffline(offline);
  }
  setFail(fail: Fail): void {
    if (!fail && this.fail) this.quietUntil = Date.now() + 3_000;
    this.fail = fail;
  }
  /** 60초마다 다시 보내는 때를 지나가게 한다 */
  async minute(): Promise<void> {
    await this.context.clock.fastForward(61_000);
  }
  async setHidden(hidden: boolean): Promise<void> {
    await this.page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    }, hidden);
  }

  /** 통신을 되돌리고, 누른 만들기마다 DB에 정확히 한 줄인지 센다 */
  async settleSaves(): Promise<void> {
    this.setFail(null);
    if (this.offline) await this.setOffline(false);
    // 통신이 없을 때의 안내 화면에는 앱이 없다. 통신이 돌아오면 앱을 다시 열어야 보낸다
    if (await this.page.getByRole('link', { name: '다시 시도하기' }).isVisible()) await this.go('/');
    const keys = [...this.saves.keys()];
    const once = Object.fromEntries(keys.map((k) => [k, 1]));
    for (let i = 0; i < 4; i += 1) {
      if (JSON.stringify(await savedPasses(keys)) === JSON.stringify(once)) break;
      await this.minute();
      await this.page.waitForTimeout(300);
    }
    expect(await savedPasses(keys), 'AC-07 AC-18 키마다 한 줄').toEqual(once);
    // 응답만 잃은 요청은 한 번 더 보내 저장을 확인한다. 확인한 뒤에는 더 보내지 않는다
    for (let i = 0; i < 3; i += 1) {
      await this.minute();
      await this.page.waitForTimeout(300);
    }
    const posts = this.posts;
    await this.minute();
    await this.page.waitForTimeout(300);
    expect(this.posts, '저장된 뒤에도 또 보낸다').toBe(posts);
    expect(checkRings(this.rings, this.passes)).toEqual([]);
  }

  bestHub(): Hub | null {
    const top = this.party.members.length ? ranking(this.party.members, this.party.walk, this.blanks)[0]! : null;
    return top?.rank ? top.hub : null;
  }

  async saveEvidence(name: string, extra: object = {}): Promise<void> {
    mkdirSync('out/e2e', { recursive: true });
    await this.page.screenshot({ path: `out/e2e/${name}.png`, fullPage: true }).catch(() => undefined);
    const screen = await readScreen(this.page).catch((e) => String(e));
    writeFileSync(
      `out/e2e/${name}.json`,
      JSON.stringify({ ...extra, url: this.page.url(), log: this.log, errors: this.errors, rings: this.rings, screen }, null, 2),
    );
  }
  async end(): Promise<void> {
    await this.context.close();
  }
}

/** 사람이 읽는 시각으로 큰 시각을 확인한다 */
export async function expectLeave(page: Page, min: number): Promise<void> {
  await expect(page.getByText(clockText(min), { exact: true }).first()).toBeVisible();
}
export const titleOf = (hub: Hub) => `${hubName(hub)}에서 만나요`;
