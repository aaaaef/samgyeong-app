import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendItem, sendPass, sendReturn } from './send';

const request = {} as never;
const reply = (status: number, body?: unknown) =>
  vi.stubGlobal('fetch', async () =>
    body === undefined ? new Response(null, { status }) : new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
  );
afterEach(() => vi.unstubAllGlobals());

const pass = { token: 't', expiresAt: '2026-12-18T06:00:00+09:00' };

describe('응답을 다루는 법', () => {
  it('201과 200은 저장된 것이다', async () => {
    for (const status of [201, 200]) {
      reply(status, { pass });
      expect(await sendPass(request)).toEqual({ status: 'sent', pass });
    }
    reply(204);
    expect(await sendReturn(request)).toEqual({ status: 'sent', pass: null });
  });

  it('고른 사람은 서버로 보내지 않는다', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return new Response(JSON.stringify({ pass }), { status: 201 });
    });
    const request = { idempotencyKey: 'a', members: ['daehwa', 'bupyeong'] } as never;
    await sendItem({ kind: 'pass', firstTriedAt: 0, request, me: 'bupyeong' });
    expect(bodies).toEqual([request]);
  });

  it('400·409·422는 다시 보내지 않는다', async () => {
    for (const [status, code] of [[400, 'invalid_input'], [409, 'key_reused'], [422, 'unknown_route']] as const) {
      reply(status, { error: { code, message: '' } });
      expect(await sendPass(request)).toEqual({ status: 'rejected', code });
      expect((await sendReturn(request)).status).toBe('rejected');
    }
  });

  it('AC-18 503과 그 밖의 5xx, 408, 429는 다시 보낸다', async () => {
    for (const status of [503, 500, 502, 504, 408, 429]) {
      reply(status, { error: { code: 'unavailable', message: '' } });
      expect(await sendPass(request)).toEqual({ status: 'retry', offline: false });
    }
  });

  it('AC-18 통신 오류와 엉뚱한 2xx는 다시 보낸다', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await sendPass(request)).toEqual({ status: 'retry', offline: true });
    reply(200, '<html>와이파이 로그인</html>');
    expect((await sendPass(request)).status).toBe('retry');
    expect((await sendReturn(request)).status).toBe('retry');
    reply(204);
    expect((await sendPass(request)).status).toBe('retry');
  });
});
