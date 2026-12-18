// A6 알림 종의 DB 검사. npm run test:db로 돌린다. 전송은 가짜로 바꾼다.
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 타입 선언이 없는 스크립트다
import { cleanupBellPushes } from '../../db/cleanup.mjs';
// @ts-expect-error 타입 선언이 없는 스크립트다
import { initDb } from '../../db/init.mjs';
import { claimBellPushes, removeBellPush, saveBellPush, type PushConfig } from './bellPush';
import { closePool } from './db';

const sent = vi.hoisted(() => [] as string[]);
vi.mock('web-push', () => ({
  sendNotification: vi.fn(async (sub: { endpoint: string }) => {
    sent.push(sub.endpoint);
    return { statusCode: 201 };
  }),
}));

const url = process.env.DATABASE_URL!;
const CONFIG: PushConfig = { publicKey: 'public', privateKey: 'private', cronSecret: 'secret' };
const P256DH = Buffer.alloc(65, 4).toString('base64url');
const AUTH = Buffer.alloc(16, 7).toString('base64url');
const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const body = (name: string, ms: number, auth = AUTH) => ({
  subscription: { endpoint: endpoint(name), keys: { p256dh: P256DH, auth } },
  ringAt: new Date(Date.now() + ms).toISOString(),
});

let db: Client;
beforeAll(async () => {
  db = new Client({ connectionString: url });
  await db.connect();
});
afterAll(async () => {
  await db.end();
});
beforeEach(async () => {
  sent.length = 0;
  await db.query('truncate bell_pushes');
});
afterEach(async () => {
  await closePool();
});

const stored = async () =>
  (await db.query('select endpoint, auth, ring_at from bell_pushes order by ring_at')).rows as {
    endpoint: string;
    auth: string;
    ring_at: Date;
  }[];
/** 저장 요청을 거치지 않고 지난 시각의 줄을 넣는다 */
const insert = (name: string, ms: number) =>
  db.query('insert into bell_pushes (endpoint, p256dh, auth, ring_at) values ($1, $2, $3, $4)', [
    endpoint(name),
    P256DH,
    AUTH,
    new Date(Date.now() + ms),
  ]);

describe('알림 종 표', () => {
  it('울릴 시각 말고는 아무것도 함께 두지 않는다', async () => {
    const { rows } = await db.query(
      `select column_name from information_schema.columns where table_name = 'bell_pushes' order by 1`,
    );
    expect(rows.map((r) => r.column_name)).toEqual(['auth', 'endpoint', 'p256dh', 'ring_at']);
  });

  it('db:init은 여러 번 돌려도 그대로 두고, 알림 종 표만 없으면 그것만 만든다', async () => {
    await insert('kept', 600_000);
    expect(await initDb(url)).toBe(false);
    expect(await stored()).toHaveLength(1);

    await db.query('drop table bell_pushes');
    expect(await initDb(url)).toBe(true);
    expect(await initDb(url)).toBe(false);
    expect(await stored()).toEqual([]);
    expect((await db.query('select count(*)::int as n from passes')).rows[0].n).toBeTypeOf('number');
  });
});

describe('알림 종 저장과 지우기', () => {
  it('같은 기기가 다시 보내면 한 줄을 바꾼다', async () => {
    expect(await saveBellPush(body('a', 30 * 60_000), CONFIG)).toBeNull();
    const again = body('a', 45 * 60_000, Buffer.alloc(16, 9).toString('base64url'));
    expect(await saveBellPush(again, CONFIG)).toBeNull();
    await saveBellPush(body('b', 10 * 60_000), CONFIG);

    const rows = await stored();
    expect(rows.map((r) => r.endpoint)).toEqual([endpoint('b'), endpoint('a')]);
    expect(rows[1]!.auth).toBe(again.subscription.keys.auth);
    expect(rows[1]!.ring_at.toISOString()).toBe(again.ringAt);
  });

  it('70초 안으로 다시 보내면 저장해 둔 줄을 지우고 바로 보낼 일을 준다', async () => {
    await saveBellPush(body('a', 30 * 60_000), CONFIG);
    const later = await saveBellPush(body('a', 50), CONFIG);
    expect(await stored()).toEqual([]);
    await later!();
    expect(sent).toEqual([endpoint('a')]);
  });

  it('지우기는 그 줄만 지우고, 없어도 된다', async () => {
    await saveBellPush(body('a', 30 * 60_000), CONFIG);
    await saveBellPush(body('b', 30 * 60_000), CONFIG);
    await removeBellPush({ endpoint: endpoint('a') });
    await removeBellPush({ endpoint: endpoint('a') });
    expect((await stored()).map((r) => r.endpoint)).toEqual([endpoint('b')]);
  });
});

describe('tick이 가져오는 줄', () => {
  it('60초 안의 줄만 지우면서 가져오고, 다시 부르면 같은 종을 주지 않는다', async () => {
    await insert('past', -5 * 60_000);
    await insert('now', 0);
    await insert('stale', -61 * 60_000);
    await insert('far', 5 * 60_000);

    const first = await claimBellPushes(CONFIG);
    // 한 시간 넘게 지난 줄은 지우되 세지 않는다
    expect(first.claimed).toBe(2);
    expect((await stored()).map((r) => r.endpoint)).toEqual([endpoint('far')]);

    const second = await claimBellPushes(CONFIG);
    expect(second).toEqual({ claimed: 0, later: null });

    await first.later!();
    expect(sent.toSorted()).toEqual([endpoint('now'), endpoint('past')]);
  });

  it('동시에 불려도 한 종은 한 쪽만 가져간다', async () => {
    for (let i = 0; i < 20; i++) await insert(`n${i}`, -1000);
    const all = await Promise.all(Array.from({ length: 4 }, () => claimBellPushes(CONFIG)));
    expect(all.reduce((sum, c) => sum + c.claimed, 0)).toBe(20);
    await Promise.all(all.map((c) => c.later?.()));
    expect(sent).toHaveLength(20);
    expect(new Set(sent).size).toBe(20);
    expect(await stored()).toEqual([]);
  });
});

describe('알림 종 정리', () => {
  it('db:cleanup은 한 시간 넘게 지난 줄만 지운다', async () => {
    await insert('old', -61 * 60_000);
    await insert('recent', -59 * 60_000);
    await insert('ahead', 60 * 60_000);
    expect(await cleanupBellPushes(url)).toBe(1);
    expect((await stored()).map((r) => r.endpoint)).toEqual([endpoint('recent'), endpoint('ahead')]);
  });
});
