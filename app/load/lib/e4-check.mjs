// 대조. 원본을 직접 센 값과 집계표의 합이 같은지 본다. 10건 미만을 숨기기 전의 값으로 한다.
import { reportQueries } from './e4-app.mjs';

export const AREAS = ['seoul', 'konkuk'];

/** 두 조회의 결과를 양쪽에서 뺀다. 두 수가 모두 0이어야 같다 */
async function diff(client, { raw, rollup, params }) {
  const { rows } = await client.query(
    `with raw as (${raw}), rolled as (${rollup})
     select (select count(*) from (select * from raw except all select * from rolled) a)::int as "rawOnly",
            (select count(*) from (select * from rolled except all select * from raw) b)::int as "rollupOnly",
            (select count(*) from raw)::int as "rawGroups", (select count(*) from rolled)::int as "rollupGroups",
            (select coalesce(sum(n), 0) from raw)::int as "rawSum", (select coalesce(sum(n), 0) from rolled)::int as "rollupSum",
            (select count(*) from raw where n < 10)::int as "under10"`,
    params,
  );
  return { ...rows[0], same: rows[0].rawOnly === 0 && rows[0].rollupOnly === 0 };
}

export async function compare(client, today) {
  const out = [];
  for (const area of AREAS) {
    const q = await reportQueries(area, today);
    out.push({ area, from: q.params[0], to: q.params[1], ...(await diff(client, q)) });
  }
  return out;
}

/** 다르면 여기서 멈춘다. 재는 명령이 모두 먼저 부른다 */
export async function mustMatch(client, today) {
  const result = await compare(client, today);
  const bad = result.filter((r) => !r.same);
  if (bad.length) {
    throw new Error(`원본과 집계표가 다르다(${bad.map((r) => `${r.area}: 원본에만 ${r.rawOnly}줄, 집계표에만 ${r.rollupOnly}줄`).join(', ')}). 재지 않고 멈춘다`);
  }
  if (result.some((r) => r.rawSum === 0)) throw new Error('범위 안에 자료가 없다. 재지 않고 멈춘다');
  return result;
}

/**
 * 일부러 어긋나게 하고 대조가 잡아내는지 본다. 늘 되돌린다.
 * 건대에서 가장 작은 묶음을 건드려, 화면에서 '10건 미만'으로 가려질 만한 작은 차이도 잡는지 본다.
 */
export async function tamper(client, today) {
  const { params: [from, to] } = await reportQueries('konkuk', today);
  const { rows: [small] } = await client.query(
    `select region, sum(n)::int as n from report_rollup where hub = 'konkuk' and service_date between $1 and $2 group by 1 order by 2, 1 limit 1`,
    [from, to],
  );
  const oneRaw = (where) => `(select min(id) from return_records where hub = 'konkuk' and region = $1 and ${where})`;
  const inRange = 'service_date between $2 and $3';
  const cases = [
    ['집계표의 한 칸에 1을 더함', true,
      `update report_rollup r set n = r.n + 1 from (select * from report_rollup where hub = 'konkuk' and region = $1 and ${inRange} order by service_date, leave_slot limit 1) x
       where (r.service_date, r.hub, r.region, r.leave_slot) = (x.service_date, x.hub, x.region, x.leave_slot)`, [small.region, from, to]],
    ['범위 안의 원본 한 건을 지움', true, `delete from return_records where id = ${oneRaw(inRange)}`, [small.region, from, to]],
    ['원본 한 건의 날짜를 범위 바로 앞날로 옮김', true,
      `update return_records set service_date = $2::date - 1 where id = ${oneRaw(inRange)}`, [small.region, from, to]],
    ['범위 밖의 원본 한 건을 지움', false, `delete from return_records where id = ${oneRaw('service_date < $2')}`, [small.region, from]],
  ];
  const out = [];
  for (const [name, shouldCatch, text, params] of cases) {
    await client.query('begin');
    try {
      const { rowCount } = await client.query(text, params);
      if (rowCount !== 1) throw new Error(`한 건만 어긋나게 해야 하는데 ${rowCount}건이 바뀌었다: ${name}`);
      const areas = await compare(client, today);
      const caught = areas.map((r) => !r.same);
      out.push({ name, shouldCatch, caught, ok: caught.every((c) => c === shouldCatch), areas });
    } finally {
      await client.query('rollback');
    }
  }
  return { smallest: small, cases: out };
}
