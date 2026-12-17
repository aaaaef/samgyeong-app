// S2 통행첩 만들기와 보낼 목록 (명세 S2, 7번)
import { expect, test, type Page } from '@playwright/test';
import { addMember, expectNoSideScroll, watchErrors } from '../../../tests/acceptance/helpers';
import { closeDb, count, expiryOf } from '../testing/db';
import { lookFirst, makePass, openMake, watchPosts } from '../testing/page';

test.afterAll(closeDb);

const THREE = ['daehwa', 'bupyeong', 'seohyeon'];
const PENDING = '아직 저장하지 못했어요. 연결되면 자동으로 보낼게요';
const keyOf = (s: { body: Record<string, unknown> }) => s.body.idempotencyKey as string;

test('AC-20 가입 없이 새 창에서 S1 → S2 → S3까지 간다', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?demo=1');
  await page.getByTestId('demo-add-seohyeon').click();
  await lookFirst(page);
  await page.getByRole('link', { name: '통행첩 만들기' }).click();
  await expect(page).toHaveURL(/\/make\?hub=konkuk$/);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  await expectNoSideScroll(page);
  await lookFirst(page);
  await makePass(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('건대입구에서 만나요');
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  await expect(page.getByTestId('group-last')).toHaveAttribute('data-min', '1408');
  await expect(page.getByTestId('leave-seohyeon')).toHaveAttribute('data-min', '1391');
  await expectNoSideScroll(page);
  expect(errors).toEqual([]);
});

test('AC-20 일반 모드에서도 S1 → S2 → S3까지 간다', async ({ page }) => {
  await page.goto('/?demo=0');
  for (const s of THREE) await addMember(page, s);
  await page.getByTestId('hub-row-gangnam').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('강남에서 만나요');
  await expect(page.getByTestId('save-notice')).toContainText('06:00에 만료돼요');
  await makePass(page);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1385');
  await expect(page.getByTestId('demo-bar')).toHaveCount(0);
});

test('AC-07 만들기를 빠르게 두 번 눌러도 통행첩은 1개다', async ({ page }) => {
  const sent = watchPosts(page);
  await page.route('**/api/passes', async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    await route.continue();
  });
  await openMake(page, { demo: true, members: THREE });
  // 화면이 다시 그려지기 전에 들어온 두 번째 누름까지 흉내 낸다
  await page.getByTestId('make-pass').evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await page.getByTestId('make-pass').click({ force: true, timeout: 1000 }).catch(() => {});
  await page.waitForURL(/\/p\//);
  expect(sent.map((s) => s.url)).toEqual(['/api/passes']);
  expect(await count('passes', keyOf(sent[0]!))).toBe(1);
});

test('AC-15 동의는 기본이 꺼짐이고, 끈 채로는 귀가 기록을 보내지 않는다', async ({ page }) => {
  const sent = watchPosts(page);
  await openMake(page, { demo: false, members: THREE });
  await expect(page.getByTestId('consent')).toBeEnabled();
  await expect(page.getByTestId('consent')).not.toBeChecked();
  await makePass(page);
  await page.waitForTimeout(500);
  expect(sent.map((s) => s.url)).toEqual(['/api/passes']);

  // 동의는 기억하지 않는다. 다음 통행첩에서도 다시 꺼져 있다
  await page.goto('/make?hub=konkuk');
  await expect(page.getByTestId('consent')).not.toBeChecked();
});

