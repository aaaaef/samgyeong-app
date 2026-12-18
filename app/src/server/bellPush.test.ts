// A6 알림 종. DB 없이 되는 검사. web-push 전송과 next의 after()는 가짜로 바꾼다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as { endpoint: string; payload: string; options: Record<string, unknown> }[]);
const later = vi.hoisted(() => [] as (() => Promise<void>)[]);
const rows = vi.hoisted(() => ({ list: [] as Record<string, unknown>[], calls: [] as [string, unknown[]][] }));

vi.mock('web-push', () => ({
  sendNotification: vi.fn(
    async (sub: { endpoint: string }, payload: string, options: Record<string, unknown>) => {
      sent.push({ endpoint: sub.endpoint, payload, options });
      if (sub.endpoint.includes('gone')) throw Object.assign(new Error(sub.endpoint), { statusCode: 410 });
      if (sub.endpoint.includes('broken')) throw Object.assign(new Error(sub.endpoint), { statusCode: 500 });
      return { statusCode: 201 };
    },
  ),
}));
vi.mock('next/server', () => ({ after: (task: () => Promise<void>) => void later.push(task) }));
vi.mock('./db', () => ({
  query: vi.fn(async (text: string, params: unknown[]) => {
    rows.calls.push([text, params]);
    return text.includes('returning') ? rows.list : [];
  }),
  logFailure: vi.fn(),
}));

import { DELETE, GET, PUT } from '@/app/api/bell-push/route';
import { GET as TICK } from '@/app/api/bell-push/tick/route';
import { isPushEndpoint } from './bellPush';

const NOW = new Date('2026-12-18T22:00:00+09:00');
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc123';
const P256DH = Buffer.alloc(65, 4).toString('base64url');
const AUTH = Buffer.alloc(16, 7).toString('base64url');
const SECRET = 'cron-secret-for-test';

const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
const body = (over: Record<string, unknown> = {}) => ({
  subscription: { endpoint: ENDPOINT, keys: { p256dh: P256DH, auth: AUTH } },
  ringAt: at(30 * 60_000),
  ...over,
});
const call = (method: string, payload?: unknown) =>
  new Request('http://localhost/api/bell-push', {
    method,
    ...(payload === undefined
      ? {}
      : { body: typeof payload === 'string' ? payload : JSON.stringify(payload) }),
  });
const tick = (authorization?: string) =>
  TICK(
    new Request('http://localhost/api/bell-push/tick', {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );
const setEnv = () => {
  vi.stubEnv('VAPID_PUBLIC_KEY', 'public-key');
  vi.stubEnv('VAPID_PRIVATE_KEY', 'private-key');
  vi.stubEnv('CRON_SECRET', SECRET);
};
const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

const logged: unknown[][] = [];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  sent.length = 0;
  later.length = 0;
  rows.list = [];
  rows.calls = [];
  logged.length = 0;
  vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
  setEnv();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('A6 설정이 없을 때', () => {
  it.each(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'CRON_SECRET'])(
    '%s가 없으면 네 요청 모두 404다',
    async (name) => {
      vi.stubEnv(name, '');
      const answers = [
        await GET(),
        await PUT(call('PUT', body())),
        await DELETE(call('DELETE', { endpoint: ENDPOINT })),
        await tick(`Bearer ${SECRET}`),
      ];
      for (const res of answers) {
        expect(res.status).toBe(404);
        expect(await code(res)).toBe('not_found');
      }
      expect(rows.calls).toEqual([]);
      expect(later).toEqual([]);
    },
  );
});

describe('A6 공개 키', () => {
  it('공개 키만 준다', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ publicKey: 'public-key' });
  });
});

describe('A6 주소 검사', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://web.push.apple.com/QGk',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://wns2-sg2p.notify.windows.com/w/?token=abc',
  ])('알림 서비스 주소 %s는 받는다', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://example.com/push',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evilfcm.googleapis.com/x',
    'https://push.apple.com.evil.example/x',
    'https://fcm.googleapis.com:8443/x',
    'https://user:pw@fcm.googleapis.com/x',
    'https://localhost/x',
    'https://169.254.169.254/latest',
    `https://fcm.googleapis.com/${'a'.repeat(2000)}`,
    'fcm.googleapis.com/x',
    '',
    7,
    null,
  ])('%s는 받지 않는다', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });
});

