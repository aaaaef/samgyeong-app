// 더미 자료. 같은 건수, 같은 '오늘'이면 언제 넣어도 같은 자료가 된다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BUFFER_MIN, HUBS, rankHubs, REGION_NAMES, SHOPS, STATIONS } from './e4-app.mjs';

export const SEED = 20261218;
/** 오늘까지 12주. 이 가운데 마지막 28일이 리포트의 범위다 */
const PAST_DAYS = 84;
/** 앱이 받는 앞날 7일. 리포트 범위의 끝 조건이 걸러 낼 것이 있게 한다 */
const FUTURE_DAYS = 7;
const FUTURE_SHARE = 0.01;
/** 금·토는 다른 날의 3배 (가정) */
const WEEKEND_WEIGHT = 3;
/** 비율을 나눠 담는 칸 수. 번호를 섞어 칸 하나를 고르면 비율대로 나온다 */
const RETURN_SLOTS = 100_000;
const PASS_SLOTS = 20_000;
/** 일행 수 1~4명 (가정) */
const PARTY = [0.2, 0.4, 0.25, 0.15];
/** 가게 QR로 만든 통행첩 비율, 번화가마다 가게 수 (가정). n번째 가게의 몫은 1/n에 비례한다 */
const SHOP_SHARE = 0.4;
export const SHOPS_PER_HUB = 40;

export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

/** total을 비율대로 정수로 나눈다. 합은 늘 total이다 */
export function share(weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (w / sum) * total);
  const out = exact.map(Math.floor);
  const order = exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const left = total - out.reduce((a, b) => a + b, 0);
  for (let k = 0; k < left; k++) out[order[k][1]]++;
  return out;
}

function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
function pick(rand, items, weightOf) {
  let left = rand() * items.reduce((sum, x) => sum + weightOf(x), 0);
  return items.find((x) => (left -= weightOf(x)) < 0) ?? items.at(-1);
}

/** 원자료의 이동 건수 가운데 앱이 받는 6곳 × 13개 귀가 지역. 나머지 지역은 앱이 저장을 거절하므로 넣지 않는다 */
export function sourcePairs() {
  const source = json('../../../data/pairs_city.json');
  const pairs = [];
  for (const [from, to, n] of source) {
    const hub = HUBS.find((h) => h.sourceName === from);
    // 원자료의 '인천 부평구', '인천 서해·검단(구 서구)'는 앱 이름 뒤에 글자가 더 붙어 있다
    const regions = Object.entries(REGION_NAMES).filter(([, name]) => to.startsWith(name));
    if (!hub || regions.length > 1) throw new Error(`모르는 구간: ${from} → ${to}`);
    if (regions.length === 1) pairs.push({ hub: hub.id, region: regions[0][0], n });
  }
  if (new Set(pairs.map((p) => `${p.hub}|${p.region}`)).size !== pairs.length) throw new Error('원자료에 같은 구간이 두 번 있다');
  const sum = (list) => list.reduce((s, n) => s + n, 0);
  return { pairs, covered: sum(pairs.map((p) => p.n)) / sum(source.map((r) => r[2])) };
}

/** 날짜별 건수. 앞날을 뺀 12주에서 28일의 몫은 '오늘'이 무슨 요일이든 1/3이다 */
export function dayCounts(rows, today, futureShare = FUTURE_SHARE) {
  const past = Array.from({ length: PAST_DAYS }, (_, i) => addDays(today, i + 1 - PAST_DAYS));
  const future = Array.from({ length: FUTURE_DAYS }, (_, i) => addDays(today, i + 1));
  const weight = (d) => ([5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) ? WEEKEND_WEIGHT : 1);
  const pastSum = past.reduce((s, d) => s + weight(d), 0);
  const counts = share(
    [...past.map((d) => (weight(d) / pastSum) * (1 - futureShare)), ...future.map(() => futureShare / FUTURE_DAYS)],
    rows,
  );
  return [...past, ...future].map((date, i) => ({ date, rows: counts[i] }));
}