test('AC-16 귀가 기록은 통행첩과 다른 키로, 정해진 다섯 항목만 보낸다', async ({ page }) => {
  const sent = watchPosts(page);
  await openMake(page, { demo: false, members: THREE, query: 'hub=konkuk&shop=konkuk-a' });
  await page.getByTestId('person-seohyeon').click();
  await page.getByTestId('consent').check();
  const saved = page.waitForResponse('**/api/returns');
  const token = await makePass(page);
  expect((await saved).status()).toBe(204);

  const [pass, back] = [
    sent.find((s) => s.url === '/api/passes')!,
    sent.find((s) => s.url === '/api/returns')!,
  ];
  expect(sent).toHaveLength(2);
  expect(keyOf(back)).not.toBe(keyOf(pass));
  expect(back.body).toEqual({
    idempotencyKey: keyOf(back),
    serviceDate: pass.body.serviceDate,
    hub: 'konkuk',
    region: 'seongnam',
    leaveMin: 1390,
  });
  expect(JSON.stringify(back.body)).not.toContain(token);
  expect(await count('return_records', keyOf(back))).toBe(1);
});

test('AC-31 시연 중 귀가 기록은 전송하지 않는다', async ({ page }) => {
  const sent = watchPosts(page);
  await openMake(page, { demo: true, members: THREE });
  await expect(page.getByTestId('consent')).toBeDisabled();
  await expect(page.getByText('시연 중에는 귀가 기록을 보내지 않아요')).toBeVisible();
  await makePass(page);
  await page.waitForTimeout(500);
  expect(sent.map((s) => s.url)).toEqual(['/api/passes']);
  expect(sent[0]!.body).toMatchObject({ isDemo: true, serviceDate: '2026-12-18' });
});

test('가게에서 오면 도보가 고정되고, 맞지 않는 가게는 무시한다', async ({ page }) => {
  const sent = watchPosts(page);
  await openMake(page, { demo: true, members: THREE, query: 'hub=konkuk&shop=konkuk-b' });
  await expect(page.getByTestId('walk-value')).toHaveText('10분');
  await expect(page.getByTestId('walk-plus')).toHaveCount(0);
  await expect(page.getByTestId('pass-shop')).toHaveText('오늘의 자리 · 달빛식당 (시연용)');
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1383');
  for (const query of ['hub=konkuk&shop=nope', 'hub=hongdae&shop=konkuk-a']) {
    await page.goto(`/make?${query}`);
    await expect(page.getByTestId('walk-value')).toHaveText('5분');
    await expect(page.getByTestId('pass-shop')).toHaveCount(0);
  }
  await page.getByTestId('walk-plus').click();
  await expect(page.getByTestId('walk-value')).toHaveText('6분');
  await makePass(page);
  expect(sent[0]!.body).toMatchObject({ hub: 'hongdae', shopId: null, walkMin: 6 });
});

test("'나는 누구'의 기본은 가장 먼저 일어나는 사람이고, 고른 사람이 S3로 이어진다", async ({ page }) => {
  await openMake(page, { demo: true, members: ['seohyeon', 'bupyeong', 'daehwa'] });
  await expect(page.getByTestId('person-daehwa').getByRole('radio')).toBeChecked();
  await page.getByTestId('person-bupyeong').click();
  await makePass(page);
  await expect(page.getByTestId('person-bupyeong').getByRole('radio')).toBeChecked();
  await page.reload();
  await expect(page.getByTestId('person-bupyeong').getByRole('radio')).toBeChecked();
});

test('동네나 일행이 없거나 막차를 모르면 만들 수 없고 첫 화면으로 안내한다', async ({ page }) => {
  await page.goto('/make?demo=0');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('만날 동네를 먼저 골라 주세요');
  await page.goto('/make?hub=konkuk');
  await expect(page.getByRole('link', { name: '귀가역 고르기' })).toBeVisible();

  await page.route('**/data/timetable.v1.json', async (route) => {
    const table = await (await route.fetch()).json();
    table.last.konkuk.daehwa = null;
    await route.fulfill({ json: table });
  });
  await page.evaluate(() =>
    localStorage.setItem('samgyeong.party.v1', '{"members":["daehwa","seohyeon"],"walkMin":5}'),
  );
  await page.reload();
  await expect(page.getByText('대화는 막차 미확인')).toBeVisible();
  await expect(page.getByTestId('make-pass')).toHaveCount(0);
});

