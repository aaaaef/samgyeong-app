// DATABASE_URL의 DB에 표를 만든다. 이미 있는 표는 건드리지 않는다.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const schema = readFileSync(new URL('./001_init.sql', import.meta.url), 'utf8');

/** @param {string | undefined} url @returns {Promise<boolean>} 새로 만들었으면 true */
export async function initDb(url) {
  if (!url) throw new Error('DATABASE_URL이 없다. app/.env.local을 확인한다');
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const { rows } = await client.query(
      `select count(*)::int as n from unnest($1::text[]) t(name) where to_regclass(t.name) is not null`,
      [['passes', 'return_records', 'qr_events', 'report_rollup']],
    );
    if (rows[0].n === 4) return false;
    if (rows[0].n > 0) throw new Error(`표 4개 중 ${rows[0].n}개만 있다. 다른 DB가 아닌지 확인한다`);
    // 중간에 실패하면 하나도 남지 않는다
    await client.query(`begin;\n${schema}\ncommit;`);
    return true;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const made = await initDb(process.env.DATABASE_URL);
  console.log(made ? '표 4개를 만들었다' : '표 4개가 이미 있어 그대로 두었다');
}
