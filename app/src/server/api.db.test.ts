// 검사용 DB(이름이 _test로 끝남)에서 돈다: npm run test:db
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PassResponse, ReportResponse } from '@/contract/api';
import type { Pass, RegionId, Timetable } from '@/contract/types';
// @ts-expect-error 타입 선언이 없는 스크립트다
import { cleanupDb } from '../../db/cleanup.mjs';
// @ts-expect-error 타입 선언이 없는 스크립트다
import { initDb } from '../../db/init.mjs';
import { serviceClock } from '@/core';
import { closePool, QUERY_TIMEOUT_MS } from './db';
import { findPass } from './passes';
import { ROLLUP_SQL } from './rollupSql';
import { a1, a2, a3, a4, a5, errorCode, passBody, qrBody, returnBody } from './testing/requests';
import { addDays } from './time';

// 홍대입구 → 기흥 한 칸을 모르는 막차표
vi.mock('./timetable', async (real) => {
  const { TIMETABLE } = await real<{ TIMETABLE: Timetable }>();
  const copy = structuredClone(TIMETABLE);
  copy.last.hongdae.giheung = null;
  return { TIMETABLE: copy };
});

const url = process.env.DATABASE_URL!;
const db = new Client({ connectionString: url });
const now = (iso: string) => vi.setSystemTime(new Date(iso));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const one = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await db.query<{ n: number }>(sql, params)).rows[0]!.n;
const passCount = () => one('select count(*)::int as n from passes');
/** [원본 행 수, 집계의 합] */
const counts = async () => [
  await one('select count(*)::int as n from return_records'),
  await one('select coalesce(sum(n), 0)::int as n from report_rollup'),
];
const passOf = async (res: Response): Promise<Pass> => ((await res.json()) as PassResponse).pass;
const reportOf = async (area: string): Promise<ReportResponse> => {
  const res = await a5(area);
  expect(res.status).toBe(200);
  return (await res.json()) as ReportResponse;
};
/** 원본과 집계를 따로 센 방향별 합 */
async function sums(from: string, to: string) {
  const by = async (count: string, table: string) =>
    (
      await db.query<{ hub: string; region: string; n: number }>(
        `select hub, region, ${count}::int as n from ${table}
         where service_date between $1 and $2 group by 1, 2 order by 1, 2`,
        [from, to],
      )
    ).rows;
  return {
    raw: await by('count(*)', 'return_records'),
    rolled: await by('sum(n)', 'report_rollup'),
  };
}
/** A3과 같은 문장을 다른 트랜잭션에서 실행할 때 쓴다 */
const rollupParams = (key: string) => [key, '2026-12-18', 'konkuk', 'seongnam', 1390];
async function inTransaction(run: (client: Client) => Promise<void>) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('begin');
    await run(client);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  await db.connect();
});
afterAll(async () => {
  await closePool();
  await db.end();
});
beforeEach(async () => {
  await db.query('truncate passes, return_records, qr_events, report_rollup');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T23:10:00+09:00') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('A1·A2 통행첩', () => {
  it('명세 예시를 그대로 돌려주고 A2와 findPass가 같은 값을 준다', async () => {
    // 휴대폰이 시각을 보내도 쓰지 않는다
    const res = await a1({ ...passBody(), lastMin: 1, groupLeaveMin: 1 });
    expect(res.status).toBe(201);
    const pass = await passOf(res);
    expect(pass).toEqual({
      token: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      hub: 'konkuk',
      shopId: 'konkuk-a',
      serviceDate: '2026-12-18',
      walkMin: 6,
      bufferMin: 15,
      members: [
        { station: 'daehwa', lastMin: 1408, leaveMin: 1387 },
        { station: 'bupyeong', lastMin: 1411, leaveMin: 1390 },
        { station: 'seohyeon', lastMin: 1411, leaveMin: 1390 },
      ],
      groupLeaveMin: 1387,
      isDemo: true,
      expiresAt: '2026-12-19T23:10:00.000+09:00',
    });
    const seen = await a2(pass.token);
    expect(seen.status).toBe(200);
    expect(await passOf(seen)).toEqual(pass);
    expect(await findPass(pass.token)).toEqual({ status: 'ok', pass });
  });

  it('AC-07 같은 키를 동시에 20번 보내도 통행첩은 하나다', async () => {
    const body = passBody();
    const all = await Promise.all(Array.from({ length: 20 }, () => a1(body)));
    expect(all.map((r) => r.status).sort()).toEqual([...Array(19).fill(200), 201]);
    expect(new Set((await Promise.all(all.map(passOf))).map((p) => p.token)).size).toBe(1);
    expect(await passCount()).toBe(1);
  });

  it('같은 키에 다른 내용이면 409이고 처음 통행첩은 그대로다', async () => {
    const body = passBody({ shopId: null });
    const first = await passOf(await a1(body));
    for (const over of [
      { hub: 'hongdae' },
      { walkMin: 7 },
      { shopId: 'konkuk-a' },
      { members: ['daehwa'] },
      { isDemo: false },
    ]) {
      const res = await a1({ ...body, ...over });
      expect(res.status).toBe(409);
      expect(await errorCode(res)).toBe('key_reused');
    }
    expect(await passOf(await a2(first.token))).toEqual(first);
    expect(await passCount()).toBe(1);
  });

  it('동시에 다른 내용으로 같은 키를 쓰면 하나만 201이고 나머지는 409다', async () => {
    const body = passBody({ shopId: null });
    const all = await Promise.all([6, 7, 8, 9].map((walkMin) => a1({ ...body, walkMin })));
    expect(all.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await passCount()).toBe(1);
  });

  it('막차를 모르는 사람이 있으면 422이고 저장하지 않는다', async () => {
    const res = await a1(
      passBody({ hub: 'hongdae', shopId: null, members: ['daehwa', 'giheung'] }),
    );
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe('unknown_route');
    expect(await passCount()).toBe(0);
  });

  it('일반 모드는 실제 영업일 -1~+7일만 받고, 만료 시각이 지난 새 요청은 거절한다', async () => {
    const status = async (serviceDate: string) =>
      (await a1(passBody({ isDemo: false, serviceDate }))).status;
    // 19일 01:00은 아직 18일 영업일이다
    now('2026-12-19T01:00:00+09:00');
    expect(await status('2026-12-16')).toBe(400);
    expect(await status('2026-12-17')).toBe(400); // -1일이지만 18일 06:00에 이미 만료됐다
    expect(await status('2026-12-18')).toBe(201);
    expect(await status('2026-12-25')).toBe(201);
    expect(await status('2026-12-26')).toBe(400);
    // 19일 영업일이 시작된 04:00~06:00에는 전날 것도 받는다
    now('2026-12-19T05:59:59+09:00');
    expect(await status('2026-12-18')).toBe(201);
    now('2026-12-19T06:00:00+09:00');
    expect(await status('2026-12-18')).toBe(400);
  });

  it('일반 통행첩은 영업일 다음 날 06:00에 만료되고, 만료 뒤 재전송해도 처음 값을 준다', async () => {
    const body = passBody({ isDemo: false });
    const pass = await passOf(await a1(body));
    expect(pass.expiresAt).toBe('2026-12-19T06:00:00.000+09:00');
    now('2026-12-19T05:59:59+09:00');
    expect((await a2(pass.token)).status).toBe(200);
    now('2026-12-19T06:00:00+09:00');
    const gone = await a2(pass.token);
    expect(gone.status).toBe(410);
    expect(gone.headers.get('Cache-Control')).toBe('no-store');
    expect(await errorCode(gone)).toBe('expired');

    const again = await a1(body);
    expect(again.status).toBe(200);
    expect(await passOf(again)).toEqual(pass);
    expect((await a2(pass.token)).status).toBe(410);
  });

  it('AC-19·AC-29 시연 통행첩은 실제 날짜가 멀어도 만들어지고 재전송해도 24시간 뒤 만료된다', async () => {
    for (const day of ['2026-12-18', '2027-01-15', '2026-11-30']) {
      const body = passBody();
      now(`${day}T23:10:00+09:00`);
      const pass = await passOf(await a1(body));
      expect(pass.serviceDate).toBe('2026-12-18');
      const next = addDays(day, 1);
      expect(pass.expiresAt).toBe(`${next}T23:10:00.000+09:00`);

      now(`${next}T08:00:00+09:00`);
      const again = await a1(body);
      expect(again.status).toBe(200);
      expect(await passOf(again)).toEqual(pass);
      now(`${next}T23:09:59+09:00`);
      expect((await findPass(pass.token)).status).toBe('ok');
      now(`${next}T23:10:00+09:00`);
      expect((await findPass(pass.token)).status).toBe('expired');
      expect((await a2(pass.token)).status).toBe(410);
    }
  });

  it('A2의 공유 캐시는 3600초와 만료까지 남은 초 중 작은 값이다', async () => {
    const { token } = await passOf(await a1(passBody()));
    const cache = async () => (await a2(token)).headers.get('Cache-Control');
    expect(await cache()).toBe('public, max-age=0, s-maxage=3600');
    now('2026-12-19T23:08:30.500+09:00');
    expect(await cache()).toBe('public, max-age=0, s-maxage=89');
    const none = await a2('A'.repeat(22));
    expect([none.status, none.headers.get('Cache-Control')]).toEqual([404, 'no-store']);
  });

  it('AC-18 DB가 꺼졌을 때 보낸 요청을 켜진 뒤 여러 번 다시 보내도 하나만 저장된다', async () => {
    const body = passBody();
    await closePool();
    vi.stubEnv('DATABASE_URL', 'postgres://nobody:x@127.0.0.1:1/none');
    const off = await a1(body);
    expect([off.status, off.headers.get('Retry-After')]).toEqual([503, '5']);
    await closePool();
    vi.stubEnv('DATABASE_URL', url);
    expect((await a1(body)).status).toBe(201);
    expect((await a1(body)).status).toBe(200);
    expect(await passCount()).toBe(1);
  });

  it('쉬던 연결이 강제로 끊긴 뒤에도 다음 요청이 된다', async () => {
    await a1(passBody());
    await db.query(
      `select pg_terminate_backend(pid) from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid()`,
    );
    await sleep(100);
    expect((await a1(passBody())).status).toBe(201);
  });
});