test('AC-18 통신이 끊겨도 같은 키로 다시 보내 하나만 저장하고 링크를 보여 준다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const sent = watchPosts(page);
  let down = true;
  await page.route('**/api/passes', (route) => (down ? route.abort() : route.continue()));
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toContainText(PENDING);
  await page.getByTestId('copy-text').click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text.replaceAll('\r\n', '\n')).toBe(
    '[삼경] 건대입구에서 만나요\n23:08 대화행 (막차 23:28)\n23:11 부평행 (막차 23:31)\n23:11 서현행 (막차 23:31)\n평일 지하철 막차 기준',
  );

  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await lookFirst(page);
  await page.getByTestId('saved-link').click();
  await page.waitForURL(/\/p\//);
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
  expect(new Set(sent.map(keyOf)).size).toBe(1);
  expect(sent.length).toBeGreaterThan(1);
  for (const s of sent) expect(s.body).toEqual(sent[0]!.body);
  expect(await count('passes', keyOf(sent[0]!))).toBe(1);
  // 열어 본 링크는 더 알리지 않는다
  await expect(page.getByTestId('outbox-notice')).toHaveCount(0);
});

test('AC-18 503이면 5초 뒤 다시 보낸다', async ({ page }) => {
  const sent = watchPosts(page);
  let left = 1;
  await page.route('**/api/passes', (route) =>
    left-- > 0
      ? route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: '' } } })
      : route.continue(),
  );
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'saved', { timeout: 9000 });
  expect(sent).toHaveLength(2);
  expect(keyOf(sent[1]!)).toBe(keyOf(sent[0]!));
  expect(await count('passes', keyOf(sent[0]!))).toBe(1);
});

test('AC-18 다시 보내기는 5초·15초·60초 뒤에 하고, 그 뒤로도 60초마다 같은 키로 보내 복구되면 하나만 저장한다', async ({ page }) => {
  const sent = watchPosts(page);
  let down = true;
  await page.clock.install();
  await page.route('**/api/passes', (route) =>
    down
      ? route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: '' } } })
      : route.continue(),
  );
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  for (const [seconds, total] of [[5, 2], [15, 3], [60, 4], [60, 5], [60, 6], [60, 7]] as const) {
    await page.clock.runFor((seconds - 1) * 1000);
    expect(sent).toHaveLength(total - 1);
    await page.clock.runFor(1500);
    await expect.poll(() => sent.length).toBe(total);
    await page.waitForTimeout(100);
  }
  await expect(page.getByTestId('make-status')).toContainText(PENDING);

  down = false;
  await page.clock.runFor(60_000);
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'saved');
  await page.clock.runFor(300_000); // 저장된 뒤에는 더 보내지 않는다
  expect(sent).toHaveLength(8);
  for (const s of sent) expect(s.body).toEqual(sent[0]!.body);
  expect(await count('passes', keyOf(sent[0]!))).toBe(1);
  await page.getByTestId('saved-link').click();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

test('AC-18 통신이 돌아오면 바로 보내고 간격을 처음부터 센다. 답을 기다리는 동안에는 또 보내지 않는다', async ({ page }) => {
  const sent = watchPosts(page);
  let answer = () => {};
  let hold = false;
  await page.clock.install();
  await page.route('**/api/passes', async (route) => {
    if (hold) await new Promise<void>((resolve) => (answer = resolve));
    await route.abort();
  });
  const online = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  for (const [seconds, total] of [[5, 2], [15, 3], [60, 4]] as const) {
    await page.clock.runFor(seconds * 1000);
    await expect.poll(() => sent.length).toBe(total);
    await page.waitForTimeout(100);
  }
  hold = true;
  await online();
  await expect.poll(() => sent.length).toBe(5);
  await online();
  await page.clock.runFor(8000); // 답을 기다리는 한도(10초) 안이다
  await page.waitForTimeout(100);
  expect(sent).toHaveLength(5);
  hold = false;
  answer();
  await page.waitForTimeout(100);
  await page.clock.runFor(5000);
  await expect.poll(() => sent.length).toBe(6);
});

