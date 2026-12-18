// E3 축소판. 요청이 몰리면 무엇이 먼저 막히고, 서버를 2개로 늘리면 나아지는지 잰다. 쓰는 법은 README.md에 있다.
// E4가 남긴 DB(통행첩 1,000만 건)를 그대로 쓰고, 끝나면 여기서 더한 행만 지운 뒤 E4의 대조를 다시 한다.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_DIR, buildApp } from './lib/app.mjs';
import { compare } from './lib/e4-check.mjs';
import { assertOurs, closeDb, connectDb, openDb, readMeta } from './lib/e4-db.mjs';
import { startWatch, summarizeWatch, WATCHER } from './lib/e3-watch.mjs';
import { assertDisk, assertLocalUrl, assertTestDb, DB_URL, freeGb, mask, portInUse, sleep } from './lib/guard.mjs';
import { assertNoK6 } from './lib/load-run.mjs';
import { HOME } from './lib/postgres.mjs';

const { values } = parseArgs({
  options: {
    'skip-build': { type: 'boolean', default: false },
    until: { type: 'string' }, // 03:00처럼 적는다. 이 시각을 넘겨 끝날 측정은 시작하지 않는다
    steps: { type: 'string', default: '200,400,700,1000,1400' },
    repeat: { type: 'string', default: '3' },
    seconds: { type: 'string', default: '60' }, // 한 번 재는 시간. 스크립트가 도는지 볼 때만 줄인다
    warm: { type: 'string', default: '60' },
    cleanup: { type: 'string' }, // 앞 실행이 중간에 죽었을 때 그 실행의 표시(16진수 4자)를 적어 더한 행만 지운다
  },
});

const PORTS = [3001, 3002];
const POOL_TOTAL = 10;
/** API 요청 100건 중 통행첩 보기 50, 만들기 17, QR 20, 귀가 기록 10, 리포트 3. 가정이다 */
const MIX = { view: 50, create: 17, qr: 20, return: 10, report: 3 };
const KINDS = Object.keys(MIX);
const EXPECTED = { view: 200, create: 201, qr: 204, return: 204, report: 200 };
const PASS = { p95Ms: 300, failRate: 0.001, dropped: 0 };
const SECONDS = Number(values.seconds);
const WARM = { rate: 100, seconds: Number(values.warm), shortSeconds: 10 };
const MIN_FREE_MEM_GB = 1.5;
const LIMIT_MS = 45 * 60_000;
const K6 = process.env.K6_BIN ?? 'k6';
const SCRIPT = fileURLToPath(new URL('./k6/e3.js', import.meta.url));
const POOL_PRELOAD = pathToFileURL(fileURLToPath(new URL('./lib/e3-pool.mjs', import.meta.url))).href;
const NEXT = 'node_modules/next/dist/bin/next';
const TOKENS = join(HOME, 'e3-tokens.json');
const K6_SUMMARY = join(HOME, 'e3-k6-summary.json');