describe('A3 귀가 기록', () => {
  it('204를 주고 10분 단위로 내려서 저장한다', async () => {
    for (const leaveMin of [1387, 1390, 1020, 1680]) {
      const res = await a3(returnBody({ leaveMin }));
      expect([res.status, await res.text()]).toEqual([204, '']);
    }
    const { rows } = await db.query('select leave_slot from return_records order by 1');
    expect(rows.map((r) => r.leave_slot)).toEqual([1020, 1380, 1390, 1680]);
    expect(await counts()).toEqual([4, 4]);
  });

  it('AC-30 같은 키를 동시에 20번, 그 뒤 다시 보내도 원본과 집계는 +1이고 최초 값을 지킨다', async () => {
    const body = returnBody();
    const all = await Promise.all(Array.from({ length: 20 }, () => a3(body)));
    expect(all.every((r) => r.status === 204)).toBe(true);
    expect((await a3({ ...body, region: 'hanam', leaveMin: 1500 })).status).toBe(204);
    expect(await counts()).toEqual([1, 1]);
    const { rows } = await db.query('select region, leave_slot, n from report_rollup');
    expect(rows).toEqual([{ region: 'seongnam', leave_slot: 1390, n: 1 }]);
  });

  it('AC-30 같은 칸의 다른 키 두 개는 +2, 동시에 30개면 +30이다', async () => {
    await Promise.all([a3(returnBody()), a3(returnBody())]);
    expect(await counts()).toEqual([2, 2]);
    await Promise.all(Array.from({ length: 30 }, () => a3(returnBody())));
    expect(await counts()).toEqual([32, 32]);
    expect(await one('select count(*)::int as n from report_rollup')).toBe(1);
  });

  it('AC-30 앞 트랜잭션이 잠깐 늦으면 기다렸다가 한 번만 반영한다', async () => {
    const key = randomUUID();
    await inTransaction(async (client) => {
      await client.query(ROLLUP_SQL, rollupParams(key));
      const waiting = Promise.all([a3(returnBody({ idempotencyKey: key })), a3(returnBody())]);
      await sleep(1000);
      expect(await counts()).toEqual([0, 0]);
      await client.query('commit');
      expect((await waiting).map((r) => r.status)).toEqual([204, 204]);
    });
    expect(await counts()).toEqual([2, 2]);
  });

  it('AC-30 5초 넘게 늦으면 503으로 끊고, 다시 보내면 결과가 같다', async () => {
    const same = returnBody();
    const other = returnBody();
    await inTransaction(async (client) => {
      const started = performance.now();
      await client.query(ROLLUP_SQL, rollupParams(same.idempotencyKey));
      const blocked = await Promise.all([a3(same), a3(other)]);
      expect(blocked.map((r) => r.status)).toEqual([503, 503]);
      expect(blocked.map((r) => r.headers.get('Retry-After'))).toEqual(['5', '5']);
      expect(performance.now() - started).toBeLessThan(QUERY_TIMEOUT_MS + 1500);
      await sleep(5500 - (performance.now() - started));
      await client.query('commit');
    });
    // 503을 준 문장이 뒤늦게 커밋됐더라도 다시 보낸 것과 합쳐 한 번이다
    expect((await Promise.all([a3(same), a3(other)])).map((r) => r.status)).toEqual([204, 204]);
    await sleep(300);
    expect(await counts()).toEqual([2, 2]);
  });

  it('AC-30 강제 롤백이면 원본과 집계 둘 다 그대로다', async () => {
    const body = returnBody();
    await a3(returnBody());
    await inTransaction(async (client) => {
      await client.query(ROLLUP_SQL, rollupParams(body.idempotencyKey));
      await client.query('rollback');
    });
    expect(await counts()).toEqual([1, 1]);

    // 집계만 실패하게 만들어도 원본이 남지 않는다
    await db.query('alter table report_rollup add constraint only_one check (n < 2)');
    try {
      expect((await a3(body)).status).toBe(503);
      expect(await counts()).toEqual([1, 1]);
    } finally {
      await db.query('alter table report_rollup drop constraint only_one');
    }
    expect((await a3(body)).status).toBe(204);
    expect(await counts()).toEqual([2, 2]);
  });

  it('받는 영업일은 A1 일반 모드와 같고, 저장된 키의 재전송은 기간이 지나도 204다', async () => {
    const body = returnBody();
    expect((await a3(body)).status).toBe(204);
    expect((await a3(returnBody({ serviceDate: '2026-12-25' }))).status).toBe(204);
    expect((await a3(returnBody({ serviceDate: '2026-12-26' }))).status).toBe(400);
    expect((await a3(returnBody({ serviceDate: '2026-12-16' }))).status).toBe(400);
    now('2026-12-19T06:00:00+09:00');
    expect((await a3(body)).status).toBe(204);
    expect((await a3(returnBody())).status).toBe(400);
    expect(await counts()).toEqual([2, 2]);
  });

  it('AC-16 귀가 기록과 집계에 통행첩이나 가게로 이어지는 열이 없다', async () => {
    const { rows } = await db.query<{ t: string; c: string }>(
      `select table_name as t, column_name as c from information_schema.columns
       where table_schema = 'public' and table_name in ('return_records', 'report_rollup')
       order by table_name, ordinal_position`,
    );
    const of = (t: string) => rows.filter((r) => r.t === t).map((r) => r.c);
    expect(of('return_records')).toEqual([
      'id', 'idempotency_key', 'service_date', 'hub', 'region', 'leave_slot',
    ]);
    expect(of('report_rollup')).toEqual(['service_date', 'hub', 'region', 'leave_slot', 'n']);
    expect(await one(`select count(*)::int as n from pg_constraint where contype = 'f'`)).toBe(0);
    // 저장한 날짜나 시각이 있으면 비슷한 때에 만든 통행첩과 짝지을 수 있다
    const dates = await db.query(
      `select table_name as t, column_name as c from information_schema.columns
       where table_schema = 'public' and table_name in ('return_records', 'report_rollup')
         and (data_type = 'date' or data_type = 'interval' or data_type like 'time%')
       order by 1`,
    );
    expect(dates.rows).toEqual([
      { t: 'report_rollup', c: 'service_date' },
      { t: 'return_records', c: 'service_date' },
    ]);
  });
});

