import { expect, type Page } from '@playwright/test';

/** 저장소에 일행을 넣고 S2를 연다 */
export async function openMake(
  page: Page,
  options: { demo: boolean; members: string[]; walkMin?: number; query?: string },
): Promise<void> {
  const { demo, members, walkMin = 5, query = 'hub=konkuk' } = options;
  await page.addInitScript(
    ([isDemo, party]) => {
      const area = isDemo ? sessionStorage : localStorage;
      const key = isDemo ? 'samgyeong.demo.party.v1' : 'samgyeong.party.v1';
      if (area.getItem(key) === null) area.setItem(key, party);
    },
    [demo, JSON.stringify({ members, walkMin })] as const,
  );
  await page.goto(`/make?${query}&demo=${demo ? 1 : 0}`);
  await expect(page.getByTestId('make-pass')).toBeEnabled();
}

/**
 * 바뀐 화면을 보고 누르는 사람처럼 잠깐 쉰다. 같은 자리에 새로 들어온 버튼을 0.5초 안에 누르면
 * 두 번 누르기로 보고 무시한다 (명세 6번)
 */
export const lookFirst = (page: Page): Promise<void> => page.waitForTimeout(600);

export async function makePass(page: Page): Promise<string> {
  await page.getByTestId('make-pass').click();
  await page.waitForURL(/\/p\/[\w-]{22}$/);
  return page.url().split('/p/')[1]!;
}

/** 종소리와 진동을 실제로 부른 횟수. 새로고침하거나 화면을 옮겨도 이어서 센다 */
export async function countRings(page: Page): Promise<{ sound: number; vibrate: number }> {
  const rings = { sound: 0, vibrate: 0 };
  await page.exposeFunction('countRing', (kind: 'sound' | 'vibrate') => {
    rings[kind] += 1;
  });
  await page.addInitScript(() => {
    const report = (window as unknown as { countRing(kind: string): void }).countRing;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      report('sound');
      return start.apply(this, args);
    };
    Navigator.prototype.vibrate = () => {
      report('vibrate');
      return true;
    };
  });
  return rings;
}

export interface Sent {
  url: string;
  body: Record<string, unknown>;
}
/** 저장 요청을 모은다. 화면을 열기 전에 부른다 */
export function watchPosts(page: Page): Sent[] {
  const sent: Sent[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST') {
      sent.push({ url: new URL(r.url()).pathname, body: r.postDataJSON() });
    }
  });
  return sent;
}