test('AC-18 AC-29 기한이 지난 요청은 더 보내지 않고, 남은 요청은 60초 간격을 그대로 지킨다', async ({ page }) => {
  const sent = watchPosts(page);
  await page.clock.install();
  await page.route('**/api/passes', (route) =>
    route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: '' } } }),
  );
  await page.goto('/make?demo=1');
  // 앞의 것은 100초 뒤, 뒤의 것은 230초 뒤가 기한이다
  const [first, second] = await page.evaluate(() => {
    const items = [100, 230].map((left) => ({
      kind: 'pass',
      firstTriedAt: Date.now() - 24 * 3_600_000 + left * 1000,
      request: {
        idempotencyKey: crypto.randomUUID(),
        hub: 'konkuk',
        shopId: null,
        serviceDate: '2026-12-18',
        walkMin: 5,
        members: ['daehwa'],
        isDemo: true,
      },
    }));
    localStorage.setItem('samgyeong.outbox.v1', JSON.stringify({ items, saved: [], lost: false }));
    window.dispatchEvent(new Event('online'));
    return items.map((i) => i.request.idempotencyKey);
  });
  const times = (key: string | undefined) => sent.filter((s) => keyOf(s) === key).length;
  // 0초, 5초, 20초, 80초에 둘 다 보내고 140초, 200초에는 남은 것만 보낸다
  for (const [seconds, a, b] of [[0, 1, 1], [5, 2, 2], [15, 3, 3], [60, 4, 4], [60, 4, 5], [60, 4, 6]] as const) {
    if (seconds) {
      await page.clock.runFor((seconds - 2) * 1000);
      expect(times(second)).toBe(b - 1);
      await page.clock.runFor(2000);
    }
    await expect.poll(() => [times(first), times(second)]).toEqual([a, b]);
    await page.waitForTimeout(100);
  }
  await page.clock.runFor(600_000);
  expect([times(first), times(second)]).toEqual([4, 6]);
  await expect(page.getByText('저장하지 못한 통행첩이 있어요')).toBeVisible();
});

test('AC-18 저장된 뒤 응답만 잃어도, 앱을 다시 열면 처음 통행첩의 링크를 준다', async ({ page, context }) => {
  let savedToken = '';
  const sent = watchPosts(page);
  await page.route('**/api/passes', async (route) => {
    savedToken = (await (await route.fetch()).json()).pass.token;
    await route.abort();
  });
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  const expiry = await expiryOf(savedToken);
  await page.close();

  const again = await context.newPage();
  const resent = watchPosts(again);
  await again.goto('/?demo=1');
  const link = again.getByTestId('outbox-link');
  await expect(link).toHaveText('저장된 건대입구 통행첩 보기');
  await expect(link).toHaveAttribute('href', `/p/${savedToken}`);
  expect(resent[0]!.body).toEqual(sent[0]!.body);
  expect(await count('passes', keyOf(sent[0]!))).toBe(1);
  // AC-29 재전송은 만료를 늘리지 않는다
  expect(await expiryOf(savedToken)).toEqual(expiry);
});

test('400·409·422는 다시 보내지 않는다', async ({ page }) => {
  for (const status of [400, 409, 422]) {
    const sent = watchPosts(page);
    await page.route('**/api/passes', (route) =>
      route.fulfill({ status, json: { error: { code: 'invalid_input', message: '' } } }),
    );
    await openMake(page, { demo: true, members: THREE });
    await page.getByTestId('make-pass').click();
    await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'failed');
    await expect(page.getByTestId('copy-text')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(300);
    expect(sent).toHaveLength(1);
    expect(await page.evaluate(() => localStorage.getItem('samgyeong.outbox.v1'))).toBeNull();
    page.removeAllListeners('request');
    await page.unrouteAll();
  }
});

