// 명세 9번 '보관': 통행첩은 만료 7일 뒤, 귀가 원 기록은 영업일에서 30일이
// 지나면(한국 날짜 기준) 지운다. 정확히 30일째인 행은 남긴다. 집계표는 남긴다.
import { pathToFileURL } from 'node:url';
import pg from 'pg';

/**
 * @param {string | undefined} url
 * @param {Date} now 지금으로 볼 시각
 * @returns {Promise<{ passes: number, returns: number }>} 지운 행 수
 */
export async function cleanupDb(url, now = new Date()) {
  if (!url) throw new Error('DATABASE_URL이 없다. app/.env.local을 확인한다');
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const passes = await client.query(
      `delete from passes where expires_at < $1::timestamptz - interval '7 days'`,
      [now],
    );
    const returns = await client.query(
      `delete from return_records
       where service_date < ($1::timestamptz at time zone 'Asia/Seoul')::date - 30`,
      [now],
    );
    return { passes: passes.rowCount ?? 0, returns: returns.rowCount ?? 0 };
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = await cleanupDb(process.env.DATABASE_URL);
  console.log(`통행첩 ${n.passes}개, 귀가 원 기록 ${n.returns}개를 지웠다`);
}
