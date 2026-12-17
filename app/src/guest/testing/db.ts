import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import type { Pass } from '@/contract/types';

// 화면 검사가 켠 서버와 같은 DB를 본다. 값을 지우지 않고, 자기가 만든 줄만 고친다
try {
  process.loadEnvFile('.env.local');
} catch {
  // 환경 변수로 준 DATABASE_URL을 쓴다
}
const host = new URL(process.env.DATABASE_URL ?? 'postgres://localhost').hostname;
if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('검사는 localhost DB에만 쓴다');

// 한 작업자가 여러 검사 파일을 이어서 돌린다. 앞 파일이 닫은 연결을 뒤 파일이 쓰지 않게 다시 연다
let open: Pool | null = null;
const pool = {
  query: (text: string, params: unknown[]) =>
    (open ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 2 })).query(text, params),
};
export async function closeDb(): Promise<void> {
  await open?.end();
  open = null;
}

export async function count(table: 'passes' | 'return_records', key: string): Promise<number> {
  const { rows } = await pool.query(
    `select count(*)::int as n from ${table} where idempotency_key = $1`,
    [key],
  );
  return rows[0].n;
}

/**
 * 원하는 영업일과 만료로 통행첩을 넣는다. 건대, 도보 5분, 대화(23:08)와 서현(23:11).
 * 만료를 정하지 않으면 화면 시계를 며칠 옮기는 검사에서도 남아 있게 30일로 둔다.
 */
export async function insertPass(
  options: { serviceDate?: string; isDemo?: boolean; expiresInMs?: number } = {},
): Promise<string> {
  const token = randomBytes(16).toString('base64url');
  const members: Pass['members'] = [
    { station: 'seohyeon', lastMin: 1411, leaveMin: 1391 },
    { station: 'daehwa', lastMin: 1408, leaveMin: 1388 },
  ];
  await pool.query(
    `insert into passes (token, idempotency_key, hub, service_date, walk_min, members,
       group_leave_min, is_demo, expires_at)
     values ($1, $2, 'konkuk', $3, 5, $4, 1388, $5, $6)`,
    [
      token,
      randomUUID(),
      options.serviceDate ?? '2026-12-18',
      JSON.stringify(members),
      options.isDemo ?? true,
      new Date(Date.now() + (options.expiresInMs ?? 30 * 24 * 3_600_000)),
    ],
  );
  return token;
}

export async function setExpiry(token: string, at: Date): Promise<void> {
  await pool.query('update passes set expires_at = $2 where token = $1', [token, at]);
}

export async function expiryOf(token: string): Promise<Date> {
  const { rows } = await pool.query('select expires_at from passes where token = $1', [token]);
  return rows[0].expires_at;
}

/**
 * 이 통행첩을 읽을 때만 서버가 실패하게 한다. DB를 멈추지 않고 '일시 오류'를 만든다.
 * 되돌리는 함수를 준다.
 */
export async function breakPass(token: string): Promise<() => Promise<void>> {
  const { rows } = await pool.query('select members from passes where token = $1', [token]);
  await pool.query(`update passes set members = '[null]' where token = $1`, [token]);
  return async () => {
    await pool.query('update passes set members = $2 where token = $1', [
      token,
      JSON.stringify(rows[0].members),
    ]);
  };
}