describe('A6 알림 종 저장', () => {
  it('70초보다 먼 종은 주소 하나에 한 줄로 저장하고 보내지 않는다', async () => {
    const res = await PUT(call('PUT', body()));
    expect(res.status).toBe(204);
    expect(rows.calls).toHaveLength(1);
    const [text, params] = rows.calls[0]!;
    expect(text).toContain('on conflict (endpoint) do update');
    expect(params).toEqual([ENDPOINT, P256DH, AUTH, new Date(NOW.getTime() + 30 * 60_000)]);
    expect(later).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('70초 안의 종은 저장하지 않고, 응답 뒤에 그 시각까지 기다려 한 번 보낸다', async () => {
    const res = await PUT(call('PUT', body({ ringAt: at(5000) })));
    expect(res.status).toBe(204);
    // 먼저 저장해 둔 같은 기기의 종만 지운다
    expect(rows.calls).toEqual([['delete from bell_pushes where endpoint = $1', [ENDPOINT]]]);
    expect(later).toHaveLength(1);
    const done = later[0]!();
    await vi.advanceTimersByTimeAsync(4900);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect(sent).toHaveLength(1);
    expect(sent[0]!.endpoint).toBe(ENDPOINT);
    expect(sent[0]!.payload).toBe('{"type":"bell"}');
    expect(sent[0]!.options).toMatchObject({ TTL: 600, urgency: 'high' });
  });

  it.each([
    ['1분 전', -60_000, true],
    ['1분 1초 전', -61_000, false],
    ['24시간 뒤', 86_400_000, true],
    ['24시간 1초 뒤', 86_401_000, false],
  ])('울릴 시각 %s', async (_name, ms, ok) => {
    const res = await PUT(call('PUT', body({ ringAt: at(ms) })));
    expect(res.status).toBe(ok ? 204 : 400);
  });

  it.each([
    ['다른 호스트', { subscription: { endpoint: 'https://example.com/x', keys: { p256dh: P256DH, auth: AUTH } } }],
    ['키 없음', { subscription: { endpoint: ENDPOINT } }],
    ['짧은 키', { subscription: { endpoint: ENDPOINT, keys: { p256dh: 'abc', auth: AUTH } } }],
    ['시각이 아닌 값', { ringAt: '내일' }],
    ['숫자 시각', { ringAt: NOW.getTime() + 60_000 }],
    ['시각 없음', { ringAt: undefined }],
    ['통행첩 토큰을 함께 보냄', { token: 'q3Zk8Vw1Yt7Rb2Nc5Xm9Lg' }],
    ['귀가역을 함께 보냄', { subscription: { endpoint: ENDPOINT, keys: { p256dh: P256DH, auth: AUTH }, station: 'daehwa' } }],
  ])('잘못된 값은 400이다: %s', async (_name, over) => {
    const res = await PUT(call('PUT', body(over)));
    expect(res.status).toBe(400);
    expect(await code(res)).toBe('invalid_input');
    expect(rows.calls).toEqual([]);
    expect(later).toEqual([]);
  });

  it('4KB를 넘는 본문은 400이다', async () => {
    const res = await PUT(call('PUT', body({ pad: 'x'.repeat(5000) })));
    expect(res.status).toBe(400);
    expect(rows.calls).toEqual([]);
  });

  it('JSON이 아닌 본문은 400이다', async () => {
    expect((await PUT(call('PUT', 'not json'))).status).toBe(400);
    expect((await DELETE(call('DELETE', '[]'))).status).toBe(400);
  });
});

describe('A6 알림 종 지우기', () => {
  it('주소의 줄을 지운다', async () => {
    const res = await DELETE(call('DELETE', { endpoint: ENDPOINT }));
    expect(res.status).toBe(204);
    expect(rows.calls).toEqual([['delete from bell_pushes where endpoint = $1', [ENDPOINT]]]);
  });

  it('알림 서비스가 아닌 주소는 400이다', async () => {
    const res = await DELETE(call('DELETE', { endpoint: 'https://example.com/x' }));
    expect(res.status).toBe(400);
    expect(rows.calls).toEqual([]);
  });
});

describe('A6 tick', () => {
  it.each([undefined, '', 'Bearer wrong', SECRET, `Bearer ${SECRET}x`, `bearer ${SECRET}`])(
    '비밀 값이 틀리면 401이고 아무것도 가져오지 않는다: %s',
    async (authorization) => {
      const res = await tick(authorization);
      expect(res.status).toBe(401);
      expect(rows.calls).toEqual([]);
      expect(later).toEqual([]);
    },
  );

  it('지금부터 60초 안의 줄까지 지우면서 가져와, 각 시각까지 기다려 보낸다', async () => {
    const row = (name: string, ms: number) => ({
      endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
      p256dh: P256DH,
      auth: AUTH,
      ring_at: new Date(NOW.getTime() + ms),
    });
    rows.list = [row('late', -10 * 60_000), row('soon', 20_000), row('edge', 60_000), row('stale', -3_601_000)];
    const res = await tick(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    // 한 시간 넘게 지난 줄은 지우기만 하고 보내지 않는다
    expect(await res.json()).toEqual({ claimed: 3 });
    expect(rows.calls).toHaveLength(1);
    const [text, params] = rows.calls[0]!;
    expect(text).toMatch(/^delete from bell_pushes where ring_at <= \$1 returning/);
    expect(params).toEqual([new Date(NOW.getTime() + 60_000)]);

    expect(later).toHaveLength(1);
    const done = later[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((s) => s.endpoint.split('/').at(-1))).toEqual(['late']);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent.map((s) => s.endpoint.split('/').at(-1))).toEqual(['late', 'soon']);
    await vi.advanceTimersByTimeAsync(40_000);
    await done;
    expect(sent.map((s) => s.endpoint.split('/').at(-1))).toEqual(['late', 'soon', 'edge']);
  });

  it('가져올 줄이 없으면 0이고 할 일을 남기지 않는다', async () => {
    const res = await tick(`Bearer ${SECRET}`);
    expect(await res.json()).toEqual({ claimed: 0 });
    expect(later).toEqual([]);
  });

  it('알림 서비스가 거절해도 다시 보내지 않고, 알림 주소를 로그에 남기지 않는다', async () => {
    rows.list = ['gone', 'broken'].map((name) => ({
      endpoint: `https://fcm.googleapis.com/fcm/send/${name}-secret-address`,
      p256dh: P256DH,
      auth: AUTH,
      ring_at: NOW,
    }));
    await tick(`Bearer ${SECRET}`);
    const done = later[0]!();
    await vi.advanceTimersByTimeAsync(120_000);
    await done;
    expect(sent).toHaveLength(2);
    // 410은 적지 않고, 그 밖의 실패는 응답 번호만 적는다
    expect(logged).toEqual([['[서버 오류] 알림 종 전송: 500']]);
    expect(JSON.stringify(logged)).not.toContain('secret-address');
  });
});
