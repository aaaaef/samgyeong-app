// 건대 리포트의 QR 진입 횟수. 귀가 기록과 따로 넣고, 재고, 지운다.
import { randomUUID } from 'node:crypto';
import { HUBS, qrCountQuery, QR_SAVE_SQL, SHOPS } from './e4-app.mjs';
import { assertOurs, connectDb } from './e4-db.mjs';
import { measureOne } from './e4-measure.mjs';
import { CROWD, ROUNDS, SAVER, sumRuns, timeSaves } from './e4-save.mjs';
import { dayCounts, SEED, share, SHOPS_PER_HUB, slotOf, sourcePairs } from './e4-seed.mjs';

const INDEX = 'e4_qr_shop_time';
const SLOTS = 100_000;
/** 시연 QR의 몫 (가정) */
const DEMO_SHARE = 0.1;
const LABELS = { none: '지금 구조', index: '색인 더함' };

/**
 * two: 지금 앱은 등록된 두 가게의 QR만 받으므로 모든 기록이 두 가게의 것이다.
 * many: 여섯 번화가에 40곳씩으로 늘었을 때. 번화가의 몫은 원자료 비율, n번째 가게의 몫은 1/n에 비례한다.
 */
function shopSlots(kind) {
  const known = SHOPS.filter((s) => s.hub === 'konkuk').map((s) => s.id);
  if (kind === 'two') return Array.from({ length: SLOTS }, (_, i) => known[i % known.length]);
  const { pairs } = sourcePairs();
  const shops = HUBS.flatMap(({ id: hub }) => {
    const n = pairs.filter((p) => p.hub === hub).reduce((s, p) => s + p.n, 0);
    const ids = Array.from({ length: SHOPS_PER_HUB }, (_, i) =>
      (hub === 'konkuk' ? known[i] : undefined) ?? `load-${hub}-${String(i + 1).padStart(2, '0')}`);
    const harmonic = ids.reduce((s, _, i) => s + 1 / (i + 1), 0);
    return ids.map((id, i) => ({ id, weight: n / (i + 1) / harmonic }));
  });
  const counts = share(shops.map((s) => s.weight), SLOTS);
  return shops.flatMap((s, i) => Array(counts[i]).fill(s.id));
}

/** 시각이 이른 것부터 넣는다. 영업일마다 18:00부터 다음 날 04:00 직전까지 고르게 (가정) */
async function seedQr(client, { rows, today, shops }) {
  const started = performance.now();
  await assertOurs(client);
  await client.query('begin');
  try {
    await client.query('truncate qr_events');
    await client.query('create temp table seed_qr (k int primary key, shop text) on commit drop');
    await client.query('insert into seed_qr select (o - 1)::int, shop from unnest($1::text[]) with ordinality t(shop, o)', [shopSlots(shops)]);
    await client.query('analyze seed_qr');
    let from = 1;
    // created_at은 저장한 시각이므로 앞날의 것은 없다
    for (const { date, rows: n } of dayCounts(rows, today, 0)) {
      if (n === 0) continue;
      await client.query(
        `insert into qr_events (scan_id, shop_id, is_demo, created_at)
         select md5('qr:${SEED}:' || i)::uuid, s.shop, ${slotOf(SEED + 4, 1000)} < ${DEMO_SHARE * 1000},
                ($1::date + time '18:00') at time zone 'Asia/Seoul' + make_interval(secs => 36000.0 * (i - $2) / $4::int)
         from generate_series($2::bigint, $3::bigint) i join seed_qr s on s.k = ${slotOf(SEED + 3, SLOTS)} order by i`,
        [date, from, from + n - 1, n],
      );
      from += n;
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
  await client.query('vacuum (analyze) qr_events');
  await client.query('checkpoint');
  return (performance.now() - started) / 1000;
}

export async function dropQr(client) {
  await assertOurs(client);
  await client.query(`drop index if exists ${INDEX}`);
  await client.query('truncate qr_events');
}

const using = async (work) => {
  const client = await connectDb();
  try {
    await assertOurs(client);
    return await work(client);
  } finally {
    await client.end();
  }
};
async function makeIndex(client) {
  const t = performance.now();
  await client.query(`create index ${INDEX} on qr_events (shop_id, created_at)`);
  const s = (performance.now() - t) / 1000;
  await client.query('checkpoint');
  return s;
}

export async function measureQr({ rows, today, shops, saves }, say) {
  const query = await qrCountQuery(today);
  const s = await using((c) => seedQr(c, { rows, today, shops }));
  const [known, from, to] = query.params;
  const data = await using(async (c) => (await c.query(
    `select count(*)::int as total, count(*) filter (where created_at >= $2 and created_at < $3)::int as "inRange",
            count(*) filter (where shop_id = any($1))::int as two,
            count(*) filter (where shop_id = any($1) and created_at >= $2 and created_at < $3)::int as counted,
            pg_table_size('qr_events')::float8 as "tableBytes", pg_relation_size('qr_events_pkey')::float8 as "pkBytes" from qr_events`,
    [known, from, to],
  )).rows[0]);
  say(`QR ${rows.toLocaleString('en')}건 넣기 ${s.toFixed(1)}초`);

  const answer = () => using(async (c) => (await c.query(query.text, query.params)).rows[0]);
  const results = [];
  const run = async (kind) => {
    const r = { kind, label: LABELS[kind], ...(await measureOne(query)) };
    results.push(r);
    say(`${r.label}: 첫 ${r.first.ms.toFixed(1)}ms, 예열 뒤 ${r.warm.ms.toFixed(1)}ms`);
  };
  await run('none');
  const before = await answer();
  const index = { s: await using(makeIndex) };
  index.bytes = await using(async (c) => (await c.query('select pg_relation_size($1::regclass)::float8 as n', [INDEX])).rows[0].n);
  await run('index');
  index.answer = await answer();
  if (before.real !== index.answer.real || before.demo !== index.answer.demo || before.real + before.demo !== data.counted) {
    throw new Error('색인을 더하기 전과 뒤의 답이 다르다');
  }

  const main = await connectDb();
  const clients = await Promise.all(Array.from({ length: CROWD }, () => connectDb(SAVER)));
  const runs = [];
  const saveOne = (client, i) => client.query(QR_SAVE_SQL, [randomUUID(), known[i % known.length], false]);
  try {
    await Promise.all(clients.map(async (c) => { for (let i = 0; i < 20; i++) await saveOne(c, i); }));
    for (let round = 1; round <= ROUNDS; round++) {
      for (const kind of round % 2 ? ['none', 'index'] : ['index', 'none']) {
        await main.query(`drop index if exists ${INDEX}`);
        if (kind === 'index') await makeIndex(main);
        else await main.query('checkpoint'); // 색인을 만든 쪽과 같은 상태에서 시작한다
        for (const n of [1, CROWD]) {
          runs.push({ round, kind, n, ...(await timeSaves(main, clients.slice(0, n), saves, saveOne)) });
        }
      }
      say(`QR 저장 비용 ${round}/${ROUNDS}`);
    }
  } finally {
    await Promise.all([main, ...clients].map((c) => c.end()));
  }
  const table = [1, CROWD].flatMap((n) => Object.keys(LABELS).map((kind) => ({
    condition: n === 1 ? '한 번에 하나' : `동시에 ${n}개`, label: LABELS[kind], ...sumRuns(runs.filter((r) => r.n === n && r.kind === kind)),
  })));
  return { rows, shops, today, text: query.text, data: { s, ...data }, results, index, saves, runs, table };
}
