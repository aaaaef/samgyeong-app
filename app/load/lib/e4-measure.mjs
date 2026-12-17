// 리포트 조회 재기. 원본을 세는 쪽과 집계표를 읽는 쪽을 같은 자료, 같은 설정에서 잰다.
import { reportQueries } from './e4-app.mjs';
import { AREAS } from './e4-check.mjs';
import { assertOurs, connectDb, restartDb } from './e4-db.mjs';

const REPEAT = 3;
/** 원본에 유리한 색인. 두 조회가 표를 읽지 않고 색인만 읽어도 되게 한다. 어느 것을 쓸지는 DB가 고른다 */
const EXTRA = {
  e4_raw_date: '(service_date, hub, region)',
  e4_raw_hub: '(hub, service_date, region)',
};

export const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

const walk = (node) => [node, ...(node.Plans ?? []).flatMap(walk)];

/** EXPLAIN의 JSON에서 표에 적을 것만 뽑는다 */
function summarize(json) {
  const { Plan: root, 'Execution Time': exec, 'Planning Time': plan } = json;
  const nodes = walk(root);
  const scans = nodes.filter((n) => /Scan/.test(n['Node Type']) && (n['Relation Name'] || n['Index Name']));
  // 비트맵은 색인과 표를 나눠 읽는다. 행 수는 표를 읽은 쪽을 쓴다
  const main = scans.find((n) => n['Relation Name']) ?? scans[0];
  return {
    ms: exec,
    planMs: plan,
    scan: scans.map((n) => `${n['Parallel Aware'] ? 'Parallel ' : ''}${n['Node Type']}${n['Index Name'] ? ` (${n['Index Name']})` : ''}`).join(' ← '),
    workers: nodes.find((n) => n['Workers Launched'] !== undefined)?.['Workers Launched'] ?? 0,
    estRows: main['Plan Rows'],
    rows: main['Actual Rows'],
    loops: main['Actual Loops'],
    removed: main['Rows Removed by Filter'] ?? 0,
    heapFetches: main['Heap Fetches'] ?? null,
    groups: root['Actual Rows'],
    hit: root['Shared Hit Blocks'],
    read: root['Shared Read Blocks'],
  };
}

/** DB를 다시 켠 뒤 첫 조회, 예열 2번, 그다음 3번을 차례로 잰다 */
export async function measureOne({ text, params }) {
  await restartDb();
  const client = await connectDb();
  try {
    await assertOurs(client);
    const explain = async () => {
      const { rows } = await client.query(`explain (analyze, buffers, format json) ${text}`, params);
      return rows[0]['QUERY PLAN'][0];
    };
    const first = await explain();
    await explain();
    await explain();
    const warm = [];
    for (let i = 0; i < REPEAT; i++) warm.push(await explain());
    // EXPLAIN은 행마다 시각을 재느라 행이 많은 쪽이 더 느려진다. 그냥 조회해 받기까지도 잰다
    const plain = [];
    for (let i = 0; i < REPEAT; i++) {
      const t = performance.now();
      await client.query(text, params);
      plain.push(performance.now() - t);
    }
    const all = warm.map(summarize);
    const ms = median(all.map((r) => r.ms));
    return {
      first: summarize(first),
      warm: all.find((r) => r.ms === ms),
      warmMs: all.map((r) => r.ms),
      plainMs: plain,
      plainMedian: median(plain),
      plans: [first, ...warm],
    };
  } finally {
    await client.end();
  }
}

export async function measure(today, say) {
  const results = [];
  const run = async (area, source, label) => {
    const q = await reportQueries(area, today);
    const r = { area, source, label, text: q[source], params: q.params, ...(await measureOne({ text: q[source], params: q.params })) };
    results.push(r);
    say(`${area} ${label}: 첫 ${r.first.ms.toFixed(1)}ms, 예열 뒤 ${r.warm.ms.toFixed(1)}ms`);
  };
  const withClient = async (work) => {
    const client = await connectDb();
    try {
      await assertOurs(client);
      return await work(client);
    } finally {
      await client.end();
    }
  };
  const dropExtra = () =>
    withClient(async (c) => {
      for (const name of Object.keys(EXTRA)) await c.query(`drop index if exists ${name}`);
    });

  await dropExtra(); // 앞 실행이 중간에 멈춰 남겼을 수 있다
  const settings = await withClient(async (c) =>
    (await c.query(
      `select name, current_setting(name) as value from pg_settings
       where name in ('shared_buffers', 'work_mem', 'effective_cache_size', 'max_parallel_workers_per_gather', 'random_page_cost', 'fsync', 'synchronous_commit', 'wal_sync_method')
       union all select 'jit', case when pg_jit_available() then current_setting('jit') else '쓸 수 없음' end order by 1`,
    )).rows);
  for (const area of AREAS) {
    await run(area, 'raw', '원본, 지금 색인');
    await run(area, 'rollup', '집계표');
  }
  const extra = [];
  try {
    for (const [name, columns] of Object.entries(EXTRA)) {
      extra.push(await withClient(async (c) => {
        const t = performance.now();
        await c.query(`create index ${name} on return_records ${columns}`);
        const s = (performance.now() - t) / 1000;
        const { rows } = await c.query(`select pg_relation_size($1::regclass)::float8 as bytes`, [name]);
        say(`색인 ${name} 만들기 ${s.toFixed(1)}초`);
        return { name, columns, s, bytes: rows[0].bytes };
      }));
    }
    await withClient((c) => c.query('checkpoint'));
    for (const area of AREAS) await run(area, 'raw', '원본, 색인 더함');
  } finally {
    await dropExtra();
  }
  return { settings, results, extra };
}