const timetable = json('../../public/data/timetable.v1.json');
const stationsIn = (region) => STATIONS.filter((s) => s.region === region);
/** 도보 5분(화면의 기본값)이 절반, 나머지는 0~20분에 고르게 (가정) */
const WALKS = Array.from({ length: 21 }, (_, walk) => ({ walk, p: walk === 5 ? 0.5 : 0.5 / 20 }));

/** 귀가 기록의 일어날 시각은 앱과 같이 '내 막차 − 도보 − 여유'를 10분 단위로 내린 값이다 */
function returnSlots(pairs) {
  const weights = new Map();
  for (const { hub, region, n } of pairs) {
    const stations = stationsIn(region).filter((s) => timetable.last[hub][s.id]);
    for (const s of stations) {
      for (const { walk, p } of WALKS) {
        const slot = Math.floor((timetable.last[hub][s.id].min - walk - BUFFER_MIN) / 10) * 10;
        const key = `${hub}|${region}|${slot}`;
        weights.set(key, (weights.get(key) ?? 0) + (n * p) / stations.length);
      }
    }
  }
  const counts = share([...weights.values()], RETURN_SLOTS);
  return [...weights.keys()].flatMap((key, i) => {
    const [hub, region, slot] = key.split('|');
    return Array(counts[i]).fill({ hub, region, slot: Number(slot) });
  });
}

/** 통행첩의 본보기. 시각은 앱의 계산(rankHubs)으로 만들어 앱이 실제로 읽을 수 있는 값이다 */
function passSlots(pairs) {
  const rand = random(SEED);
  const shops = Object.fromEntries(
    HUBS.map(({ id: hub }) => {
      const known = SHOPS.filter((s) => s.hub === hub);
      return [hub, Array.from({ length: SHOPS_PER_HUB }, (_, i) => ({
        id: known[i]?.id ?? `load-${hub}-${String(i + 1).padStart(2, '0')}`,
        walkMin: known[i]?.walkMin ?? 3 + Math.floor(rand() * 10),
        weight: 1 / (i + 1),
      }))];
    }),
  );
  const counts = share(pairs.map((p) => p.n), PASS_SLOTS);
  return pairs.flatMap(({ hub, region }, i) =>
    Array.from({ length: counts[i] }, () => {
      const size = pick(rand, [1, 2, 3, 4], (n) => PARTY[n - 1]);
      const regions = [region];
      while (regions.length < size) regions.push(pick(rand, pairs.filter((p) => p.hub === hub), (p) => p.n).region);
      const members = regions.map((r) => {
        const list = stationsIn(r).filter((s) => timetable.last[hub][s.id]);
        return list[Math.floor(rand() * list.length)].id;
      });
      const shop = rand() < SHOP_SHARE ? pick(rand, shops[hub], (s) => s.weight) : null;
      const walk = shop ? shop.walkMin : pick(rand, WALKS, (w) => w.p).walk;
      const result = rankHubs({ members, walkMin: walk, bufferMin: BUFFER_MIN }, timetable).find((r) => r.hub === hub);
      return {
        hub, shop: shop?.id ?? null, walk, leave: result.groupLeaveMin,
        members: result.members.map(({ station, lastMin, leaveMin }) => ({ station, lastMin, leaveMin })),
      };
    }),
  );
}

/** i번째 행이 고르는 칸. 실행 계획이나 순서가 달라져도 i마다 늘 같은 값이다 */
export const slotOf = (seed, size) => `((hashint8extended(i, ${seed}) & 9223372036854775807) % ${size})::int`;

/**
 * 원본 두 표와 집계표를 한 트랜잭션에서 비우고 다시 만든다. 중간에 멈추면 앞의 자료가 그대로 남는다.
 * 날짜가 이른 것부터 넣는다. 실제로도 날짜 순서로 쌓이고, 섞어 넣으면 원본 조회가 부당하게 느려진다.
 */
