// 실험 전용 PostgreSQL. 저장소 밖에 따로 만들고 127.0.0.1:5433에서만 듣는다.
// 5432에서 도는 평소 DB에는 명령도 연결도 보내지 않는다.
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { initDb } from '../../db/init.mjs';
import { assertTestDb, DB_NAME, DB_PORT, DB_URL, portInUse, sleep } from './guard.mjs';

const BIN = process.env.PG_BIN ?? 'C:\\Program Files\\PostgreSQL\\18\\bin';
export const HOME = join(process.env.LOCALAPPDATA ?? tmpdir(), 'samgyeong-load');
const DATA = join(HOME, 'pg');
const LOG = join(HOME, 'postgres.log');
/** 이 실험이 만든 폴더라는 표시. 표시가 없는 폴더는 지우지 않는다 */
const MARK = join(DATA, 'made-by-e6');

/** 연결 수를 셀 때 실험 스크립트의 연결을 빼기 위한 이름 */
const WATCHER = 'e6-watch';

export function run(exe, args) {
  return new Promise((done, fail) => {
    // pg_ctl이 띄운 postgres가 출력 통로를 물고 있으면 여기서 영원히 기다리게 되므로 잇지 않는다
    const child = spawn(join(BIN, exe), args, { stdio: 'ignore', windowsHide: true });
    child.on('error', fail);
    child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`${exe} 종료 코드 ${code}. 기록: ${'postgres.log'}`))));
  });
}

async function connectTo(url) {
  const client = new pg.Client({
    connectionString: url,
    application_name: WATCHER,
    connectionTimeoutMillis: 1000,
  });
  client.on('error', () => {}); // DB를 멈추면 끊긴다. 예상한 일이다
  await client.connect();
  return client;
}

export async function query(text, params = []) {
  const client = await connectTo(DB_URL);
  try {
    return (await client.query(text, params)).rows;
  } finally {
    await client.end().catch(() => {});
  }
}

/** 지금 5433에서 답하는 DB가 정말 이 실험이 만든 것인지 DB에게 묻는다 */
async function assertOurs() {
  assertTestDb(DB_URL);
  const [row] = await query(`select current_setting('data_directory') as dir, current_database() as name`);
  if (resolve(row.dir) !== resolve(DATA) || row.name !== DB_NAME) {
    throw new Error('5433에서 다른 DB가 답한다. 건드리지 않고 멈춘다');
  }
}

/** 새 클러스터를 만들어 켠다. 앞 실행이 중간에 죽어 남긴 것이 있으면 치우고 시작한다 */
export async function createCluster() {
  assertTestDb(DB_URL);
  if (existsSync(DATA)) {
    if (!existsSync(MARK)) throw new Error('실험 폴더에 이 스크립트가 만들지 않은 DB가 있다. 지우지 않고 멈춘다');
    await destroyCluster();
  }
  if (await portInUse(DB_PORT)) throw new Error(`${DB_PORT} 포트를 다른 프로그램이 쓰고 있다`);
  mkdirSync(HOME, { recursive: true });
  rmSync(LOG, { force: true });
  await run('initdb.exe', ['-D', DATA, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C']);
  writeFileSync(MARK, '');
  // 성능 설정은 기본값 그대로 둔다. 기록에는 요청 내용이 남지 않게 한다
  appendFileSync(
    join(DATA, 'postgresql.conf'),
    `\nlisten_addresses = '127.0.0.1'\nport = ${DB_PORT}\nlog_min_error_statement = panic\nlog_error_verbosity = terse\n`,
  );
  await startDb();
  const admin = await connectTo(`postgres://postgres@127.0.0.1:${DB_PORT}/postgres`);
  try {
    const { rows } = await admin.query(`select current_setting('data_directory') as dir`);
    if (resolve(rows[0].dir) !== resolve(DATA)) throw new Error('5433에서 다른 DB가 답한다');
    await admin.query(`create database ${DB_NAME}`);
  } finally {
    await admin.end();
  }
  await initDb(DB_URL);
  await assertOurs();
}

const startDb = () => run('pg_ctl.exe', ['start', '-D', DATA, '-l', LOG, '-w', '-t', '60']);

export async function emptyTables() {
  await assertOurs();
  await query('truncate passes, return_records, report_rollup, qr_events restart identity');
}

/**
 * DB를 갑자기 죽이고, 완전히 꺼진 때부터 outageMs 뒤에 다시 켠다.
 * @returns 시각은 모두 실제 시각(ms). ready는 새 연결로 조회가 처음 성공한 때
 */
export async function outage(outageMs, { onDown = () => {}, onStart = () => {}, onReady = () => {} } = {}) {
  await assertOurs();
  const times = { stop: Date.now(), down: 0, start: 0, ready: 0 };
  await run('pg_ctl.exe', ['stop', '-D', DATA, '-m', 'immediate', '-w', '-t', '30']);
  times.down = Date.now();
  onDown(times);
  await sleep(outageMs);
  times.start = Date.now();
  onStart(times);
  const started = startDb();
  while (times.ready === 0) {
    try {
      await query('select 1 from passes limit 1');
      times.ready = Date.now();
    } catch {
      if (Date.now() - times.start > 60_000) throw new Error('DB가 60초 안에 다시 켜지지 않았다');
      await sleep(20);
    }
  }
  onReady(times);
  await started;
  return times;
}

/** 실험용 DB를 끄고 폴더째 지운다 */
export async function destroyCluster() {
  if (!existsSync(DATA)) return;
  if (!existsSync(MARK)) throw new Error('이 스크립트가 만들지 않은 폴더라 지우지 않는다');
  if (existsSync(join(DATA, 'postmaster.pid'))) {
    // -D가 가리키는 서버만 끈다. 죽은 서버의 파일만 남았으면 실패하는데, 그때는 지우기만 하면 된다
    await run('pg_ctl.exe', ['stop', '-D', DATA, '-m', 'immediate', '-w', '-t', '30']).catch(() => {});
  }
  if (await portInUse(DB_PORT)) throw new Error('실험용 DB가 꺼지지 않았다. 폴더를 지우지 않는다');
  rmSync(DATA, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}

export function keepLog(to) {
  if (existsSync(LOG)) copyFileSync(LOG, to);
  rmSync(LOG, { force: true });
}

/** 켤 때마다 바뀐다. 꺼져 있으면 null */
export function postmasterPid() {
  try {
    return Number(readFileSync(join(DATA, 'postmaster.pid'), 'utf8').split('\n')[0]);
  } catch {
    return null;
  }
}

export const isWatcher = `application_name = '${WATCHER}'`;
export { connectTo };
