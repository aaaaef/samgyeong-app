// E4 전용 PostgreSQL. 자료를 다음 실행에서도 쓰므로 E6의 DB와 다른 폴더에 두고, 명령이 끝나면 끄기만 한다.
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { initDb } from '../../db/init.mjs';
import { assertTestDb, DB_NAME, DB_PORT, DB_URL, portInUse } from './guard.mjs';
import { HOME, run } from './postgres.mjs';

const DATA = join(HOME, 'pg-e4');
const LOG = join(HOME, 'postgres-e4.log');
/** 이 실험이 만든 폴더라는 표시. 표시가 없는 폴더는 켜지도 지우지도 않는다 */
const MARK = join(DATA, 'made-by-e4');
const ADMIN_URL = `postgres://postgres@127.0.0.1:${DB_PORT}/postgres`;
/** 많이 넣다가 꺼졌으면 다시 켤 때 로그를 적용하느라 오래 걸린다 */
const WAIT_S = '300';

export async function connectDb(name = 'e4', url = DB_URL) {
  const client = new pg.Client({ connectionString: url, application_name: name, connectionTimeoutMillis: 5000 });
  client.on('error', () => {}); // DB를 끄면 끊긴다. 하던 조회는 따로 실패한다
  await client.connect();
  return client;
}

/** 답하는 DB가 이 실험이 만든 것인지 DB에게 묻는다. 넣기와 지우기 바로 앞에서도 부른다 */
export async function assertOurs(client, name = DB_NAME) {
  assertTestDb(DB_URL);
  const { rows } = await client.query(`select current_setting('data_directory') as dir, current_database() as name`);
  if (resolve(rows[0].dir) !== resolve(DATA) || rows[0].name !== name) {
    throw new Error(`${DB_PORT}에서 다른 DB가 답한다. 건드리지 않고 멈춘다`);
  }
}

const startServer = () => run('pg_ctl.exe', ['start', '-D', DATA, '-l', LOG, '-w', '-t', WAIT_S]);

/** 켠다. create면 없을 때 새로 만든다 */
export async function openDb({ create = false } = {}) {
  assertTestDb(DB_URL);
  if (existsSync(DATA)) {
    if (!existsSync(MARK)) throw new Error('E4 폴더에 이 스크립트가 만들지 않은 DB가 있다. 건드리지 않고 멈춘다');
  } else if (!create) {
    throw new Error('E4 자료가 없다. 먼저 seed를 실행한다');
  }
  if (await portInUse(DB_PORT)) {
    // 앞 실행이 강제로 꺼져 남긴 우리 DB면 이어 쓴다. 다른 DB면 여기서 멈춘다
    const left = await connectDb('e4', ADMIN_URL).catch(() => {
      throw new Error(`${DB_PORT} 포트를 다른 프로그램이 쓰고 있다`);
    });
    try {
      await assertOurs(left, 'postgres');
    } finally {
      await left.end();
    }
  } else {
    if (!existsSync(DATA)) {
      mkdirSync(HOME, { recursive: true });
      rmSync(LOG, { force: true });
      await run('initdb.exe', ['-D', DATA, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C']);
      writeFileSync(MARK, '');
      // 성능 설정은 기본값 그대로 둔다. 기록에는 요청 내용이 남지 않게 한다
      appendFileSync(
        join(DATA, 'postgresql.conf'),
        `\nlisten_addresses = '127.0.0.1'\nport = ${DB_PORT}\nlog_min_error_statement = panic\nlog_error_verbosity = terse\n`,
      );
    }
    await startServer();
  }
  const admin = await connectDb('e4', ADMIN_URL);
  try {
    await assertOurs(admin, 'postgres');
    const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [DB_NAME]);
    if (rowCount === 0) await admin.query(`create database ${DB_NAME}`);
  } finally {
    await admin.end();
  }
  await initDb(DB_URL);
}

const stopServer = (mode) => run('pg_ctl.exe', ['stop', '-D', DATA, '-m', mode, '-w', '-t', WAIT_S]);

/** 끈다. 자료는 남긴다. 5433에서 도는 다른 DB에는 닿지 않는다(-D가 가리키는 서버만 끈다) */
export async function closeDb() {
  if (!existsSync(MARK) || !existsSync(join(DATA, 'postmaster.pid'))) return;
  await stopServer('fast');
}

/** DB의 메모리(shared_buffers)를 비운다. Windows가 파일을 기억하는 것은 비우지 못한다 */
export async function restartDb() {
  await stopServer('fast');
  await startServer();
}

/** 끄고 폴더째 지운다 */
export async function dropDb() {
  assertTestDb(DB_URL);
  if (!existsSync(DATA)) return false;
  if (!existsSync(MARK)) throw new Error('이 스크립트가 만들지 않은 폴더라 지우지 않는다');
  // 죽은 서버의 파일만 남았으면 끄기가 실패한다. 그때는 지우기만 하면 된다
  await closeDb().catch(() => {});
  if (await portInUse(DB_PORT)) throw new Error(`${DB_PORT}에서 DB가 아직 돈다. 폴더를 지우지 않는다`);
  rmSync(DATA, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  rmSync(LOG, { force: true });
  return true;
}

/** 넣어 둔 자료가 무엇인지. seed가 끝까지 끝났을 때만 있다 */
export async function readMeta(client) {
  const { rows: [t] } = await client.query(`select to_regclass('load_meta') is not null as ok`);
  const { rows } = t.ok
    ? await client.query(`select rows::int, to_char(today, 'YYYY-MM-DD') as today, seed, fingerprint from load_meta`)
    : { rows: [] };
  if (rows.length !== 1) throw new Error('넣어 둔 자료가 없다. 먼저 seed를 실행한다');
  return rows[0];
}
