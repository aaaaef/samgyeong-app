import { Pool } from 'pg';

/** DB가 응답하지 않을 때 요청을 붙잡아 두는 한도 */
export const CONNECT_TIMEOUT_MS = 2000;
export const QUERY_TIMEOUT_MS = 4000;

// 개발 서버가 코드를 다시 읽어도 연결 묶음을 새로 만들지 않는다
const holder = globalThis as typeof globalThis & { samgyeongPool?: Pool };

function getPool(): Pool {
  if (holder.samgyeongPool) return holder.samgyeongPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL이 없다');
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    // 서버 설정(statement_timeout)은 연결 중계기가 거절할 수 있어 클라이언트에서 끊는다.
    // 끊긴 뒤 DB에서 저장이 끝나더라도 같은 키로 다시 보내면 한 번만 남는다.
    query_timeout: QUERY_TIMEOUT_MS,
  });
  // 쉬던 연결이 끊겼을 때 프로세스가 죽지 않게 한다. 다음 요청은 새로 연결한다
  pool.on('error', (error) => logFailure('db 연결', error));
  holder.samgyeongPool = pool;
  return pool;
}

export async function query<Row extends object>(text: string, params: unknown[]): Promise<Row[]> {
  return (await getPool().query<Row>(text, params)).rows;
}

/** 다음 조회 때 DATABASE_URL을 다시 읽는다. 검사에서 쓴다 */
export async function closePool(): Promise<void> {
  const pool = holder.samgyeongPool;
  holder.samgyeongPool = undefined;
  await pool?.end();
}

/**
 * 어디서 어떤 종류의 오류가 났는지만 남긴다. DB 오류의 message와 detail에는 요청의 키가
 * 들어갈 수 있고, 그러면 귀가 기록과 통행첩을 시각으로 이을 수 있으므로 쓰지 않는다 (AC-16).
 */
export function logFailure(where: string, error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  const name = error instanceof Error ? error.name : 'unknown';
  console.error(`[서버 오류] ${where}: ${name}${typeof code === 'string' ? ` ${code}` : ''}`);
}
