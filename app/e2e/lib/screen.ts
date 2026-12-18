// 화면을 한 번에 읽는다. 시각은 정해진 표식과 보이는 글자로, 버튼은 글자와 역할로 찾는다.
import type { Page } from '@playwright/test';
import { readTimes, stationOf, type Hub, type Station } from './oracle';

export interface Person {
  station: Station;
  count: number;
  last: number;
  leave: number;
}
export interface Screen {
  path: string;
  /** 주소의 hub와 shop */
  hub: string | null;
  shop: string | null;
  kind: 'home' | 'make' | 'pass' | 'shop' | 'other';
  text: string;
  now: number; // 화면이 보는 실제 시각
  title: string;
  demoMin: number | null;
  demoText: string;
  /** S1·S4에서 고른 사람. 순서대로 */
  members: Station[];
  walk: number | null;
  leave: { min: number; text: string } | null;
  last: { min: number; text: string } | null;
  topHub: string | null;
  rows: { hub: Hub; rank: string; text: string; clickable: boolean }[];
  reason: string | null;
  /** S2·S3의 '나는 누구' */
  people: (Person & { chosen: boolean })[];
  /** S4의 사람별 줄 */
  seats: Person[];
  bellOn: boolean | null;
  bellEnabled: boolean;
  bellHeading: string | null;
  /** '통행첩 보기' 링크가 가리키는 주소 */
  savedLinks: string[];
  overflow: number;
}

export async function readScreen(page: Page): Promise<Screen> {
  const raw = await page.evaluate(() => {
    const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const all = (prefix: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid^="${prefix}"]`)];
    const text = (e: Element | null | undefined) => ((e as HTMLElement | null)?.innerText ?? '').replace(/\s+/g, ' ').trim();
    const time = (id: string) => {
      const e = byId(id);
      return e ? { min: Number(e.dataset.min), text: text(e) } : null;
    };
    const button = (name: string) => [...document.querySelectorAll('button')].some((b) => text(b) === name);
    const scroller = document.getElementById('phone-scroll');
    return {
      path: location.pathname,
      hub: new URLSearchParams(location.search).get('hub'),
      shop: new URLSearchParams(location.search).get('shop'),
      text: text(document.body),
      now: Date.now(),
      title: text(document.querySelector('h1')),
      demo: byId('demo-clock')?.dataset.min ?? null,
      demoText: text(byId('demo-clock') ?? byId('demo-bar')),
      members: all('member-').map(text),
      walk: text(byId('walk-value')),
      leave: time('group-leave'),
      last: time('group-last'),
      topHub: byId('top-hub')?.dataset.hub ?? null,
      rows: all('hub-row-').map((e) => {
        const link = e.closest('a[href], button') ?? e.querySelector('a[href], button');
        return {
          hub: e.dataset.testid!.slice('hub-row-'.length),
          rank: e.dataset.rank ?? '없음',
          text: text(e),
          clickable: link !== null && !(link as HTMLButtonElement).disabled && link.getAttribute('aria-disabled') !== 'true',
        };
      }),
      reason: byId('change-reason') ? text(byId('change-reason')) : null,
      people: [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')].map((r) => ({
        text: text(r.closest('label') ?? r.parentElement),
        chosen: r.checked,
      })),
      seats: [...document.querySelectorAll('li')].map(text).filter((t) => t.includes('−') && t.includes('막차')),
      bellOn: button('내 종 끄기') ? true : button('내 종 켜기') ? false : null,
      bellEnabled: [...document.querySelectorAll('button')].some((b) => /^내 종 (켜|끄)기$/.test(text(b)) && !b.disabled),
      bellHeading: [...document.querySelectorAll('h2')].map(text).find((t) => t.startsWith('내 종')) ?? null,
      savedLinks: [...document.querySelectorAll('a')].filter((a) => text(a).endsWith('통행첩 보기')).map((a) => a.pathname),
      overflow: Math.max(
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
        scroller ? scroller.scrollWidth - scroller.clientWidth : 0,
      ),
    };
  });
  const person = (text: string): Person => {
    const lastText = text.match(/막차\s*(?:다음 날\s*)?\d{2}:\d{2}/)?.[0] ?? '';
    const last = readTimes(lastText)[0]!;
    const leave = readTimes(text.replace(lastText, ' '))[0]!;
    return { station: stationOf(text), count: Number(text.match(/(\d)명/)?.[1] ?? 1), last, leave };
  };
  const kind =
    raw.path === '/' ? 'home' : raw.path === '/make' ? 'make' : raw.path.startsWith('/p/') ? 'pass'
      : raw.path.startsWith('/s/') ? 'shop' : 'other';
  return {
    ...raw,
    kind,
    demoMin: raw.demo === null ? null : Number(raw.demo),
    members: raw.members.map(stationOf),
    walk: raw.walk ? Number(raw.walk.match(/\d+/)?.[0]) : null,
    rows: raw.rows as Screen['rows'],
    people: raw.people.map((p) => ({ ...person(p.text), chosen: p.chosen })),
    seats: raw.seats.map(person),
  };
}
