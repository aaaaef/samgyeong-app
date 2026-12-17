// E6 장애 복구 실험. 준비, 측정, 확인, 정리를 한 번에 한다. 쓰는 법은 README.md에 있다.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_DIR, appPid, buildApp, startApp, stopApp } from './lib/app.mjs';
import { runFlow } from './lib/browser-flow.mjs';
import { APP_URL, assertDisk, assertLocalUrl, assertTestDb, DB_URL, freeGb, mask } from './lib/guard.mjs';
import { assertNoK6, dropTemp, runLoad, stopK6 } from './lib/load-run.mjs';
import { createCluster, destroyCluster, keepLog, query } from './lib/postgres.mjs';
import { calibrationTable, errorTable, flowTables, judgeFlow, judgeLoad, loadTables } from './lib/report.mjs';
import { startWatch } from './lib/watch.mjs';

const LIMIT_MS = 45 * 60_000;

const { values } = parseArgs({
  options: {
    headed: { type: 'boolean', default: false },
    outage: { type: 'string', default: '10' },
    repeat: { type: 'string', default: '3' },
    only: { type: 'string', default: 'ab' },
    mode: { type: 'string', default: 'both' },
    rate: { type: 'string', default: '100' },
    'make-at': { type: 'string', default: '4' },
    calibrate: { type: 'boolean', default: false },
    'skip-build': { type: 'boolean', default: false },
  },
});
const number = (name, min, max) => {
  const n = Number(values[name]);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`--${name}은 ${min}~${max} 사이의 수다`);
  return n;
};
const outageMs = number('outage', 5, 300) * 1000;
const repeat = number('repeat', 1, 10);
const rate = number('rate', 10, 500);
const makeAtMs = number('make-at', 0, 300) * 1000;
if (!/^(a|b|ab)$/.test(values.only)) throw new Error('--only는 a, b 가운데 하나다');
if (!/^(both|normal|demo)$/.test(values.mode)) throw new Error('--mode는 both, normal, demo 가운데 하나다');
if (makeAtMs >= outageMs) throw new Error('--make-at은 --outage보다 작아야 한다');
if (rate % 5 !== 0) throw new Error('--rate는 5의 배수다. 종류별로 나눈 값이 정수여야 한다');

const startedAt = Date.now();
const say = (text) => {
  const at = new Date().toTimeString().slice(0, 8);
  console.log(`[${at}] ${mask(text)}`);
};
const git = (...args) => execFileSync('git', args, { cwd: APP_DIR, encoding: 'utf8' }).trim();

const result = {
  startedAt: new Date(startedAt).toISOString(),
  commit: git('rev-parse', '--short', 'HEAD'),
  /** 커밋하지 않은 앱 코드로 잰 값은 커밋과 짝지을 수 없다 */
  appChanged: git('status', '--porcelain', '--', '.').length > 0,
  options: { outageS: outageMs / 1000, repeat, rate, makeAtS: makeAtMs / 1000, only: values.only, mode: values.mode },
  machine: {
    cpu: cpus()[0].model.trim(),
    cores: cpus().length,
    memoryGb: Number((totalmem() / 2 ** 30).toFixed(1)),
    node: process.version,
  },
  flows: [],
  loads: [],
  calibration: [],
  error: null,
};

const stamp = new Date(startedAt + 9 * 3_600_000).toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '');
const out = join(fileURLToPath(new URL('./results/raw/', import.meta.url)), `e6-${stamp}`);

let watch = null;
let cleaning = null;
const cleanup = () =>
  (cleaning ??= (async () => {
    stopK6();
    stopApp();
    await watch?.stop();
    dropTemp();
    await destroyCluster();
    keepLog(join(out, 'postgres.log'));
  })());