describe('귀가 기록 정리', () => {
  const inZone = (zone: string) => `${url}?options=${encodeURIComponent(`-c timezone=${zone}`)}`;

  it('영업일에서 30일째는 남기고 31일째부터 지운다. DB 세션 시간대와 상관없고 집계는 남는다', async () => {
    const days = ['2026-12-18', '2026-11-19', '2026-11-18', '2026-11-17', '2026-11-16'];
    // 같은 순간이 00:30에는 -12시간대에서 전날, 23:30에는 +14시간대에서 다음 날이다
    for (const at of ['2026-12-18T00:30:00+09:00', '2026-12-18T23:30:00+09:00']) {
      for (const zone of ['Asia/Seoul', 'Etc/GMT+12', 'Pacific/Kiritimati']) {
        await db.query('truncate return_records, report_rollup');
        for (const day of days) {
          await db.query(ROLLUP_SQL, [randomUUID(), day, 'konkuk', 'seongnam', 1390]);
        }
        expect(await cleanupDb(inZone(zone), new Date(at))).toEqual({ passes: 0, returns: 2 });
        const { rows } = await db.query(
          'select service_date::text as day from return_records order by 1 desc',
        );
        expect(rows.map((r) => r.day)).toEqual(days.slice(0, 3));
        expect(await counts()).toEqual([3, 5]);
      }
    }
  });

  it('AC-31 7일 뒤 영업일로 저장한 기록은 정리한 뒤에도 A5 범위에서 원본과 집계가 같다', async () => {
    // DB의 now()로 저장일을 남기는 코드라면 걸리도록, 저장은 진짜 지금 하고 32일 뒤로 옮겨 정리한다
    vi.useRealTimers();
    const base = serviceClock(new Date()).serviceDate;
    const save = async (serviceDate: string, region: RegionId, n: number) => {
      const bodies = Array.from({ length: n }, () => returnBody({ serviceDate, region }));
      const all = await Promise.all(bodies.map(a3));
      expect(all.every((r) => r.status === 204)).toBe(true);
    };
    await save(addDays(base, 7), 'seongnam', 11);
    await save(addDays(base, 7), 'hanam', 12);
    await save(addDays(base, 1), 'goyang', 10); // 31일이 지나 지워질 기록. A5 범위 밖이다

    const last = addDays(base, 32);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${last}T12:00:00+09:00`) });
    const removed = await cleanupDb(url, new Date());
    const { raw, rolled } = await sums(addDays(last, -27), last);
    expect(raw).toEqual(rolled);
    expect(rolled).toEqual([
      { hub: 'konkuk', region: 'hanam', n: 12 },
      { hub: 'konkuk', region: 'seongnam', n: 11 },
    ]);
    expect((await reportOf('konkuk')).returns).toEqual(raw.map((r) => ({ ...r, few: false })));
    expect(removed).toEqual({ passes: 0, returns: 10 });
  });
});

describe('A4 가게 QR', () => {
  it('같은 scanId를 동시에 여러 번 보내도 한 번만 센다', async () => {
    const body = qrBody();
    const all = await Promise.all(Array.from({ length: 10 }, () => a4(body)));
    expect(all.every((r) => r.status === 204)).toBe(true);
    expect(await one('select count(*)::int as n from qr_events')).toBe(1);
  });
});

describe('A5 리포트', () => {
  it('기록이 없으면 빈 목록이고 캐시는 60초다', async () => {
    const res = await a5('konkuk');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60');
    expect(await res.json()).toEqual({
      area: 'konkuk',
      updatedAt: '2026-12-18T23:10:00.000+09:00',
      returns: [],
      qrScans: { real: 0, demo: 0 },
    });
    expect((await reportOf('seoul')).qrScans).toBeNull();
  });

  it('AC-31 28개 영업일의 원본과 집계, A5의 방향별 합이 같다', async () => {
    const last = '2026-12-18';
    const regions: RegionId[] = ['seongnam', 'hanam', 'goyang'];
    // 범위 바로 앞날(28일 전)부터 오늘까지 매일 A3로 넣는다
    for (let back = 28; back >= 0; back--) {
      const serviceDate = addDays(last, -back);
      now(`${serviceDate}T23:10:00+09:00`);
      const bodies = regions.flatMap((region, i) =>
        Array.from({ length: i + 1 + (back % 3) }, (_, k) =>
          returnBody({
            serviceDate,
            region,
            hub: k % 2 ? 'hongdae' : 'konkuk',
            leaveMin: 1380 + k * 7,
          }),
        ),
      );
      const all = await Promise.all(bodies.map(a3));
      expect(all.every((r) => r.status === 204)).toBe(true);
    }
    // 아직 오지 않은 영업일은 합계에 들어가지 않는다
    expect((await a3(returnBody({ serviceDate: '2026-12-19' }))).status).toBe(204);

    const { raw, rolled } = await sums(addDays(last, -27), last);
    expect(raw).toHaveLength(6);
    expect(rolled).toEqual(raw);
    const total = raw.reduce((sum, r) => sum + r.n, 0);
    expect((await counts())[0]).toBeGreaterThan(total);

    const want = raw.map((r) =>
      r.n < 10 ? { ...r, n: null, few: true } : { ...r, few: false },
    );
    expect((await reportOf('seoul')).returns).toEqual(want);
    expect((await reportOf('konkuk')).returns).toEqual(want.filter((r) => r.hub === 'konkuk'));
  });

  it('AC-31 9건은 숫자를 숨기고, 다른 칸의 1건과 합치면 10건이다', async () => {
    await Promise.all(Array.from({ length: 9 }, () => a3(returnBody())));
    expect((await reportOf('konkuk')).returns).toEqual([
      { hub: 'konkuk', region: 'seongnam', n: null, few: true },
    ]);
    await a3(returnBody({ leaveMin: 1300 }));
    expect((await reportOf('konkuk')).returns).toEqual([
      { hub: 'konkuk', region: 'seongnam', n: 10, few: false },
    ]);
  });

  it('QR 진입은 실제와 시연을 나눠 최근 28개 영업일만 센다', async () => {
    const add = (shop: string, demo: boolean, at: string) =>
      db.query('insert into qr_events values ($1, $2, $3, $4)', [randomUUID(), shop, demo, at]);
    // 12월 18일까지의 28개 영업일은 11월 21일 04:00에 시작한다
    await add('konkuk-a', false, '2026-11-21T03:59:59+09:00');
    await add('konkuk-a', false, '2026-11-21T04:00:00+09:00');
    await add('konkuk-b', true, '2026-12-18T20:00:00+09:00');
    await add('konkuk-a', true, '2026-12-18T21:00:00+09:00');
    // 18일 영업일은 19일 04:00에 끝난다
    await add('konkuk-a', false, '2026-12-19T03:59:59.999+09:00');
    await add('konkuk-a', false, '2026-12-19T04:00:00+09:00');
    await add('konkuk-b', false, '2026-12-19T04:00:00+09:00');
    await add('konkuk-b', true, '2026-12-20T12:00:00+09:00');
    expect((await reportOf('konkuk')).qrScans).toEqual({ real: 2, demo: 2 });
    // 자정이 지나도 04:00 전에는 같은 영업일이고, 04:00에 범위가 하루 밀린다
    now('2026-12-19T03:59:59+09:00');
    expect((await reportOf('konkuk')).qrScans).toEqual({ real: 2, demo: 2 });
    now('2026-12-19T04:00:00+09:00');
    expect((await reportOf('konkuk')).qrScans).toEqual({ real: 3, demo: 2 });
  });
});

describe('DB 명령', () => {
  it('db:init은 표가 이미 있으면 그대로 둔다', async () => {
    await a1(passBody());
    expect(await initDb(url)).toBe(false);
    expect(await passCount()).toBe(1);
  });

  it('db:cleanup은 만료 7일이 지난 통행첩만 지운다', async () => {
    vi.useRealTimers(); // DB의 now()와 맞춘다
    for (let i = 0; i < 2; i++) expect((await a1(passBody())).status).toBe(201);
    // 먼저 만든 행은 기한을 1분 넘기고, 나중 행은 1시간 남긴다
    await db.query(
      `update passes set expires_at = now() - case when id = (select min(id) from passes)
         then interval '7 days 1 minute' else interval '6 days 23 hours' end`,
    );
    expect(await cleanupDb(url)).toEqual({ passes: 1, returns: 0 });
    expect(await passCount()).toBe(1);
  });
});