test('보내지 못한 귀가 기록도 같은 키로 다시 보내고 통행첩과 이을 값을 두지 않는다', async ({ page }) => {
  const sent = watchPosts(page);
  let down = true;
  await page.route('**/api/returns', (route) => (down ? route.abort() : route.continue()));
  await openMake(page, { demo: false, members: THREE });
  await page.getByTestId('consent').check();
  const token = await makePass(page);
  await expect(page.getByTestId('outbox-return')).toBeVisible();
  const raw = await page.evaluate(() => localStorage.getItem('samgyeong.outbox.v1'));
  // AC-16 기기에 남기는 것은 보낸 요청뿐이다. 시도한 시각처럼 통행첩과 맞춰 볼 값을 덧붙이지 않는다
  expect(JSON.parse(raw!)).toEqual({
    items: [{ kind: 'return', request: sent.find((s) => s.url === '/api/returns')!.body }],
    saved: [],
    lost: false,
  });
  expect(raw).not.toContain(token);
  expect(raw).not.toContain(keyOf(sent.find((s) => s.url === '/api/passes')!));
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByTestId('outbox-notice')).toHaveCount(0);
  const returns = sent.filter((s) => s.url === '/api/returns');
  expect(new Set(returns.map(keyOf)).size).toBe(1);
  expect(await count('return_records', keyOf(returns[0]!))).toBe(1);
});

test('AC-29 목록이 가득 차면 넣지 않고, 기한이 지난 요청은 실제 시각으로 보고 버린다', async ({ page }) => {
  const sent = watchPosts(page);
  await page.route('**/api/passes', (route) => route.abort());
  await page.goto('/about?demo=1');
  const fill = (hoursAgo: number) =>
    page.evaluate((ago) => {
      const items = Array.from({ length: 20 }, () => ({
        kind: 'pass',
        firstTriedAt: Date.now() - ago * 3_600_000,
        request: {
          idempotencyKey: crypto.randomUUID(),
          hub: 'konkuk',
          shopId: null,
          serviceDate: '2026-12-18',
          walkMin: 5,
          members: ['daehwa'],
          isDemo: true,
        },
      }));
      localStorage.setItem('samgyeong.outbox.v1', JSON.stringify({ items, saved: [], lost: false }));
      return items.map((i) => i.request.idempotencyKey);
    }, hoursAgo);
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('samgyeong.outbox.v1')!).items.length);

  await fill(23.9);
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('demo-jump-0001').click(); // 시연 시계는 기한에 영향을 주지 않는다
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'failed');
  await expect(page.getByTestId('make-status')).toContainText('가득 차서');
  expect(await stored()).toBe(20);

  await fill(24.1);
  sent.length = 0;
  await page.goto('/about');
  await expect(page.getByText('저장하지 못한 통행첩이 있어요')).toBeVisible();
  expect(await stored()).toBe(0);
  expect(sent).toEqual([]);
});

test('AC-16 귀가 기록을 처음 보낼 때도, 통행첩 화면에서 다시 보낼 때도 Referer가 없다', async ({ page }) => {
  const seen: { path: string; from: string; referer: string | undefined }[] = [];
  page.on('requestfinished', async (r) => {
    const from = new URL(page.url()).pathname;
    const { referer } = await r.allHeaders();
    seen.push({ path: new URL(r.url()).pathname, from, referer });
  });
  const posts = (path: string) => seen.filter((s) => s.path === path);
  let down = false;
  await page.route('**/api/returns', (route) => (down ? route.abort() : route.continue()));

  await openMake(page, { demo: false, members: THREE, query: 'hub=konkuk&shop=konkuk-a' });
  await page.getByTestId('consent').check();
  await makePass(page);
  await expect.poll(() => posts('/api/returns').length).toBe(1);

  down = true;
  await page.goto('/make?hub=konkuk&shop=konkuk-a');
  await page.getByTestId('consent').check();
  await makePass(page);
  await expect(page.getByTestId('outbox-return')).toBeVisible();
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => posts('/api/returns').length).toBe(2);
  expect(posts('/api/returns')[1]!.from).toMatch(/^\/p\//);

  // 이 방법으로 Referer가 보이는지 먼저 확인한다. 화면은 늘 no-referrer라 이 요청에서만 보내게 한다
  await page.evaluate(() => fetch('/api/report/seoul', { referrerPolicy: 'unsafe-url' }));
  await expect.poll(() => posts('/api/report/seoul').length).toBe(1);
  expect(posts('/api/report/seoul')[0]!.referer).toBeTruthy();
  for (const s of [...posts('/api/returns'), ...posts('/api/passes')]) {
    expect(s.referer).toBeUndefined();
  }
});