const startedAt = Date.now();
const say = (text) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${mask(text)}`);
const git = (...args) => execFileSync('git', args, { cwd: APP_DIR, encoding: 'utf8' }).trim();
const EXP = values.cleanup ?? randomBytes(2).toString('hex');
if (!/^[0-9a-f]{4}$/.test(EXP)) throw new Error('--cleanup에는 16진수 4자를 적는다');

/** 한국 시간으로 본 영업일. 04:00에 바뀐다. 귀가 기록은 실제 영업일만 받는다 */
const serviceDate = () => new Date(Date.now() + 9 * 3_600_000 - 4 * 3_600_000).toISOString().slice(0, 10);
const deadline = (() => {
  const hard = startedAt + LIMIT_MS;
  if (!values.until) return hard;
  const [h, m] = values.until.split(':').map(Number);
  const at = new Date();
  at.setHours(h, m, 0, 0);
  return Math.min(hard, at.getTime());
})();

// ── DB ──────────────────────────────────────────────────────────────────────
let db = null;
const one = async (text, params = []) => (await db.query(text, params)).rows[0];

/** 이번 실행이 만든 행의 키 범위. 종류마다 둘째 묶음이 다르다 (c 통행첩, a QR, b 귀가 기록) */
const bounds = (run, kind) => [`${run}-e3${kind}0-4000-8000-000000000000`, `${run}-e3${kind}0-4000-8000-ffffffffffff`];
const whole = [`${EXP}0000-0000-0000-0000-000000000000`, `${EXP}ffff-ffff-ffff-ffff-ffffffffffff`];
const like = (kind) => `________-e3${kind}0-4000-8000-____________`;

const ours = () =>
  one(
    `select (select count(*) from passes where idempotency_key between $1 and $2 and idempotency_key::text like $3)::int as passes,
            (select count(*) from qr_events where scan_id between $1 and $2 and scan_id::text like $4)::int as qr,
            (select count(*) from return_records where idempotency_key between $1 and $2 and idempotency_key::text like $5)::int as returns`,
    [...whole, like('c'), like('a'), like('b')],
  );

const totals = () =>
  one(
    `select (select count(*) from passes)::int as passes, (select count(*) from return_records)::int as returns,
            (select count(*) from qr_events)::int as qr, (select count(*) from report_rollup)::int as "rollupRows",
            (select coalesce(sum(n), 0) from report_rollup)::int as "rollupSum"`,
  );

/** E4가 자료를 넣을 때 만든 지문과 같은 식. 자료가 그대로인지 본다 */
async function fingerprint() {
  const f = await one(
    `select (select sum(hashtextextended(concat_ws('|', idempotency_key, service_date, hub, region, leave_slot), 0)::numeric) from return_records)::text as a,
            (select sum(hashtextextended(concat_ws('|', token, idempotency_key, hub, shop_id, service_date, walk_min, members, group_leave_min, extract(epoch from created_at)), 0)::numeric) from passes)::text as b`,
  );
  return createHash('sha256').update(`${f.a}|${f.b}`).digest('hex').slice(0, 12);
}

/** 이번 실행이 더한 행만 지운다. 귀가 기록은 집계표에서도 같은 수만큼 뺀다 */
async function removeOurs() {
  await assertOurs(db);
  await db.query('begin');
  try {
    const passes = await db.query(`delete from passes where idempotency_key between $1 and $2 and idempotency_key::text like $3 and is_demo`, [...whole, like('c')]);
    const qr = await db.query(`delete from qr_events where scan_id between $1 and $2 and scan_id::text like $3`, [...whole, like('a')]);
    const returns = await db.query(
      `with gone as (
         delete from return_records where idempotency_key between $1 and $2 and idempotency_key::text like $3
         returning service_date, hub, region, leave_slot),
       cells as (select service_date, hub, region, leave_slot, count(*)::int as n from gone group by 1, 2, 3, 4),
       lowered as (
         update report_rollup r set n = r.n - c.n from cells c
         where r.service_date = c.service_date and r.hub = c.hub and r.region = c.region and r.leave_slot = c.leave_slot
         returning r.service_date, r.hub, r.region, r.leave_slot, r.n)
       select (select coalesce(sum(n), 0) from cells)::int as rows, (select count(*) from lowered)::int as cells,
              (select count(*) from lowered where n < 0)::int as negative`,
      [...whole, like('b')],
    );
    if (returns.rows[0].negative > 0) throw new Error('집계표가 0 아래로 내려간다. 지우지 않고 되돌린다');
    // 이번 실행이 새로 만든 칸은 0이 된다. 자료를 넣을 때는 0인 칸이 없었다
    const emptied = await db.query('delete from report_rollup where n = 0');
    await db.query('commit');
    return { passes: passes.rowCount, qr: qr.rowCount, returns: returns.rows[0].rows, rollupCells: returns.rows[0].cells, rollupCellsRemoved: emptied.rowCount };
  } catch (error) {
    await db.query('rollback').catch(() => {});
    throw error;
  }
}

// ── 앱 서버 ─────────────────────────────────────────────────────────────────
/** @type {{ port: number, pid: number, child: import('node:child_process').ChildProcess }[]} */
let servers = [];
const urlOf = (port) => `http://127.0.0.1:${port}`;

