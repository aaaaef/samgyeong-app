// 빠르게 두 번 눌러도 처음 누른 것만 된다 (명세 6번 '두 번 누르기')
import { expect, test, type Locator, type Page } from '@playwright/test';

interface Tap {
  /** 처음 누름부터 잰 시각 */
  at: number;
  x?: number;
  y?: number;
}

/**
 * 누를 때마다 같은 자리의 버튼이 바뀌는 화면을 얹고, 정한 시각과 자리에서 누른다.
 * 실제로 기다리면 경계를 잴 수 없어 사건의 시각을 정해 넣는다. 눌린 것의 이름을 차례로 준다.
 */
async function tapOn(page: Page, html: string, taps: Tap[]): Promise<string[]> {
  await page.goto('/about?demo=1');
  await expect(page.getByTestId('demo-bar')).toBeVisible(); // 화면 코드가 움직이기 시작했다
  return page.evaluate(
    ([markup, list]) => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#fff';
      box.innerHTML = markup;
      document.body.append(box);
      const pressed: string[] = [];
      box.addEventListener('click', (e) => {
        const hit = (e.target as Element).closest<HTMLElement>('a, button, input');
        if (!hit) return;
        e.preventDefault();
        pressed.push(hit.getAttribute('aria-label') ?? hit.id);
        if (hit.dataset.next) hit.outerHTML = box.querySelector<HTMLTemplateElement>(hit.dataset.next)!.innerHTML;
        if (hit.dataset.rename) hit.setAttribute('aria-label', hit.dataset.rename);
      });
      for (const { at, x = 100, y = 100 } of list) {
        const e = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y });
        Object.defineProperty(e, 'timeStamp', { value: 1_000_000 + at });
        document.elementFromPoint(x, y)!.dispatchEvent(e);
      }
      box.remove();
      return pressed;
    },
    [html, taps] as const,
  );
}

const BIG = 'style="position:absolute;inset:0;display:block"';
/** 누르면 같은 자리가 '다음' 링크로 바뀌는 버튼 */
const SWAP = `<button id="처음" data-next="template" ${BIG}></button><template><a id="다음" href="#" ${BIG}></a></template>`;

test('두 번 누르기: 0.5초 안에 같은 자리에 새로 들어온 링크는 눌리지 않는다', async ({ page }) => {
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 60 }])).toEqual(['처음']);
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 499 }])).toEqual(['처음']);
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 500 }])).toEqual(['처음', '다음']);
});

test('두 번 누르기: 30px 안만 같은 자리로 본다', async ({ page }) => {
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 100, x: 118, y: 124 }])).toEqual(['처음']);
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 100, x: 131 }])).toEqual(['처음', '다음']);
});

test('두 번 누르기: 같은 요소라도 이름이 바뀌었으면 막는다', async ({ page }) => {
  const rename = `<button aria-label="켜기" data-rename="끄기" ${BIG}></button>`;
  expect(await tapOn(page, rename, [{ at: 0 }, { at: 200 }])).toEqual(['켜기']);
  expect(await tapOn(page, rename, [{ at: 0 }, { at: 600 }])).toEqual(['켜기', '끄기']);
});

test('두 번 누르기: 같은 버튼을 이어 누르는 것은 모두 먹힌다', async ({ page }) => {
  const plus = `<button id="더하기" ${BIG}></button>`;
  const taps = Array.from({ length: 8 }, (_, i) => ({ at: i * 60 }));
  expect(await tapOn(page, plus, taps)).toEqual(Array(8).fill('더하기'));
});

test('두 번 누르기: 세 번 이어 눌러도 다른 버튼은 눌리지 않고, 처음 누른 뒤 1.5초가 지나면 다시 받는다', async ({ page }) => {
  // 세 번째는 처음에서 0.5초가 넘었지만 두 번째에서 이어 누른 것이다
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 300 }, { at: 600 }])).toEqual(['처음']);
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 499 }, { at: 998 }])).toEqual(['처음']);
  // 무시한 뒤 잠깐 쉬면 바로 받는다
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 300 }, { at: 800 }])).toEqual(['처음', '다음']);
  // 쉬지 않고 두드려도 계속 막혀 있지 않다
  const taps = [0, 400, 800, 1200, 1600].map((at) => ({ at }));
  expect(await tapOn(page, SWAP, taps)).toEqual(['처음', '다음']);
});

test('두 번 누르기: 빈 곳에 한 번 닿은 뒤에도 이어 누른 것으로 본다', async ({ page }) => {
  // 두 번째 누름은 버튼이 없는 자리(왼쪽 100px 밖)에 닿는다
  const html = `<button id="처음" data-next="template" ${BIG}></button><template><a id="다음" href="#" style="position:absolute;inset:0 0 0 110px;display:block"></a></template>`;
  expect(await tapOn(page, html, [{ at: 0, x: 112 }, { at: 200, x: 105 }, { at: 400, x: 112 }])).toEqual(['처음']);
});