for (const how of ['열어도', '닫아도'] as const) {
  test(`기다리던 통행첩의 링크를 다른 탭에서 ${how} 이 탭에는 저장된 것으로 남는다`, async ({ page, context }) => {
    await page.route('**/api/passes', (route) => route.abort()); // 이 탭은 계속 보내지 못한다
    await openMake(page, { demo: true, members: THREE });
    await page.getByTestId('make-pass').click();
    const status = page.getByTestId('make-status');
    await expect(status).toHaveAttribute('data-state', 'pending');

    // 이 탭이 저장 소식을 받기 전에 다른 탭이 링크를 치우는 순서를 만든다
    await page.evaluate(() => {
      const hold = (e: Event) => e.stopImmediatePropagation();
      window.addEventListener('storage', hold, true);
      (window as unknown as { release(): void }).release = () => {
        window.removeEventListener('storage', hold, true);
        window.dispatchEvent(new StorageEvent('storage'));
      };
    });
    const other = await context.newPage();
    await other.goto('/?demo=1');
    const link = other.getByTestId('outbox-link');
    const href = (await link.getAttribute('href'))!;
    if (how === '열어도') await link.click();
    else await other.getByRole('button', { name: '닫기' }).click();
    await expect(link).toHaveCount(0);

    await page.evaluate(() => (window as unknown as { release(): void }).release());
    await expect(status).toHaveAttribute('data-state', 'saved');
    await expect(page.getByTestId('saved-link')).toHaveAttribute('href', href);
    await other.reload();
    await expect(other.getByTestId('outbox-notice')).toHaveCount(0);
  });
}

test('기다리던 통행첩이 거절되어 다시 만들어도 귀가 기록은 한 번만 보낸다', async ({ page }) => {
  const sent = watchPosts(page);
  const returns = () => sent.filter((s) => s.url === '/api/returns');
  let answer: 'down' | 'reject' | 'ok' = 'down';
  await page.route('**/api/passes', (route) => {
    if (answer === 'ok') return route.continue();
    if (answer === 'down') return route.abort();
    return route.fulfill({ status: 400, json: { error: { code: 'invalid_input', message: '' } } });
  });
  await openMake(page, { demo: false, members: THREE });
  await page.getByTestId('consent').check();
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  await expect.poll(() => returns().length).toBe(1);
  answer = 'reject';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'failed');

  answer = 'ok';
  await page.getByRole('button', { name: '다시 만들기' }).click();
  await expect(page.getByTestId('consent')).toBeDisabled();
  await expect(page.getByText('앞에서 보태기로 했어요')).toBeVisible();
  await makePass(page);
  await page.waitForTimeout(500);
  expect(returns()).toHaveLength(1);
});

