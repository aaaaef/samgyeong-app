// 실험 B. k6로 여러 요청을 일정하게 보내면서 DB를 멈췄다 켠다.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { APP_URL, assertLocalUrl, mask, sleepUntil } from './guard.mjs';
import { emptyTables, HOME, outage, query } from './postgres.mjs';

const K6 = process.env.K6_BIN ?? 'k6';
const SCRIPT = fileURLToPath(new URL('../k6/mix.js', import.meta.url));
const SEEDED = 200;
export const KINDS = ['save', 'pass', 'home', 'timetable'];
/** 요청 10건 중 통행첩 보기 4, 저장 2, 첫 화면 2, 막차표 2 */
export const ratesFor = (total) => ({ save: total * 0.2, pass: total * 0.4, home: total * 0.2, timetable: total * 0.2 });

let k6 = null;
export const stopK6 = () => k6?.kill();

/** 앞 실행이 강제로 꺼져 남은 k6가 이번 측정에 요청을 섞지 않게 한다 */
export function assertNoK6() {
  const list = execFileSync('tasklist', ['/FI', 'IMAGENAME eq k6.exe', '/NH'], { encoding: 'utf8', windowsHide: true });
  if (list.includes('k6.exe')) throw new Error('k6가 이미 돌고 있다. 끝나기를 기다리거나 끄고 다시 한다');
}

const TOKENS = join(HOME, 'tokens.json');
const POINTS = join(HOME, 'k6-points.json');
/** 통행첩 주소가 든 임시 파일을 남기지 않는다 */
export function dropTemp() {
  for (const file of [TOKENS, POINTS]) rmSync(file, { force: true, maxRetries: 10, retryDelay: 200 });
}

