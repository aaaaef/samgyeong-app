// 검사가 켠 서버와 같은 DB를 읽어 저장 건수를 센다. localhost의 시험용 DB에만 쓴다.
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { BUFFER, lastOf, type Hub, type Station } from './oracle';

try {
  process.loadEnvFile('.env.local');
} catch {
  // 환경 변수로 준 DATABASE_URL을 쓴다
}
export const databaseUrl = new URL(process.env.DATABASE_URL ?? 'postgres://localhost:5432/samgyeong_t6');
if (!['localhost', '127.0.0.1'].includes(databaseUrl.hostname)) throw new Error('localhost DB에만 쓴다');

let open: Pool | null = null;
export async function rows(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  open ??= new Pool({ connectionString: databaseUrl.href, max: 2 });
  return (await open.query(sql, params)).rows;
}
export async function closeDb(): Promise<void> {
  await open?.end();
  open = null;
}

export async function savedPasses(keys: readonly string[]): Promise<Record<string, number>> {
  const found = await rows(
    'select idempotency_key::text as key, count(*)::int as n from passes where idempotency_key = any($1::uuid[]) group by 1',
    [keys],
  );
  return Object.fromEntries(keys.map((k) => [k, (found.find((r) => r.key === k)?.n as number) ?? 0]));
}

/** 원하는 영업일과 만료로 통행첩을 하나 넣는다 */
export async function putPass(options: {
  hub: Hub;
  members: Station[];
  walk: number;
  date: string;
  isDemo: boolean;
  expiresAt: Date;
}): Promise<string> {
  const token = randomBytes(16).toString('base64url');
  const members = options.members.map((station) => {
    const lastMin = lastOf(options.hub, station)!;
    return { station, lastMin, leaveMin: lastMin - options.walk - BUFFER };
  });
  await rows(
    `insert into passes (token, idempotency_key, hub, service_date, walk_min, members, group_leave_min, is_demo, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      token, randomUUID(), options.hub, options.date, options.walk, JSON.stringify(members),
      Math.min(...members.map((m) => m.leaveMin)), options.isDemo, options.expiresAt,
    ],
  );
  return token;
}
