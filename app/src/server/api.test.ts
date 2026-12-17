// DB 없이 되는 검사. DB가 필요한 검사는 api.db.test.ts에 있다.
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closePool, CONNECT_TIMEOUT_MS } from './db';
import { ROLLUP_SQL } from './rollupSql';
import { a1, a2, a3, a4, a5, errorCode, passBody, qrBody, returnBody } from './testing/requests';
import { addDays, isServiceDate, kstIso } from './time';

const TOKEN = 'q3Zk8Vw1Yt7Rb2Nc5Xm9Lg';
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** DB 중단 흉내: 아무도 듣지 않는 포트 */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}
const useDb = (port: number) =>
  vi.stubEnv('DATABASE_URL', `postgres://nobody:x@127.0.0.1:${port}/none`);

const logged: unknown[][] = [];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T23:10:00+09:00') });
  logged.length = 0;
  vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
  useDb(await closedPort());
});
afterEach(async () => {
  await closePool();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function expectInvalid(res: Response) {
  expect(res.status).toBe(400);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(await res.json()).toEqual({
    error: { code: 'invalid_input', message: expect.any(String) },
  });
}

describe('SQL 파일', () => {
  it('rollup.sql과 코드의 문장이 같다', () => {
    expect(read('../../db/rollup.sql')).toBe(ROLLUP_SQL);
  });
});

describe('시각', () => {
  it('없는 날짜를 거르고, 달과 해를 넘겨 더하고, 한국 시간으로 쓴다', () => {
    expect(['2026-12-18', '2028-02-29'].every(isServiceDate)).toBe(true);
    for (const bad of ['2026-02-30', '2027-02-29', '2026-13-01', '26-12-18', '2026-12-18T00', 1, null]) {
      expect(isServiceDate(bad)).toBe(false);
    }
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(kstIso(new Date('2026-12-19T14:10:00Z'))).toBe('2026-12-19T23:10:00.000+09:00');
  });
});

describe('본문', () => {
  it('4KB까지 받고 1바이트라도 넘으면 400이다. 글자 수가 아니라 바이트로 센다', async () => {
    const body = JSON.stringify(passBody());
    expect((await a1(body.padEnd(4096))).status).toBe(503); // 검사를 지나 DB까지 갔다
    await expectInvalid(await a1(body.padEnd(4097)));
    // 1,400자쯤이지만 4KB가 넘는다. 모르는 항목을 무시하는 A1로 본다
    await expectInvalid(await a1({ ...passBody(), memo: '가'.repeat(1400) }));
    expect((await a1({ ...passBody(), memo: 'a'.repeat(1400) })).status).toBe(503);
  });

  it('JSON 객체가 아니면 400이다', async () => {
    for (const bad of ['', '{', 'null', '[]', '"a"', '1']) {
      for (const send of [a1, a3, a4]) await expectInvalid(await send(bad));
    }
  });
});

describe('A1 잘못된 입력', () => {
  it.each<[string, object]>([
    ['키가 UUID가 아님', { idempotencyKey: 'abc' }],
    ['모르는 번화가', { hub: 'sinchon', shopId: null }],
    ['모르는 귀가역', { members: ['gangneung'] }],
    ['모르는 가게', { shopId: 'konkuk-z' }],
    ['shopId가 없음', { shopId: undefined }],
    ['0명', { members: [] }],
    ['5명', { members: Array(5).fill('daehwa') }],
    ['도보 음수', { shopId: null, walkMin: -1 }],
    ['도보 31분', { shopId: null, walkMin: 31 }],
    ['도보 소수', { shopId: null, walkMin: 5.5 }],
    ['가게와 도보가 다름', { walkMin: 10 }],
    ['가게와 번화가가 다름', { hub: 'hongdae' }],
    ['isDemo가 글자', { isDemo: 'true' }],
    ['없는 날짜', { isDemo: false, serviceDate: '2026-02-30' }],
    ['시연인데 다른 영업일', { serviceDate: '2026-12-19' }],
  ])('%s', async (_name, over) => {
    await expectInvalid(await a1({ ...passBody(), ...over }));
  });
});

describe('A3·A4 잘못된 입력', () => {
  it.each<[string, object]>([
    ['통행첩 주소', { token: TOKEN }],
    ['이름을 바꾼 통행첩 주소', { passToken: TOKEN }],
    ['가게 id', { shopId: 'konkuk-a' }],
    ['null인 가게 id', { shopId: null }],
    ['모르는 지역', { region: 'busan' }],
    ['객체에 원래 있는 이름', { region: 'constructor' }],
    ['17:00 전', { leaveMin: 1019 }],
    ['다음 날 04:00 뒤', { leaveMin: 1681 }],
    ['소수', { leaveMin: 1390.5 }],
    ['키 없음', { idempotencyKey: undefined }],
  ])('AC-16 A3 %s', async (_name, over) => {
    await expectInvalid(await a3({ ...returnBody(), ...over }));
  });

  it('A4는 없는 가게와 잘못된 scanId를 거절한다', async () => {
    await expectInvalid(await a4({ ...qrBody(), shopId: 'konkuk-z' }));
    await expectInvalid(await a4({ ...qrBody(), scanId: '1' }));
    await expectInvalid(await a4({ ...qrBody(), isDemo: undefined }));
  });
});

describe('없는 주소', () => {
  it('모양이 다른 통행첩 주소와 모르는 리포트는 DB를 보지 않고 404다', async () => {
    for (const res of [await a2('짧다'), await a2(`${TOKEN}x`), await a5('busan')]) {
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await errorCode(res)).toBe('not_found');
    }
    expect(logged).toEqual([]);
  });
});

describe('DB가 꺼져 있을 때', () => {
  const callAll = () =>
    Promise.all([a1(passBody()), a2(TOKEN), a3(returnBody()), a4(qrBody()), a5('konkuk')]);
  async function expectUnavailable(responses: Response[]) {
    for (const res of responses) {
      expect(res.status).toBe(503);
      expect(res.headers.get('Retry-After')).toBe('5');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await errorCode(res)).toBe('unavailable');
    }
  }

  it('모두 503과 Retry-After: 5다', async () => {
    await expectUnavailable(await callAll());
  });

  it('DATABASE_URL이 없어도 같다', async () => {
    vi.stubEnv('DATABASE_URL', '');
    await expectUnavailable(await callAll());
  });

  it('연결만 되고 응답이 없는 DB에도 매달리지 않는다', async () => {
    const server = createServer((socket) => socket.on('error', () => {}));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    useDb((server.address() as AddressInfo).port);
    const started = performance.now();
    await expectUnavailable(await callAll());
    expect(performance.now() - started).toBeLessThan(CONNECT_TIMEOUT_MS + 1500);
    server.close();
  });

  it('AC-16 로그에 키, 지역, 시각, 통행첩 주소가 남지 않는다', async () => {
    const ret = returnBody();
    const pass = passBody();
    await Promise.all([a1(pass), a2(TOKEN), a3(ret)]);
    expect(logged).toHaveLength(3);
    const text = logged.flat().join('\n');
    expect(text).toContain('ECONNREFUSED');
    for (const secret of [ret.idempotencyKey, pass.idempotencyKey, TOKEN, ret.region, '1390']) {
      expect(text).not.toContain(secret);
    }
  });
});
