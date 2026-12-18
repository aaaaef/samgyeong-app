// 알림 종 (명세 B1-1, F13).
// 서버에 알림 설정이 없을 때의 검사는 늘 돈다. 설정이 있을 때의 검사는 VAPID_PUBLIC_KEY,
// VAPID_PRIVATE_KEY, CRON_SECRET을 넣고 띄운 서버의 주소를 PUSH_BASE_URL로 줄 때만 돈다.
//   예: PUSH_BASE_URL=http://localhost:3002 PORT=3003 npm run test:acceptance -- bellPush.spec.ts
// 알림 서비스로 실제 알림을 보내지는 않는다. 구독은 가짜로 바꾸고 화면이 보내는 요청을 본다.
import { expect, test, type Page, type Request } from '@playwright/test';
import { watchErrors } from '../../../tests/acceptance/helpers';
import { closeDb, insertPass } from '../testing/db';

test.afterAll(closeDb);

const PUSH_BASE_URL = process.env.PUSH_BASE_URL;
const note = (page: Page) => page.getByTestId('bell-push-note');
const toggle = (page: Page) => page.getByTestId('bell-toggle');

interface Call {
  method: string;
  body: Record<string, unknown>;
}
function watchPush(page: Page): Call[] {
  const calls: Call[] = [];
  page.on('request', (r: Request) => {
    if (!new URL(r.url()).pathname.startsWith('/api/bell-push')) return;
    calls.push({ method: r.method(), body: (r.postDataJSON() ?? {}) as Record<string, unknown> });
  });
  return calls;
}

/** 창 없는 Chromium은 권한을 줘도 알림 허락을 늘 denied로 알린다. 화면이 읽는 값을 바꾼다 */
async function setPermission(page: Page, permission: NotificationPermission): Promise<void> {
  await page.addInitScript((p) => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => p });
  }, permission);
}

/** 알림 서비스에 가지 않는 가짜 구독. 주소는 서버의 허용 목록에 드는 모양이다 */
async function fakeSubscription(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // 실제 구독처럼 새로고침해도 같은 주소로 남는다
    const name = (sessionStorage.specPush ??= Math.random().toString(36).slice(2)) as string;
    const endpoint = `https://fcm.googleapis.com/fcm/send/spec-${name}`;
    const b64 = (n: number, fill: number) =>
      btoa(String.fromCharCode(...new Array<number>(n).fill(fill)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    const keys = { p256dh: b64(65, 4), auth: b64(16, 7) };
    const made = (applicationServerKey: ArrayBuffer | null) => ({
      endpoint,
      options: { applicationServerKey },
      toJSON: () => ({ endpoint, expirationTime: null, keys }),
      unsubscribe: async () => true,
    });
    let held: unknown = sessionStorage.specPushHeld ? made(null) : null;
    PushManager.prototype.getSubscription = async () => held as PushSubscription | null;
    PushManager.prototype.subscribe = async (options) => {
      (window as unknown as { subscribedInGesture: boolean }).subscribedInGesture =
        navigator.userActivation.isActive;
      held = made((options?.applicationServerKey as Uint8Array).buffer as ArrayBuffer);
      sessionStorage.specPushHeld = '1';
      return held as PushSubscription;
    };
  });
}