export async function seed(client, { rows, today, say }) {
  const times = {};
  const timed = async (name, run) => {
    const t = performance.now();
    await run();
    times[name] = (performance.now() - t) / 1000;
    say(`${name} ${times[name].toFixed(1)}초`);
  };
  const { pairs } = sourcePairs();
  const days = dayCounts(rows, today);
  /** 날마다 한 문장. 한 날 안의 순서는 아무래도 좋다 */
  const perDay = async (text) => {
    let from = 1;
    let told = Date.now();
    for (const { date, rows: n } of days) {
      if (n > 0) await client.query(text, [date, from, from + n - 1]);
      from += n;
      if (Date.now() - told > 15_000) {
        say(`  ${(from - 1).toLocaleString('en')}건`);
        told = Date.now();
      }
    }
  };

  await client.query('begin');
  try {
    await client.query('truncate passes, return_records, report_rollup restart identity');
    await client.query('drop table if exists load_meta');
    await client.query(`create temp table seed_return (k int primary key, hub text, region text, slot smallint) on commit drop`);
    await client.query(
      `insert into seed_return select (o - 1)::int, v->>'hub', v->>'region', (v->>'slot')::smallint
       from jsonb_array_elements($1::jsonb) with ordinality t(v, o)`,
      [JSON.stringify(returnSlots(pairs))],
    );
    await client.query(
      `create temp table seed_pass (k int primary key, hub text, shop text, walk smallint, leave smallint, members jsonb) on commit drop`,
    );
    await client.query(
      `insert into seed_pass select (o - 1)::int, v->>'hub', v->>'shop', (v->>'walk')::smallint, (v->>'leave')::smallint, v->'members'
       from jsonb_array_elements($1::jsonb) with ordinality t(v, o)`,
      [JSON.stringify(passSlots(pairs))],
    );
    await client.query('analyze seed_return');
    await client.query('analyze seed_pass');

    await timed('귀가 기록 넣기', () =>
      perDay(
        `insert into return_records (idempotency_key, service_date, hub, region, leave_slot)
         select md5('return:${SEED}:' || i)::uuid, $1::date, s.hub, s.region, s.slot
         from generate_series($2::bigint, $3::bigint) i join seed_return s on s.k = ${slotOf(SEED, RETURN_SLOTS)}`,
      ));
    await timed('집계표 만들기', () =>
      client.query(
        `insert into report_rollup (service_date, hub, region, leave_slot, n)
         select service_date, hub, region, leave_slot, count(*) from return_records group by 1, 2, 3, 4`,
      ));
    await timed('통행첩 넣기', () =>
      perDay(
        `insert into passes (token, idempotency_key, hub, shop_id, service_date, walk_min, members, group_leave_min, expires_at, created_at)
         select rtrim(translate(encode(decode(md5('token:${SEED}:' || i), 'hex'), 'base64'), '+/', '-_'), '='),
                md5('pass:${SEED}:' || i)::uuid, s.hub, s.shop, $1::date, s.walk, s.members, s.leave,
                ($1::date + 1 + time '06:00') at time zone 'Asia/Seoul',
                ($1::date + time '18:00' + make_interval(secs => ${slotOf(SEED + 2, 18_000)})) at time zone 'Asia/Seoul'
         from generate_series($2::bigint, $3::bigint) i join seed_pass s on s.k = ${slotOf(SEED + 1, PASS_SLOTS)}`,
      ));
    await timed('자료 지문 만들기', async () => {
      // 순서와 상관없는 합이다. 다시 넣은 자료가 앞의 것과 같은지 본다
      const { rows: [f] } = await client.query(
        `select (select sum(hashtextextended(concat_ws('|', idempotency_key, service_date, hub, region, leave_slot), 0)::numeric) from return_records)::text as a,
                (select sum(hashtextextended(concat_ws('|', token, idempotency_key, hub, shop_id, service_date, walk_min, members, group_leave_min, extract(epoch from created_at)), 0)::numeric) from passes)::text as b`,
      );
      const fingerprint = createHash('sha256').update(`${f.a}|${f.b}`).digest('hex').slice(0, 12);
      await client.query(`create table load_meta (rows bigint, today date, seed int, fingerprint text)`);
      await client.query('insert into load_meta values ($1, $2, $3, $4)', [rows, today, SEED, fingerprint]);
    });
    await timed('커밋', () => client.query('commit'));
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
  // 평소에는 DB가 저절로 하는 정리다. 재는 도중에 시작되지 않게 미리 끝낸다
  await timed('정리(vacuum analyze, checkpoint)', async () => {
    await client.query('vacuum (analyze) passes, return_records, report_rollup');
    await client.query('checkpoint');
  });
  return times;
}

/** 넣은 자료를 다시 읽어 원자료와 견준다 */
export async function describeSeed(client) {
  const { pairs, covered } = sourcePairs();
  const get = async (text) => (await client.query(text)).rows;
  const total = pairs.reduce((s, p) => s + p.n, 0);
  const compare = (rows, keyOf) => {
    const got = new Map(rows.map((r) => [r.key, r.n]));
    const all = rows.reduce((s, r) => s + r.n, 0);
    const want = new Map();
    for (const p of pairs) want.set(keyOf(p), (want.get(keyOf(p)) ?? 0) + p.n);
    if (rows.some((r) => !want.has(r.key))) throw new Error('원자료에 없는 구간이 들어갔다');
    return [...want].map(([key, n]) => {
      const source = (n / total) * 100;
      const dummy = ((got.get(key) ?? 0) / all) * 100;
      return { key, n: got.get(key) ?? 0, source, dummy, diff: dummy - source };
    });
  };
  const cells = await get(`select hub || '|' || region as key, count(*)::int as n from return_records group by 1`);
  const by = (part) => {
    const sums = new Map();
    for (const c of cells) sums.set(c.key.split('|')[part], (sums.get(c.key.split('|')[part]) ?? 0) + c.n);
    return [...sums].map(([key, n]) => ({ key, n }));
  };
  const shops = await get(`select shop_id, count(*)::int as n from passes where shop_id is not null group by 1 order by 2 desc, 1`);
  const shopTotal = shops.reduce((s, r) => s + r.n, 0);
  return {
    covered,
    counts: (await get(`select (select count(*) from return_records)::int as returns, (select count(*) from passes)::int as passes,
      (select count(*) from report_rollup)::int as rollup, (select coalesce(sum(n), 0) from report_rollup)::int as "rollupSum"`))[0],
    hubs: compare(by(0), (p) => p.hub),
    regions: compare(by(1), (p) => p.region),
    pairs: compare(cells, (p) => `${p.hub}|${p.region}`),
    passHubs: compare(await get('select hub as key, count(*)::int as n from passes group by 1'), (p) => p.hub),
    shops: { used: shops.length, passes: shopTotal, top: shops.slice(0, 12), top12Share: (shops.slice(0, 12).reduce((s, r) => s + r.n, 0) / shopTotal) * 100 },
    sizes: await sizes(client),
  };
}

export async function sizes(client) {
  const { rows } = await client.query(
    `select c.relname as name, c.relkind as kind, pg_total_relation_size(c.oid)::float8 as total,
            case when c.relkind = 'r' then pg_table_size(c.oid) else pg_relation_size(c.oid) end::float8 as own
     from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'i')
       and (c.relname ~ '^(passes|return_records|report_rollup)') order by coalesce((select indrelid from pg_index where indexrelid = c.oid), c.oid), c.relkind desc, 1`,
  );
  return rows;
}

/** 넣기 전에 보여 줄 어림. 1만 건을 넣어 잰 한 건당 크기로 셈한다. 트랜잭션 로그는 기본 설정의 한도(1GB)에 여유를 둔다 */
const BYTES = { returns: 160, passes: 470 };
export const estimateGb = (rows) => (rows * (BYTES.returns + BYTES.passes)) / 2 ** 30 + Math.min(2, (rows * 1500) / 2 ** 30);