async function startServers(count, logFile) {
  assertTestDb(DB_URL);
  const log = openSync(logFile, 'a');
  for (const port of PORTS.slice(0, count)) {
    assertLocalUrl(urlOf(port));
    if (await portInUse(port)) throw new Error(`${port} 포트를 이미 쓰고 있다. 그 서버를 끄고 다시 한다`);
    const child = spawn(process.execPath, [NEXT, 'start', '-p', String(port), '-H', '127.0.0.1'], {
      cwd: APP_DIR,
      env: {
        ...process.env,
        DATABASE_URL: DB_URL,
        DEMO_DEFAULT: '0',
        PUBLIC_BASE_URL: '',
        NEXT_TELEMETRY_DISABLED: '1',
        // 서버 수만 바꾸려고 DB 연결 수의 합을 같게 둔다. 앱 코드는 그대로다
        NODE_OPTIONS: `--import=${POOL_PRELOAD}`,
        E3_POOL_MAX: String(POOL_TOTAL / count),
        E3_APP_NAME: `e3-app-${port}`,
      },
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    servers.push({ port, pid: child.pid, child });
  }
  for (const { port, child } of servers) {
    let up = false;
    for (let i = 0; i < 150 && !up; i++) {
      if (child.exitCode !== null) throw new Error(`앱이 켜지지 않았다 (${port}). 기록: app.log`);
      up = await fetch(urlOf(port)).then((r) => r.ok, () => false);
      if (!up) await sleep(200);
    }
    if (!up) throw new Error(`앱이 30초 안에 켜지지 않았다 (${port})`);
  }
}

async function stopServers() {
  for (const { pid, child } of servers) {
    if (child.exitCode !== null) continue;
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } catch {
      child.kill();
    }
  }
  const ports = servers.map((s) => s.port);
  servers = [];
  for (const port of ports) for (let i = 0; i < 50 && (await portInUse(port)); i++) await sleep(100);
}

// ── k6 ──────────────────────────────────────────────────────────────────────
let k6 = null;
let watch = null;
let runIndex = 0;
let stopReason = null;

/** 한 번 보낸다. 요청마다의 기록은 남기지 않고 종류별 합계만 받는다 */
async function shoot({ rate, seconds }) {
  const run = `${EXP}${(++runIndex).toString(16).padStart(4, '0')}`;
  const targets = servers.map((s) => urlOf(s.port));
  targets.forEach(assertLocalUrl);
  rmSync(K6_SUMMARY, { force: true });
  const output = [];
  const from = Date.now();
  let lowMemory = false;
  const guard = setInterval(() => {
    if (watch.freeGb() < MIN_FREE_MEM_GB && k6) {
      lowMemory = true;
      k6.kill();
    }
  }, 1000);
  const code = await new Promise((done, fail) => {
    k6 = spawn(K6, ['run', '--no-usage-report', '--quiet', '--no-color', SCRIPT], {
      env: {
        ...process.env,
        TARGETS: JSON.stringify(targets),
        TOKENS,
        RATE: String(rate),
        SECONDS: String(seconds),
        RUN: run,
        MIX: JSON.stringify(MIX),
        SERVICE_DATE: serviceDate(),
        SUMMARY: K6_SUMMARY,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    for (const stream of [k6.stdout, k6.stderr]) stream.on('data', (d) => output.push(String(d)));
    k6.on('error', fail);
    k6.on('exit', done);
  }).finally(() => clearInterval(guard));
  k6 = null;
  const to = Date.now();
  if (lowMemory) {
    stopReason = `남은 메모리가 ${MIN_FREE_MEM_GB}GB 아래로 내려가 멈췄다`;
    throw new Error(stopReason);
  }
  if (code !== 0) throw new Error(`k6 종료 코드 ${code}: ${mask(output.join('')).slice(0, 600)}`);

  const metrics = JSON.parse(readFileSync(K6_SUMMARY, 'utf8'));
  rmSync(K6_SUMMARY, { force: true });
  const v = (name) => metrics[name]?.values ?? {};

  const kinds = {};
  for (const kind of KINDS) {
    const codes = {};
    for (const [name, m] of Object.entries(metrics)) {
      const found = new RegExp(`^e3_code_${kind}_(\\w+)$`).exec(name);
      if (found && m.values.count > 0) codes[found[1]] = m.values.count;
    }
    const count = Object.values(codes).reduce((a, b) => a + b, 0);
    kinds[kind] = { count, codes, failed: count - (codes[EXPECTED[kind]] ?? 0), p50: v(`e3_ms_${kind}`).med ?? null, p95: v(`e3_ms_${kind}`)['p(95)'] ?? null, max: v(`e3_ms_${kind}`).max ?? null };
  }
  const sent = KINDS.reduce((sum, kind) => sum + kinds[kind].count, 0);
  const [cLo, cHi] = bounds(run, 'c');
  const [aLo, aHi] = bounds(run, 'a');
  const [bLo, bHi] = bounds(run, 'b');
  const saved = await one(
    `select (select count(*) from passes where idempotency_key between $1 and $2)::int as passes,
            (select count(distinct token) from passes where idempotency_key between $1 and $2)::int as tokens,
            (select count(*) from qr_events where scan_id between $3 and $4)::int as qr,
            (select count(*) from return_records where idempotency_key between $5 and $6)::int as returns`,
    [cLo, cHi, aLo, aHi, bLo, bHi],
  );
  const failRate = v('e3_failed').rate ?? 0;
  const dropped = v('dropped_iterations').count ?? 0;
  const p95 = v('e3_ms')['p(95)'] ?? null;
  return {
    rate,
    seconds,
    servers: servers.length,
    from: new Date(from).toISOString(),
    k6Seconds: (to - from) / 1000,
    sent,
    perSecond: sent / seconds,
    p50: v('e3_ms').med ?? null,
    p95,
    p99: v('e3_ms')['p(99)'] ?? null,
    max: v('e3_ms').max ?? null,
    failRate,
    failed: Math.round(failRate * sent),
    dropped,
    pass: p95 !== null && p95 <= PASS.p95Ms && failRate < PASS.failRate && dropped <= PASS.dropped,
    byPort: Object.fromEntries(PORTS.map((p) => [p, v(`e3_target{port:${p}}`).count ?? 0])),
    kinds,
    /** 저장. 보낸 키는 모두 다르다. 201을 받은 수, DB에 남은 수가 보낸 수와 같아야 한다 */
    saved: {
      passKeysSent: kinds.create.count, passCreated: kinds.create.codes['201'] ?? 0, passRows: saved.passes, passTokens: saved.tokens,
      qrSent: kinds.qr.count, qrOk: kinds.qr.codes['204'] ?? 0, qrRows: saved.qr,
      returnSent: kinds.return.count, returnOk: kinds.return.codes['204'] ?? 0, returnRows: saved.returns,
    },
    watch: summarizeWatch(watch, from + 2000, to - 1000),
  };
}

const timeLeftFor = (seconds) => Date.now() + (seconds + 20) * 1000 < deadline;

// ── 기록 ────────────────────────────────────────────────────────────────────
const stamp = new Date(startedAt + 9 * 3_600_000).toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '');
const out = join(fileURLToPath(new URL('./results/raw/', import.meta.url)), `e3-${stamp}`);
const result = {
  startedAt: new Date(startedAt).toISOString(),
  commit: null,
  appChanged: null,
  machine: { cpu: cpus()[0].model.trim(), cores: cpus().length, memoryGb: Number((totalmem() / 2 ** 30).toFixed(1)), node: process.version },
  mix: MIX,
  passLine: PASS,
  poolTotal: POOL_TOTAL,
  runs: [],
  error: null,
};

const n0 = (x) => (x === null || x === undefined ? '-' : Math.round(x).toLocaleString('en'));
const n1 = (x) => (x === null || x === undefined ? '-' : x.toFixed(1));
const pct = (x) => `${(x * 100).toFixed(x > 0 && x < 0.001 ? 3 : 2)}%`;

function tables() {
  const lines = [];
  lines.push('| 구간 | 서버 | 보낸 세기(초당) | 끝난 요청 | 초당 | p50 ms | p95 ms | p99 ms | 최대 ms | 실패 | 못 보낸 요청 | 합격 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of result.runs) {
    lines.push(`| ${r.label} | ${r.servers} | ${n0(r.rate)} | ${n0(r.sent)} | ${n1(r.perSecond)} | ${n1(r.p50)} | ${n1(r.p95)} | ${n1(r.p99)} | ${n0(r.max)} | ${n0(r.failed)} (${pct(r.failRate)}) | ${n0(r.dropped)} | ${r.measured ? (r.pass ? '통과' : '**미달**') : '(예열)'} |`);
  }
  lines.push('', 'CPU는 코어 하나를 다 쓰면 100이다. 노트북 전체만 전체를 100으로 본다. 평균(최대).', '');
  lines.push('| 구간 | 서버 | 세기 | 앱 3001 | 앱 3002 | DB | k6 | 노트북 전체 | 남은 메모리 최소 GB | DB 연결 최대 (서버별) | 일하는 연결 평균(최대) | DB 대기 상태 (볼 때마다 센 수) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  const am = (s) => (s && s.avg !== null ? `${n0(s.avg)} (${n0(s.max)})` : '-');
  for (const r of result.runs) {
    const w = r.watch;
    lines.push(`| ${r.label} | ${r.servers} | ${n0(r.rate)} | ${am(w.app['3001'])} | ${am(w.app['3002'])} | ${am(w.db)} | ${am(w.k6)} | ${am(w.all)} | ${n1(w.freeGbMin)} | ${Object.entries(w.connMaxByApp).map(([k, c]) => `${k.replace('e3-app-', '')}: ${c}`).join(', ') || '-'} | ${n1(w.activeAvg)} (${n0(w.activeMax)}) | ${Object.entries(w.waits).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join(', ') || '없음'} |`);
  }
  lines.push('', '종류별 p95 ms와 실패 수.', '', `| 구간 | 서버 | 세기 | ${KINDS.map((k) => `${k} p95 (실패/건)`).join(' | ')} | 서버별 요청 수 |`, `|---|---|---|${KINDS.map(() => '---').join('|')}|---|`);
  for (const r of result.runs) {
    lines.push(`| ${r.label} | ${r.servers} | ${n0(r.rate)} | ${KINDS.map((k) => `${n1(r.kinds[k].p95)} (${r.kinds[k].failed}/${n0(r.kinds[k].count)})`).join(' | ')} | ${Object.entries(r.byPort).filter(([, c]) => c > 0).map(([p, c]) => `${p}: ${n0(c)}`).join(', ')} |`);
  }
  lines.push('', '저장. 보낸 키는 모두 다르다.', '', '| 구간 | 통행첩 키 | 201 | DB 통행첩 | 서로 다른 주소 | QR 보냄 | 204 | DB | 귀가 보냄 | 204 | DB |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of result.runs) {
    const s = r.saved;
    lines.push(`| ${r.label} | ${n0(s.passKeysSent)} | ${n0(s.passCreated)} | ${n0(s.passRows)} | ${n0(s.passTokens)} | ${n0(s.qrSent)} | ${n0(s.qrOk)} | ${n0(s.qrRows)} | ${n0(s.returnSent)} | ${n0(s.returnOk)} | ${n0(s.returnRows)} |`);
  }
  const codes = result.runs.map((r) => `- ${r.label}: ${KINDS.map((k) => `${k} ${JSON.stringify(r.kinds[k].codes)}`).join(', ')}`);
  lines.push('', '상태 코드.', '', ...codes);
  return lines;
}

function writeResult() {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 1));
  const text = mask([
    `# E3 ${result.startedAt}`, '',
    `커밋 ${result.commit}${result.appChanged ? ' (커밋하지 않은 변경 있음)' : ''}. ${result.machine.cpu}, 논리 코어 ${result.machine.cores}개, 메모리 ${result.machine.memoryGb}GB, Node ${result.machine.node}.`, '',
    ...(result.error ? [`**끝까지 하지 못했다: ${result.error}**`, ''] : []),
    ...(result.firstStep ? [`서버 1개가 처음 합격선을 벗어난 단계: ${result.firstStep.note}`, ''] : []),
    ...tables(), '',
    ...(result.first ? ['서버와 DB를 켠 뒤 첫 요청.', '', ...result.first.map((f) => `- ${f.kind}: ${f.status}, ${n1(f.ms)}ms`), ''] : []),
    ...(result.explain ? ['실행 계획.', '', ...result.explain.flatMap((e) => [`${e.name}`, '', '```', ...e.plan, '```', '']), ''] : []),
    ...(result.cleanup ? ['정리.', '', '```', JSON.stringify(result.cleanup, null, 1), '```'] : []),
  ].join('\n'));
  writeFileSync(join(out, 'summary.md'), text);
  return text;
}

// ── 순서 ────────────────────────────────────────────────────────────────────
let cleaned = false;
async function finish() {
  k6?.kill();
  await stopServers().catch((e) => say(e.message));
  await watch?.stop().catch(() => {});
  watch = null;
  rmSync(TOKENS, { force: true });
  rmSync(K6_SUMMARY, { force: true });
  if (db && !cleaned) {
    cleaned = true;
    try {
      say('더한 행을 지우고 E4의 대조를 다시 한다');
      const removed = await removeOurs();
      const left = await ours();
      await db.query('vacuum (analyze) passes, return_records, report_rollup, qr_events');
      await db.query('checkpoint');
      const after = await totals();
      const meta = await readMeta(db);
      const check = await compare(db, meta.today);
      const print = await fingerprint();
      result.cleanup = {
        removed, left, before: result.before?.totals ?? null, after,
        totalsSame: result.before ? JSON.stringify(result.before.totals) === JSON.stringify(after) : null,
        e4Check: check.map(({ area, rawOnly, rollupOnly, rawSum, rollupSum, same }) => ({ area, rawOnly, rollupOnly, rawSum, rollupSum, same })),
        fingerprint: { seeded: meta.fingerprint, now: print, same: meta.fingerprint === print },
      };
      say(`지운 행: 통행첩 ${removed.passes}, QR ${removed.qr}, 귀가 ${removed.returns}. 남은 것 ${JSON.stringify(left)}. 대조 ${check.every((c) => c.same) ? '같음' : '다름'}, 지문 ${meta.fingerprint === print ? '같음' : '다름'}`);
    } catch (error) {
      result.cleanup = { error: mask(error.message) };
      say(`정리하지 못했다: ${error.message}. node load/e3.mjs --cleanup=${EXP} 로 다시 지운다`);
    }
  }
  await db?.end().catch(() => {});
  db = null;
  await closeDb().catch((e) => say(e.message));
}

let stopping = false;
async function stopEarly(reason) {
  if (stopping) return;
  stopping = true;
  result.error = reason;
  say(reason);
  await finish();
  writeResult();
  process.exit(1);
}
const limit = setTimeout(() => void stopEarly('45분을 넘겨 멈췄다'), LIMIT_MS);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => void stopEarly('사람이 멈췄다'));

try {
  assertTestDb(DB_URL);
  assertDisk(HOME);
  assertNoK6();
  for (const port of PORTS) if (await portInUse(port)) throw new Error(`${port} 포트를 이미 쓰고 있다. 그 서버를 끄고 다시 한다`);
  mkdirSync(out, { recursive: true });
  result.commit = git('rev-parse', '--short', 'HEAD');
  result.appChanged = git('status', '--porcelain', '--', '.', ':!load').length > 0;
  result.diskFreeGb = Number(freeGb(HOME).toFixed(1));

  result.mark = EXP;
  say(`DB를 켠다. 이번 실행의 표시는 ${EXP}다`);
  await openDb();
  db = await connectDb(WATCHER);
  await assertOurs(db);

  if (values.cleanup) {
    await finish();
    writeResult();
    clearTimeout(limit);
    process.exit(0);
  }

  const meta = await readMeta(db);
  const left = await ours();
  if (left.passes + left.qr + left.returns > 0) throw new Error('이번 실행의 표시와 겹치는 행이 이미 있다. 다시 실행한다');
  const before = { totals: await totals(), check: await compare(db, meta.today) };
  if (!before.check.every((c) => c.same)) throw new Error('시작 전에 원본과 집계표가 다르다. 재지 않고 멈춘다');
  if (before.totals.qr !== 0) throw new Error('QR 기록이 남아 있다. E4의 qr이 끝까지 돌았는지 본다');
  result.data = { ...meta, version: (await one('show server_version')).server_version };
  result.before = before;
  say(`자료 ${meta.rows.toLocaleString('en')}건씩, 기준일 ${meta.today}, 지문 ${meta.fingerprint}. 통행첩 ${before.totals.passes.toLocaleString('en')}건`);

  // 조회할 통행첩. 만료까지 2시간 넘게 남은 것만 고른다. 파일은 끝나면 지운다
  const { rows: live } = await db.query(
    `select token from passes where expires_at > now() + interval '2 hours' and id % 17 = 0 order by id limit 20000`,
  );
  if (live.length < 1000) throw new Error(`만료되지 않은 통행첩이 ${live.length}건뿐이다. 자료의 기준일이 지났다`);
  writeFileSync(TOKENS, JSON.stringify(live.map((r) => r.token)));
  result.tokens = live.length;
  say(`조회할 통행첩 ${live.length}건을 골랐다`);

  say(values['skip-build'] ? '앞에서 만든 빌드를 쓴다' : '빌드한다');
  await buildApp({ skip: values['skip-build'], logFile: join(out, 'build.log') });

  const appLog = join(out, 'app.log');
  watch = startWatch(() => servers);
  const measure = async (label, count, rate, { warm, measured = true, seconds = SECONDS }) => {
    if (servers.length !== count || warm === 'restart') {
      await stopServers();
      await startServers(count, appLog);
    }
    if (warm === 'restart') await shoot({ rate: WARM.rate, seconds: WARM.shortSeconds });
    const run = { label, measured, ...(await shoot({ rate, seconds })) };
    result.runs.push(run);
    say(`${label}: 서버 ${count}개, 초당 ${rate} → ${n1(run.perSecond)}건, p95 ${n1(run.p95)}ms, 실패 ${run.failed}, 못 보냄 ${run.dropped}, 앱 CPU ${Object.values(run.watch.app).map((a) => n0(a.avg)).join('/')}, DB ${n0(run.watch.db.avg)}, k6 ${n0(run.watch.k6.avg)}, 전체 ${n0(run.watch.all.avg)}%, 메모리 ${n1(run.watch.freeGbMin)}GB${measured ? (run.pass ? ' 통과' : ' 미달') : ''}`);
    writeResult();
    return run;
  };

  // 1. 서버와 DB를 새로 켠 뒤 첫 요청
  await startServers(1, appLog);
  const base = urlOf(PORTS[0]);
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const firstRun = `${EXP}0000`;
  const tries = {
    view: () => fetch(`${base}/api/passes/${live[0].token}`),
    create: () => post('/api/passes', { idempotencyKey: bounds(firstRun, 'c')[0], hub: 'konkuk', shopId: null, serviceDate: '2026-12-18', walkMin: 5, members: ['daehwa', 'seohyeon'], isDemo: true }),
    qr: () => post('/api/qr', { scanId: bounds(firstRun, 'a')[0], shopId: 'konkuk-a', isDemo: true }),
    return: () => post('/api/returns', { idempotencyKey: bounds(firstRun, 'b')[0], serviceDate: serviceDate(), hub: 'konkuk', region: 'seongnam', leaveMin: 1390 }),
    report: () => fetch(`${base}/api/report/seoul`),
  };
  result.first = [];
  for (const kind of KINDS) {
    const t = performance.now();
    const res = await tries[kind]();
    await res.arrayBuffer();
    result.first.push({ kind, status: res.status, ms: performance.now() - t });
    if (res.status !== EXPECTED[kind]) throw new Error(`첫 ${kind} 요청이 ${res.status}다. 재지 않고 멈춘다`);
  }
  say(`첫 요청: ${result.first.map((f) => `${f.kind} ${f.status} ${n0(f.ms)}ms`).join(', ')}`);

  // 2. 예열 1분 뒤 단계를 올린다
  await measure('예열', 1, WARM.rate, { measured: false, seconds: WARM.seconds });
  const steps = values.steps.split(',').map(Number);
  let firstFail = null;
  for (const rate of steps) {
    if (!timeLeftFor(SECONDS)) {
      result.error = '시간이 모자라 단계를 다 재지 못했다';
      break;
    }
    const run = await measure(`단계 ${rate}`, 1, rate, {});
    if (!run.pass && firstFail === null) firstFail = rate;
  }
  const chosen = firstFail ?? steps.at(-1);
  result.firstStep = { rate: firstFail, compared: chosen, note: firstFail ? `초당 ${firstFail}` : `없음. 모두 통과해 가장 높은 단계(초당 ${chosen})로 견준다` };
  say(`처음 벗어난 단계: ${result.firstStep.note}`);

  // 3. 그 단계만 서버 1개와 2개로 번갈아 잰다. 조건이 같도록 매번 서버를 새로 켜고 10초 예열한다
  const repeat = Number(values.repeat);
  for (let i = 1; i <= repeat && !result.error; i++) {
    for (const count of [1, 2]) {
      if (!timeLeftFor(SECONDS + WARM.shortSeconds + 15)) {
        result.error = '시간이 모자라 비교를 다 재지 못했다';
        break;
      }
      await measure(`비교 ${i}회 서버 ${count}개`, count, chosen, { warm: 'restart' });
    }
  }

  // 4. 열 때문에 느려졌는지 보려고 처음 조건을 다시 잰다
  if (timeLeftFor(SECONDS + WARM.shortSeconds + 15)) await measure(`다시 단계 ${steps[0]}`, 1, steps[0], { warm: 'restart' });
  else result.error ??= '시간이 모자라 처음 조건을 다시 재지 못했다';

  // 5. 실행 계획. 앱이 쓰는 문장과 같은 모양이다
  await stopServers();
  result.explain = [];
  const explain = async (name, text, params) => {
    const { rows } = await db.query(`explain (analyze, buffers) ${text}`, params);
    // 실행 계획에 조회한 통행첩 주소가 그대로 찍히므로 가린다
    result.explain.push({ name, plan: rows.map((r) => r['QUERY PLAN'].replace(/'[A-Za-z0-9_-]{22}'::text/g, "'(주소)'::text")) });
  };
  await explain('통행첩 보기 (A2)', `select token, hub, shop_id, service_date, walk_min, buffer_min, members, group_leave_min, is_demo, expires_at from passes where token = $1`, [live.at(-1).token]);
  await explain('리포트의 귀가 합계, 서울 (A5)', `select hub, region, sum(n)::int as n from report_rollup where service_date between $1::date - 27 and $1::date and ($2::text is null or hub = $2) group by hub, region order by hub, region`, [serviceDate(), null]);
  await explain('리포트의 QR 횟수, 건대 (A5). 이번에 더한 QR 기록이 든 채로', `select count(*) filter (where not is_demo)::int as real, count(*) filter (where is_demo)::int as demo from qr_events where shop_id = any($1) and created_at >= now() - interval '28 days' and created_at < now() + interval '1 day'`, [['konkuk-a', 'konkuk-b']]);
} catch (error) {
  result.error = stopReason ?? mask(error.message);
  say(`멈췄다: ${result.error}`);
  process.exitCode = 1;
} finally {
  clearTimeout(limit);
  if (!stopping) {
    await finish();
    console.log(`\n${writeResult()}\n\n원본: load/results/raw/e3-${stamp}/`);
  }
}