test('목록이 가득 차 통행첩을 넣지 못하면, 다시 만들 때 귀가 기록을 한 번 보낸다', async ({ page }) => {
  const sent = watchPosts(page);
  const returns = () => sent.filter((s) => s.url === '/api/returns');
  let down = true;
  await page.route('**/api/passes', (route) => (down ? route.abort() : route.continue()));
  await openMake(page, { demo: false, members: THREE });
  await page.evaluate(() => {
    const request = { hub: 'konkuk', shopId: null, serviceDate: '2099-01-01', walkMin: 5, members: ['daehwa'], isDemo: false };
    const items = Array.from({ length: 20 }, () => ({
      kind: 'pass',
      firstTriedAt: Date.now(),
      request: { ...request, idempotencyKey: crypto.randomUUID() },
    }));
    localStorage.setItem('samgyeong.outbox.v1', JSON.stringify({ items, saved: [], lost: false }));
  });
  await page.getByTestId('consent').check();
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toContainText('가득 차서');
  await page.waitForTimeout(300);
  expect(returns()).toHaveLength(0);
  await page.evaluate(() => localStorage.removeItem('samgyeong.outbox.v1'));
  down = false;
  await page.getByRole('button', { name: '다시 만들기' }).click();
  await expect(page.getByTestId('consent')).toBeChecked();
  await makePass(page);
  await expect.poll(() => returns().length).toBe(1);
});

test('보내는 중에 다른 화면으로 나가면 끌고 오지 않고 저장된 링크를 알린다', async ({ page }) => {
  let answer: (() => void) | undefined;
  await page.route('**/api/passes', async (route) => {
    await new Promise<void>((r) => (answer = r));
    await route.continue();
  });
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('make-pass').click();
  await expect.poll(() => answer !== undefined).toBe(true);
  await page.getByRole('link', { name: '삼경' }).first().click();
  await expect(page.getByTestId('top-hub')).toBeVisible();
  answer!();
  await expect(page.getByTestId('outbox-link')).toHaveText('저장된 건대입구 통행첩 보기');
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).toBe('/');
  await page.getByTestId('outbox-link').click();
  await expect(page.getByTestId('group-leave')).toHaveAttribute('data-min', '1388');
});

/** 통행첩 만들기를 눌렀지만 바로 저장되지 않아 보낼 목록에 남은 상태까지 간다 */
async function makeLater(page: Page, station: string): Promise<{ recover(): Promise<void> }> {
  let down = true;
  await page.route('**/api/passes', (route) => (down ? route.abort() : route.continue()));
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId(`person-${station}`).click();
  await lookFirst(page);
  await page.getByTestId('make-pass').click();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'pending');
  return {
    async recover() {
      down = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    },
  };
}
const radio = (page: Page, station: string) =>
  page.getByTestId(`person-${station}`).getByRole('radio');

test("나중에 저장된 통행첩도 '통행첩 보기'로 열면 만들 때 고른 사람이고, 서버에는 보내지 않는다", async ({ page }) => {
  const sent = watchPosts(page);
  const { recover } = await makeLater(page, 'bupyeong');
  await recover();
  await lookFirst(page);
  await page.getByTestId('saved-link').click();
  await page.waitForURL(/\/p\//);
  await expect(radio(page, 'bupyeong')).toBeChecked();
  await page.reload();
  await expect(radio(page, 'bupyeong')).toBeChecked();

  expect(sent.length).toBeGreaterThan(1);
  for (const s of sent) {
    expect(Object.keys(s.body).sort()).toEqual(
      ['hub', 'idempotencyKey', 'isDemo', 'members', 'serviceDate', 'shopId', 'walkMin'],
    );
  }
});

test('나중에 저장된 통행첩을 다른 화면의 알림으로 열어도 만들 때 고른 사람이고, 다시 고르면 그 사람이 남는다', async ({ page }) => {
  // 다른 통행첩에 켜 둔 종은 그대로 있어야 한다
  const bell = { token: 'A'.repeat(22), station: 'daehwa', rung: false };
  await page.addInitScript((kept) => {
    if (localStorage.getItem('samgyeong.bell.v1') === null) {
      localStorage.setItem('samgyeong.bell.v1', JSON.stringify({ me: null, bell: kept }));
    }
  }, bell);
  const keptBell = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('samgyeong.bell.v1')!).bell);

  const { recover } = await makeLater(page, 'bupyeong');
  await recover();
  await expect(page.getByTestId('make-status')).toHaveAttribute('data-state', 'saved');
  await page.goto('/about');
  await page.getByTestId('outbox-link').click();
  await page.waitForURL(/\/p\//);
  const url = page.url();
  await expect(radio(page, 'bupyeong')).toBeChecked();
  await page.reload();
  await expect(radio(page, 'bupyeong')).toBeChecked();
  expect(await keptBell()).toEqual(bell);

  await page.getByTestId('person-seohyeon').click();
  await expect(radio(page, 'seohyeon')).toBeChecked();
  await page.reload();
  await expect(radio(page, 'seohyeon')).toBeChecked();
  expect(await keptBell()).toEqual(bell);

  // 그사이 다른 통행첩에서 나를 골라도 이 통행첩의 선택은 처음 것으로 돌아가지 않는다
  await page.goto('/make?hub=hongdae');
  await page.getByTestId('person-daehwa').click();
  await lookFirst(page);
  await makePass(page);
  await page.goto(url);
  await expect(radio(page, 'seohyeon')).toBeChecked();
});