/** 조회할 통행첩을 앱의 API로 만든다 */
async function seed() {
  assertLocalUrl(APP_URL);
  const tokens = [];
  for (let i = 0; i < SEEDED; i++) {
    const res = await fetch(`${APP_URL}/api/passes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        hub: 'konkuk',
        shopId: null,
        serviceDate: '2026-12-18',
        walkMin: 5,
        members: ['daehwa', 'seohyeon'],
        isDemo: true,
      }),
    });
    if (res.status !== 201) throw new Error(`조회할 통행첩을 만들지 못했다 (${res.status})`);
    tokens.push((await res.json()).pass.token);
  }
  return tokens;
}

export const quantile = (sorted, q) =>
  sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];

const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

/**
 * @param {{ total: number, warmS: number, beforeS: number, outageMs: number, afterS: number, csv: string, watch: object, say(t: string): void }} options
 * outageMs가 0이면 멈추지 않고 세기만 잰다
 */
export async function runLoad({ total, warmS, beforeS, outageMs, afterS, csv, watch, say }) {
  await emptyTables();
  const tokens = await seed();
  const run = randomBytes(4).toString('hex');
  writeFileSync(TOKENS, JSON.stringify(tokens));
  const seconds = warmS + beforeS + Math.ceil(outageMs / 1000) + afterS;

  const output = [];
  const finished = new Promise((done, fail) => {
    k6 = spawn(K6, ['run', '--no-usage-report', '--quiet', '--no-color', '--summary-mode', 'disabled', '--out', `json=${POINTS}`, SCRIPT], {
      env: {
        ...process.env,
        BASE_URL: APP_URL,
        TOKENS,
        RATES: JSON.stringify(ratesFor(total)),
        RUN: run,
        SECONDS: String(seconds),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    for (const stream of [k6.stdout, k6.stderr]) stream.on('data', (d) => output.push(String(d)));
    k6.on('error', fail);
    k6.on('exit', (code) => (code === 0 ? done() : fail(new Error(`k6 종료 코드 ${code}: ${mask(output.join('')).slice(0, 600)}`))));
  });
  finished.catch(() => {});

  const launched = Date.now();
  let times = null;
  if (outageMs > 0) {
    await Promise.race([sleepUntil(launched + (warmS + beforeS) * 1000 + 1000), finished]);
    times = await outage(outageMs, {
      onDown: () => say('DB가 멈췄다'),
      onStart: () => say('DB를 다시 켠다'),
      onReady: (t) => say(`DB가 다시 답한다 (멈춘 시간 ${((t.ready - t.down) / 1000).toFixed(1)}초)`),
    });
  }
  await finished;
  k6 = null;

  const { points, dropped } = await readPoints(POINTS);
  dropTemp();
  writeFileSync(
    csv,
    `kind,attempt,start_ms,duration_ms,status,state\n${points
      .map((p) => [p.kind, p.attempt, p.start.toFixed(0), p.ms.toFixed(2), p.code, p.state].join(','))
      .join('\n')}\n`,
  );
  return summarize({ points, dropped, times, warmS, watch, run });
}

async function readPoints(file) {
  const points = [];
  let dropped = 0;
  for await (const line of createInterface({ input: createReadStream(file) })) {
    if (!line.includes('"Point"')) continue;
    if (line.includes('"dropped_iterations"')) dropped += JSON.parse(line).data.value;
    if (!line.includes('"e6_request"')) continue;
    const { data } = JSON.parse(line);
    const { kind, attempt, code, state } = data.tags;
    const end = Date.parse(data.time);
    points.push({ kind, attempt: Number(attempt), code, state, ms: data.value, end, start: end - data.value });
  }
  return { points: points.sort((a, b) => a.start - b.start), dropped };
}

async function summarize({ points, dropped, times, warmS, watch, run }) {
  const first = points[0].start;
  const last = points.at(-1).end;
  const warmEnd = first + warmS * 1000;
  /** 멈추기 전에 끝난 것은 전, DB가 다시 답한 뒤에 시작한 것은 후, 나머지는 중 */
  const phaseOf = (from, to) => {
    if (from < warmEnd) return '예열';
    if (!times || to < times.stop) return '전';
    return from >= times.ready ? '후' : '중';
  };
  for (const p of points) p.phase = phaseOf(p.start, p.end);

  const phases = times ? ['전', '중', '후'] : ['전'];
  const table = [];
  for (const phase of phases) {
    for (const kind of KINDS) {
      const rows = points.filter((p) => p.phase === phase && p.kind === kind);
      const ms = rows.map((p) => p.ms).sort((a, b) => a - b);
      const codes = {};
      for (const p of rows) codes[p.code] = (codes[p.code] ?? 0) + 1;
      table.push({
        phase,
        kind,
        count: rows.length,
        codes,
        failed: rows.filter((p) => p.state === 'fail').length,
        p50: quantile(ms, 0.5),
        p95: quantile(ms, 0.95),
        max: ms.at(-1) ?? null,
      });
    }
  }

  const cpu = {};
  for (const phase of phases) {
    const rows = watch.cpu.filter((c) => c.t <= last && phaseOf(c.t - 1000, c.t) === phase);
    cpu[phase] = Object.fromEntries(['app', 'db', 'k6', 'all'].map((k) => [k, average(rows.map((r) => r[k]))]));
  }
  const connections = {};
  const waits = {};
  for (const phase of phases) {
    const rows = watch.connections.filter((c) => c.t >= first && c.t <= last && phaseOf(c.t, c.t) === phase);
    const up = rows.filter((r) => !r.down);
    connections[phase] = { samples: rows.length, down: rows.length - up.length, max: up.length ? Math.max(...up.map((r) => r.total)) : null };
    for (const r of up) for (const w of r.waits) waits[w] = (waits[w] ?? 0) + 1;
  }

  const saves = points.filter((p) => p.kind === 'save');
  const sentKeys = saves.filter((p) => p.attempt === 0).length;
  const [db] = await query(
    `select count(*)::int as rows, count(distinct idempotency_key)::int as keys, count(distinct token)::int as tokens,
            count(*) filter (where substr(idempotency_key::text, 25)::text ~ '^[0-9a-f]{12}$'
              and ('x' || substr(idempotency_key::text, 25))::bit(48)::bigint < $2)::int as expected
     from passes where idempotency_key::text like $1`,
    [`${run}-e600-%`, sentKeys],
  );
  const created = saves.filter((p) => p.code === '201').length;
  const savedAlready = saves.filter((p) => p.code === '200').length;

  const result = {
    table,
    dropped,
    cpu,
    connections,
    waits,
    saves: {
      requests: saves.length,
      sentKeys,
      held: saves.filter((p) => p.attempt === 0 && p.state === 'fail').length,
      resends: saves.filter((p) => p.attempt > 0).length,
      created,
      savedAlready,
      dbRows: db.rows,
      dbKeys: db.keys,
      dbExpected: db.expected,
      duplicates: db.rows - db.keys,
    },
  };
  if (times) {
    const firstOk = (kind) => points.find((p) => p.kind === kind && p.state === 'ok' && p.end >= times.start && p.phase !== '전');
    const since = (p, from) => (p ? p.end - from : null);
    const late = points.filter((p) => p.state === 'fail' && p.start >= times.ready);
    const lastHeld = saves.filter((p) => p.attempt > 0 && p.state === 'ok').at(-1);
    result.recovery = {
      stopTookMs: times.down - times.stop,
      startToReadyMs: times.ready - times.start,
      downMs: times.ready - times.down,
      firstSaveAfterStartMs: since(firstOk('save'), times.start),
      firstSaveAfterReadyMs: since(firstOk('save'), times.ready),
      firstPassAfterReadyMs: since(firstOk('pass'), times.ready),
      failuresAfterReady: late.length,
      lastFailureAfterReadyMs: late.length ? late.at(-1).end - times.ready : null,
      allHeldSavedAfterReadyMs: since(lastHeld, times.ready),
    };
  }
  return result;
}
