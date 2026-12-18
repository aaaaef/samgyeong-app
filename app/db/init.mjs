// DATABASE_URL의 DB에 표를 만든다. 이미 있는 표는 건드리지 않는다. 여러 번 돌려도 된다.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
/** 파일마다 그 파일이 만드는 표. 표가 모두 있으면 그 파일은 건너뛴다 */
const STEPS = [
  { sql: read('./001_init.sql'), tables: ['passes', 'return_records', 'qr_events', 'report_rollup'] },
  { sql: read('./002_bell_pushes.sql'), tables: ['bell_pushes'] },
];

/** @param {string | undefined} url @returns {Promise<boolean>} 하나라도 새로 만들었으면 true */
export async function initDb(url) {
  if (!url) throw new Error('DATABASE_URL이 없다. app/.env.local을 확인한다');
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    let made = 0;
    for (const { sql, tables } of STEPS) {
      const { rows } = await client.query(
        `select count(*)::int as n from unnest($1::text[]) t(name) where to_regclass(t.name) is not null`,
        [tables],
      );
      if (rows[0].n === tables.length) continue;
      if (rows[0].n > 0) {
        throw new Error(`표 ${tables.length}개 중 ${rows[0].n}개만 있다. 다른 DB가 아닌지 확인한다`);
      }
      // 중간에 실패하면 이 파일의 표는 하나도 남지 않는다
      await client.query(`begin;\n${sql}\ncommit;`);
      made += tables.length;
    }
    return made > 0;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const made = await initDb(process.env.DATABASE_URL);
  console.log(made ? '없던 표를 만들었다' : '표가 이미 모두 있어 그대로 두었다');
}
