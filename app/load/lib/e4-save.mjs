// 저장할 때 집계표까지 올리는 비용. 귀가 기록 한 건을 한 문장으로 저장하고 커밋될 때까지 잰다.
import { randomUUID } from 'node:crypto';
import { SAVE_SQL } from './e4-app.mjs';
import { assertOurs, connectDb } from './e4-db.mjs';
import { median } from './e4-measure.mjs';
import { sleep } from './guard.mjs';
import { quantile } from './load-run.mjs';

export const ROUNDS = 3;
/** 앱 서버 하나의 DB 연결 최대 수와 같다 */
export const CROWD = 10;
export const SAVER = 'e4-save';

const CONDITIONS = [
  { name: '한 번에 하나, 여러 칸', clients: 1, oneCell: false },
  { name: `동시에 ${CROWD}개, 여러 칸`, clients: CROWD, oneCell: false },
  { name: `동시에 ${CROWD}개, 같은 칸`, clients: CROWD, oneCell: true },
];

/** 앞 실행이 더한 것을 치운다. seed가 넣은 행의 id는 1부터 rows까지다 */
export async function undoSaves(client, { rows, today }) {
  await assertOurs(client);
  await client.query('begin');
  try {
    const { rowCount } = await client.query('delete from return_records where id > $1', [rows]);
    if (rowCount > 0) {
      // 더한 기록은 모두 today의 것이다. 그날의 집계만 원본에서 다시 만든다
      await client.query('delete from report_rollup where service_date = $1', [today]);
      await client.query(
        `insert into report_rollup (service_date, hub, region, leave_slot, n)
         select service_date, hub, region, leave_slot, count(*) from return_records where service_date = $1 group by 1, 2, 3, 4`,
        [today],
      );
      await client.query(`select setval(pg_get_serial_sequence('return_records', 'id'), $1)`, [rows]);
    }
    await client.query('commit');
    if (rowCount > 0) await client.query('vacuum (analyze) return_records, report_rollup');
    return rowCount;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

/** 저장하는 연결들이 무엇을 기다리는지 20ms마다 본다 */
function watchWaits(client) {
  const seen = {};
  let samples = 0;
  let running = true;
  const done = (async () => {
    while (running) {
      const { rows } = await client.query(
        `select coalesce(wait_event_type || ':' || wait_event, '실행 중') as what, count(*)::int as n
         from pg_stat_activity where application_name = '${SAVER}' and state = 'active' group by 1`,
      );
      samples++;
      for (const { what, n } of rows) seen[what] = (seen[what] ?? 0) + n;
      await sleep(20);
    }
  })();
  return async () => {
    running = false;
    await done;
    return { samples, seen };
  };
}

/** 연결마다 하나씩 쉬지 않고 saves건을 저장한다. 한 건이 한 트랜잭션이다 */
export async function timeSaves(main, clients, saves, saveOne) {
  const times = [];
  const errors = {};
  let next = 0;
  const stopWatch = watchWaits(main);
  const start = performance.now();
  await Promise.all(clients.map(async (client) => {
    for (let i = next++; i < saves; i = next++) {
      const t = performance.now();
      try {
        const { rowCount } = await saveOne(client, i);
        if (rowCount !== 1) throw new Error('저장되지 않음');
        times.push(performance.now() - t);
      } catch (error) {
        const code = error.code ?? error.message;
        errors[code] = (errors[code] ?? 0) + 1;
      }
    }
  }));
  const s = (performance.now() - start) / 1000;
  const waits = await stopWatch();
  times.sort((a, b) => a - b);
  return { saves: times.length, errors, perSecond: times.length / s, p50: quantile(times, 0.5), p95: quantile(times, 0.95), max: times.at(-1) ?? null, waits };
}

/** 되풀이한 것을 한 줄로 모은다. 시간은 되풀이마다 낸 값의 중앙값이다 */
export function sumRuns(mine) {
  const seen = {};
  for (const { waits } of mine) for (const [what, n] of Object.entries(waits.seen)) seen[what] = (seen[what] ?? 0) + n;
  const all = Object.values(seen).reduce((a, b) => a + b, 0);
  const part = (test) => (all ? (100 * Object.entries(seen).filter(([w]) => test(w)).reduce((s, [, n]) => s + n, 0)) / all : 0);
  return {
    saves: mine.reduce((s, r) => s + r.saves, 0),
    failed: mine.reduce((s, r) => s + Object.values(r.errors).reduce((a, b) => a + b, 0), 0),
    p50: median(mine.map((r) => r.p50)), p95: median(mine.map((r) => r.p95)), max: Math.max(...mine.map((r) => r.max)),
    perSecond: median(mine.map((r) => r.perSecond)), p50s: mine.map((r) => r.p50), perSeconds: mine.map((r) => r.perSecond),
    lockPct: part((w) => w.startsWith('Lock:')), walPct: part((w) => /WAL|Wal/.test(w)), readPct: part((w) => w === 'IO:DataFileRead'), seen,
  };
}

export async function measureSaves(main, { today }, saves, say) {
  const cells = (await main.query(
    `select hub, region, leave_slot from report_rollup where service_date = $1 order by hashtext(hub || region || leave_slot)`,
    [today],
  )).rows;
  const top = (await main.query(
    `select hub, region, leave_slot from report_rollup where service_date = $1 order by n desc, hub, region, leave_slot limit 1`,
    [today],
  )).rows[0];
  const clients = await Promise.all(Array.from({ length: CROWD }, () => connectDb(SAVER)));
  const save = (client, kind, cell) =>
    client.query(SAVE_SQL[kind], [randomUUID(), today, cell.hub, cell.region, cell.leave_slot]);
  const runs = [];
  try {
    // 첫 연결과 첫 실행에 드는 시간을 뺀다
    for (const kind of ['raw', 'both']) await Promise.all(clients.map(async (c) => { for (let i = 0; i < 20; i++) await save(c, kind, cells[i % cells.length]); }));
    for (let round = 1; round <= ROUNDS; round++) {
      for (const condition of CONDITIONS) {
        // 먼저 재는 쪽이 유리하거나 불리하지 않게 되풀이마다 순서를 바꾼다
        for (const kind of round % 2 ? ['raw', 'both'] : ['both', 'raw']) {
          const r = await timeSaves(main, clients.slice(0, condition.clients), saves, (client, i) =>
            save(client, kind, condition.oneCell ? top : cells[i % cells.length]));
          runs.push({ round, condition: condition.name, kind, ...r });
        }
      }
      say(`저장 비용 ${round}/${ROUNDS}`);
    }
  } finally {
    await Promise.all(clients.map((c) => c.end()));
  }
  const table = CONDITIONS.flatMap(({ name }) =>
    ['raw', 'both'].map((kind) => ({
      condition: name, kind, ...sumRuns(runs.filter((r) => r.condition === name && r.kind === kind)),
    })));
  return { saves, hot: top, cells: cells.length, runs, table };
}