test('다른 화면으로 간 뒤에 저장된 통행첩도 만들 때 고른 사람으로 열린다', async ({ page }) => {
  const { recover } = await makeLater(page, 'bupyeong');
  await page.goto('/about');
  await expect(page.getByTestId('outbox-pending')).toBeVisible();
  await recover();
  await page.getByTestId('outbox-link').click();
  await page.waitForURL(/\/p\//);
  await expect(radio(page, 'bupyeong')).toBeChecked();
});

test('보내는 중에 나간 통행첩도 만들 때 고른 사람으로 열리고, 보내는 동안에는 사람을 바꿀 수 없다', async ({ page }) => {
  let answer: (() => void) | undefined;
  await page.route('**/api/passes', async (route) => {
    await new Promise<void>((r) => (answer = r));
    await route.continue();
  });
  await openMake(page, { demo: true, members: THREE });
  await page.getByTestId('person-bupyeong').click();
  await lookFirst(page);
  await page.getByTestId('make-pass').click();
  await expect.poll(() => answer !== undefined).toBe(true);
  for (const s of THREE) await expect(radio(page, s)).toBeDisabled();
  await page.getByTestId('person-seohyeon').click({ force: true });
  await expect(radio(page, 'bupyeong')).toBeChecked();

  await page.getByRole('link', { name: '삼경' }).first().click();
  await expect(page.getByTestId('top-hub')).toBeVisible();
  answer!();
  await expect(page.getByTestId('outbox-link')).toBeVisible();
  await lookFirst(page);
  await page.getByTestId('outbox-link').click();
  await page.waitForURL(/\/p\//);
  await expect(radio(page, 'bupyeong')).toBeChecked();
});

test('고른 사람이 적히지 않은 옛 보낼 목록도 그대로 보내고 연다', async ({ page }) => {
  const sent = watchPosts(page);
  await page.goto('/about?demo=1');
  const key = await page.evaluate(() => {
    const request = {
      idempotencyKey: crypto.randomUUID(),
      hub: 'konkuk',
      shopId: null,
      serviceDate: '2026-12-18',
      walkMin: 5,
      members: ['seohyeon', 'daehwa'],
      isDemo: true,
    };
    const items = [{ kind: 'pass', firstTriedAt: Date.now(), request }];
    localStorage.setItem('samgyeong.outbox.v1', JSON.stringify({ items, saved: [], lost: false }));
    window.dispatchEvent(new Event('online'));
    return request.idempotencyKey;
  });
  await page.getByTestId('outbox-link').click();
  await page.waitForURL(/\/p\//);
  await expect(radio(page, 'daehwa')).toBeChecked();
  expect(sent.map(keyOf)).toEqual([key]);
});