test('두 번 누르기: 새로 들어온 이름표와 입력칸도 막고, 이름표를 한 번 누르면 그대로 먹힌다', async ({ page }) => {
  const label = `<label ${BIG}><input type="checkbox" id="동의" style="position:absolute;top:400px">동의</label>`;
  const swap = `<button id="처음" data-next="template" ${BIG}></button><template>${label}</template>`;
  expect(await tapOn(page, swap, [{ at: 0 }, { at: 200 }])).toEqual(['처음']);
  expect(await tapOn(page, label, [{ at: 0 }])).toEqual(['동의']);
});

test('두 번 누르기: 키보드와 보조 기술의 누름은 막지 않는다', async ({ page }) => {
  expect(await tapOn(page, SWAP, [{ at: 0 }, { at: 100, x: 0, y: 0 }])).toEqual(['처음', '다음']);

  // 실제 키보드. 같은 자리의 버튼이 바뀌어도 이어 누른 것이 모두 먹힌다
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<button id="k1">하나</button>');
    const pressed: string[] = [];
    (window as unknown as { pressed: string[] }).pressed = pressed;
    const one = document.getElementById('k1')!;
    one.onclick = () => {
      pressed.push('하나');
      one.outerHTML = '<button id="k2">둘</button>';
      const two = document.getElementById('k2')!;
      two.onclick = () => pressed.push('둘');
      two.focus();
    };
    one.focus();
  });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => (window as unknown as { pressed: string[] }).pressed)).toEqual(['하나', '둘']);
});

/* ---- 실제 화면에서 손가락으로 ---- */

async function party(page: Page, members: string[]): Promise<void> {
  await page.addInitScript((value) => {
    if (!sessionStorage.getItem('samgyeong.demo.party.v1')) sessionStorage.setItem('samgyeong.demo.party.v1', value);
  }, JSON.stringify({ members, walkMin: 5 }));
}
const members = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('samgyeong.demo.party.v1')!).members as string[]);

async function tapTimes(page: Page, target: Locator, times: number, gap: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  for (let i = 0; i < times; i++) {
    if (i > 0) await page.waitForTimeout(gap);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  }
}

for (const [where, path] of [['S1', '/?demo=1'], ['S4', '/s/konkuk-a?demo=1&entry=preview']] as const) {
  test(`두 번 누르기: ${where}에서 같은 역이 두 명이어도 빼기를 두 번 누르면 한 명만 빠진다`, async ({ page }) => {
    await party(page, ['suwon', 'suwon', 'seohyeon']);
    for (const [index, left] of [[0, ['suwon', 'seohyeon']], [1, ['suwon', 'seohyeon']], [2, ['suwon', 'suwon']]] as const) {
      await page.goto(path);
      await page.evaluate(() =>
        sessionStorage.setItem('samgyeong.demo.party.v1', '{"members":["suwon","suwon","seohyeon"],"walkMin":5}'));
      await page.reload();
      await expect(page.getByTestId('member-2')).toBeVisible();
      await tapTimes(page, page.getByTestId(`remove-member-${index}`), 2, 120);
      await page.waitForTimeout(300);
      expect(await members(page), `${index + 1}번째`).toEqual(left);
    }
  });

  test(`두 번 누르기: ${where}의 통행첩 만들기를 세 번 눌러도 저장하지 않고 만들기 화면에 머문다`, async ({ page }) => {
    const saves: string[] = [];
    page.on('request', (r) => r.method() === 'POST' && saves.push(new URL(r.url()).pathname));
    await party(page, ['daehwa', 'bupyeong', 'seohyeon']);
    await page.goto(path);
    const make = page.getByRole('link', { name: '통행첩 만들기' });
    await expect(make).toBeVisible();
    await page.waitForLoadState('networkidle');
    await tapTimes(page, make, 3, 200);
    await page.waitForTimeout(700);
    expect(new URL(page.url()).pathname).toBe('/make');
    expect(saves).toEqual([]);
    // 화면을 보고 누르면 바로 된다
    await page.getByTestId('make-pass').click();
    await page.waitForURL(/\/p\//);
  });
}

test('두 번 누르기: 도보 −와 +는 이어서, 번갈아 빠르게 눌러도 모두 먹힌다', async ({ page }) => {
  await party(page, ['daehwa', 'bupyeong']);
  await page.goto('/?demo=1');
  await tapTimes(page, page.getByTestId('walk-plus'), 4, 60);
  await expect(page.getByTestId('walk-value')).toHaveText('9분');
  const centre = async (id: string) => {
    const b = (await page.getByTestId(id).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  const [minus, plus] = [await centre('walk-minus'), await centre('walk-plus')];
  for (const at of [minus, plus, minus, minus]) {
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(60);
  }
  await expect(page.getByTestId('walk-value')).toHaveText('7분');
});