function writeResult() {
  writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 1));
  // 1초와 0.5초마다 잰 표본. 지연이 튄 순간의 대기 상태를 시각으로 찾아볼 때 쓴다
  if (watch) writeFileSync(join(out, 'samples.json'), JSON.stringify({ cpu: watch.cpu, connections: watch.connections }));
  const parts = [`# E6 측정값 ${result.startedAt}`, '', `커밋 ${result.commit}${result.appChanged ? ' (커밋하지 않은 변경 있음)' : ''}`, ''];
  if (result.error) parts.push(`**끝까지 하지 못했다: ${result.error}**`, '');
  if (result.calibration.length) parts.push('## 세기 정하기', '', calibrationTable(result.calibration));
  if (result.flows.length) parts.push('## A. 휴대폰 한 대', '', flowTables(result.flows));
  if (result.loads.length) parts.push(`## B. 초당 ${rate}건을 보내는 중`, '', loadTables(result.loads));
  const appLog = join(out, 'app.log');
  if (existsSync(appLog)) parts.push('## 실패한 까닭', '', errorTable(readFileSync(appLog, 'utf8')));
  const text = mask(parts.join('\n'));
  writeFileSync(join(out, 'summary.md'), text);
  return text;
}

const limit = setTimeout(() => void stopEarly('45분을 넘겨 멈췄다'), LIMIT_MS);
async function stopEarly(reason) {
  if (cleaning) return;
  result.error = reason;
  say(reason);
  await cleanup().catch((e) => say(e.message));
  writeResult();
  process.exit(1);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => void stopEarly('사람이 멈췄다'));

try {
  assertLocalUrl(APP_URL);
  assertTestDb(DB_URL);
  assertDisk(APP_DIR);
  assertNoK6();
  mkdirSync(out, { recursive: true });
  say(`남은 디스크 ${freeGb(APP_DIR).toFixed(0)}GB. 실험용 DB를 만든다`);
  await createCluster();
  [{ version: result.machine.postgres }] = await query(`select split_part(version(), ',', 1) as version`);
  say(values['skip-build'] ? '앞에서 만든 빌드를 쓴다' : '앱을 빌드한다');
  await buildApp({ skip: values['skip-build'], logFile: join(out, 'build.log') });
  await startApp(join(out, 'app.log'));
  watch = startWatch(appPid);
  say('준비 끝');

  if (values.calibrate) {
    for (const total of [50, 100, 200, 400]) {
      say(`멈추지 않고 초당 ${total}건`);
      const r = await runLoad({ total, warmS: 5, beforeS: 15, outageMs: 0, afterS: 0, csv: join(out, `calibrate-${total}.csv`), watch, say });
      result.calibration.push({ total, r });
    }
  } else {
    if (values.only.includes('a')) {
      for (const demo of [false, true]) {
        if (values.mode === (demo ? 'normal' : 'demo')) continue;
        for (let i = 1; i <= repeat; i++) {
          say(`── A. ${demo ? '시연' : '일반'} 모드 ${i}/${repeat}`);
          const flow = await runFlow({ demo, outageMs, makeAtMs, headed: values.headed, say });
          result.flows.push(flow);
          const wrong = Object.entries(judgeFlow(flow)).filter(([, ok]) => !ok);
          say(wrong.length ? `예상과 다름: ${wrong.map(([name]) => name).join(', ')}` : '모두 예상대로');
        }
      }
    }
    if (values.only.includes('b')) {
      for (let i = 1; i <= repeat; i++) {
        say(`── B. 초당 ${rate}건 ${i}/${repeat}`);
        const r = await runLoad({
          total: rate, warmS: 10, beforeS: 20, outageMs, afterS: 30,
          csv: join(out, `requests-${i}.csv`), watch, say,
        });
        result.loads.push(r);
        const wrong = Object.entries(judgeLoad(r)).filter(([, ok]) => !ok);
        say(wrong.length ? `예상과 다름: ${wrong.map(([name]) => name).join(', ')}` : '모두 예상대로');
      }
    }
  }
} catch (error) {
  result.error ??= mask(error.message);
  process.exitCode = 1;
} finally {
  if (!cleaning) {
    clearTimeout(limit);
    await cleanup().catch((e) => {
      result.error ??= mask(e.message);
      process.exitCode = 1;
    });
    console.log(`\n${writeResult()}`);
    say(`실험용 서버와 DB를 껐다. ${((Date.now() - startedAt) / 60_000).toFixed(1)}분 걸렸다`);
  }
}