test.describe('서버에 알림 설정이 없을 때', () => {
  test.use({ permissions: ['notifications'] });

  test('B1-1 지금까지와 똑같이 보이고 알림과 관련된 요청을 보내지 않는다', async ({ page }) => {
    const errors = watchErrors(page);
    const calls = watchPush(page);
    await page.goto(`/p/${await insertPass()}`);
    await expect(note(page)).toHaveCount(0);
    await toggle(page).click();
    await expect(note(page)).toHaveAttribute('data-push', 'off');
    await expect(note(page)).toHaveText('종을 켰어요. 화면이 꺼지거나 닫히면 제때 울리지 않아요');
    await page.getByTestId('demo-jump-2231').click();
    await toggle(page).click();
    await expect(note(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('B1-1 네 요청은 모두 404다', async ({ request }) => {
    expect((await request.get('/api/bell-push')).status()).toBe(404);
    expect((await request.put('/api/bell-push', { data: {} })).status()).toBe(404);
    expect((await request.delete('/api/bell-push', { data: {} })).status()).toBe(404);
    expect((await request.get('/api/bell-push/tick')).status()).toBe(404);
  });

  test('B1-1 /bell은 켜 둔 종의 통행첩으로, 없으면 첫 화면으로 옮긴다', async ({ page }) => {
    await page.goto('/bell');
    await expect(page).toHaveURL(/\/$/);

    const token = await insertPass();
    await page.goto(`/p/${token}`);
    await toggle(page).click();
    await expect(note(page)).toBeVisible();
    const calls = watchPush(page);
    await page.goto('/bell');
    await expect(page).toHaveURL(new RegExp(`/p/${token}$`));
    await expect(page.getByTestId('bell')).toHaveAttribute('data-on', 'true');
    expect(calls).toEqual([]);
  });
});

test.describe('서버에 알림 설정이 있을 때', () => {
  test.skip(!PUSH_BASE_URL, 'PUSH_BASE_URL로 알림 설정을 넣은 서버를 알려 줄 때만 돈다');
  test.use({ baseURL: PUSH_BASE_URL, serviceWorkers: 'allow' });

  test.describe('알림을 허락함', () => {
    test.use({ permissions: ['notifications'] });

    test('B1-1 종을 켜면 알림 주소와 울릴 실제 시각만 보내고, 바꾸면 다시 보내고, 끄면 지운다', async ({ page }) => {
      const errors = watchErrors(page);
      const calls = watchPush(page);
      await setPermission(page, 'granted');
      await fakeSubscription(page);
      const token = await insertPass();
      await page.goto(`/p/${token}`);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
      await expect(page.getByTestId('bell-words')).toHaveText('종까지 4시간 28분');

      const before = Date.now();
      await toggle(page).click();
      // 알림을 기다리지 않고 종이 먼저 켜진다
      await expect(page.getByTestId('bell')).toHaveAttribute('data-on', 'true');
      await expect(note(page)).toHaveAttribute('data-push', 'on');
      await expect(note(page)).toHaveText('종을 켰어요. 화면이 꺼져도 알림으로 울려요');
      expect(await page.evaluate(() => (window as unknown as { subscribedInGesture: boolean }).subscribedInGesture)).toBe(true);

      expect(calls.map((c) => c.method)).toEqual(['PUT']);
      const first = calls[0]!.body as { subscription: { endpoint: string; keys: object }; ringAt: string };
      expect(Object.keys(first).sort()).toEqual(['ringAt', 'subscription']);
      expect(Object.keys(first.subscription).sort()).toEqual(['endpoint', 'keys']);
      expect(Object.keys(first.subscription.keys).sort()).toEqual(['auth', 'p256dh']);
      expect(first.ringAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/);
      // 시연 18:40에서 23:08까지 4시간 28분. 실제 시각으로 그만큼 뒤다
      const ahead = Date.parse(first.ringAt) - before;
      expect(ahead).toBeGreaterThan((4 * 60 + 28) * 60_000 - 15_000);
      expect(ahead).toBeLessThan((4 * 60 + 28) * 60_000 + 5_000);
      // 통행첩 주소와 귀가역은 보내지 않는다
      const text = JSON.stringify(calls);
      expect(text).not.toContain(token);
      expect(text).not.toMatch(/daehwa|bupyeong|seohyeon/);

      // '나는 누구'를 바꾸면 그 사람의 종 시각으로 다시 보낸다
      await page.getByTestId('person-seohyeon').click();
      await expect.poll(() => calls.length).toBe(2);
      expect(calls[1]!.method).toBe('PUT');
      expect(calls[1]!.body.ringAt).not.toBe(first.ringAt);
      await expect(note(page)).toHaveAttribute('data-push', 'on');

      // 시연 시각을 옮기면 다시 보낸다
      const second = Date.parse(calls[1]!.body.ringAt as string);
      await page.getByTestId('demo-jump-2231').click();
      await expect.poll(() => calls.length).toBe(3);
      expect(calls[2]!.method).toBe('PUT');
      expect(second - Date.parse(calls[2]!.body.ringAt as string)).toBeGreaterThan(3 * 3_600_000);

      // 새로고침해도 켜 둔 종의 알림은 그대로다
      await page.reload();
      await expect(note(page)).toHaveAttribute('data-push', 'on');
      await expect.poll(() => calls.length).toBe(4);

      // 끄면 지운다
      await toggle(page).click();
      await expect(note(page)).toHaveCount(0);
      await expect.poll(() => calls.length).toBe(5);
      expect(calls[4]).toEqual({ method: 'DELETE', body: { endpoint: first.subscription.endpoint } });
      expect(errors).toEqual([]);
    });

    test('B1-1 알림 종을 저장하지 못해도 종은 켜진다', async ({ page }) => {
      await setPermission(page, 'granted');
      await fakeSubscription(page);
      await page.route('**/api/bell-push', (route) => route.abort());
      await page.goto(`/p/${await insertPass()}`);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
      await toggle(page).click();
      await expect(page.getByTestId('bell')).toHaveAttribute('data-on', 'true');
      await expect(note(page)).toHaveAttribute('data-push', 'off');
      await expect(note(page)).toHaveText('종을 켰어요. 화면이 꺼지거나 닫히면 제때 울리지 않아요');
    });
  });

  test('B1-1 알림을 허락하지 않으면 그렇다고 알리고 아무것도 보내지 않는다', async ({ page }) => {
    const calls = watchPush(page);
    await fakeSubscription(page);
    await setPermission(page, 'denied');
    await page.goto(`/p/${await insertPass()}`);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await toggle(page).click();
    await expect(page.getByTestId('bell')).toHaveAttribute('data-on', 'true');
    await expect(note(page)).toHaveAttribute('data-push', 'denied');
    await expect(note(page)).toHaveText('종을 켰어요. 알림이 꺼져 있어요. 화면이 꺼지거나 닫히면 제때 울리지 않아요');
    await page.waitForTimeout(500);
    expect(calls).toEqual([]);
  });

  test('B1-1 아이폰의 브라우저 탭에서는 홈 화면에 추가하라고 알린다', async ({ page }) => {
    const calls = watchPush(page);
    await page.addInitScript(() => {
      delete (window as unknown as Record<string, unknown>).PushManager;
      Object.defineProperty(navigator, 'userAgent', {
        get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      });
    });
    await page.goto(`/p/${await insertPass()}`);
    await toggle(page).click();
    await expect(note(page)).toHaveAttribute('data-push', 'install');
    await expect(note(page)).toHaveText(
      '종을 켰어요. 홈 화면에 추가하면 화면이 꺼져도 울려요. 지금은 화면이 꺼지거나 닫히면 제때 울리지 않아요',
    );
    await page.waitForTimeout(500);
    expect(calls).toEqual([]);
  });
});
