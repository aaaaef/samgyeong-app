// E4 리포트 집계 실험. 명령은 seed, check, measure, save-cost, qr, drop이다. 쓰는 법은 README.md에 있다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_DIR } from './lib/app.mjs';
import { compare, mustMatch, tamper } from './lib/e4-check.mjs';
import { assertOurs, closeDb, connectDb, dropDb, openDb, readMeta } from './lib/e4-db.mjs';
import { measure } from './lib/e4-measure.mjs';
import { areaTable, checkTable, measureTables, qrTables, saveTable, seedTables, tamperTable } from './lib/e4-report.mjs';
import { dropQr, measureQr } from './lib/e4-qr.mjs';
import { measureSaves, undoSaves } from './lib/e4-save.mjs';
import { describeSeed, estimateGb, seed, SEED } from './lib/e4-seed.mjs';
import { assertDisk, assertTestDb, DB_URL, freeGb, mask, sleep } from './lib/guard.mjs';
import { HOME } from './lib/postgres.mjs';

const LIMIT_MS = 45 * 60_000;
const MIN_LEFT_GB = 10;
const SIZES = { '10000': 10_000, '1000000': 1_000_000, '10000000': 10_000_000 };

const { values, positionals: [command] } = parseArgs({
  allowPositionals: true,
  options: { rows: { type: 'string' }, today: { type: 'string' }, shops: { type: 'string' }, saves: { type: 'string', default: '5000' } },
});
const COMMANDS = ['seed', 'check', 'measure', 'save-cost', 'qr', 'drop'];
if (!COMMANDS.includes(command)) throw new Error(`명령은 ${COMMANDS.join(', ')} 가운데 하나다`);
const rows = SIZES[values.rows];
const today = values.today;
if ((command === 'seed' || command === 'qr') && !rows) throw new Error(`--rows는 ${Object.keys(SIZES).join(', ')} 가운데 하나다`);
if (command === 'qr' ? !['many', 'two'].includes(values.shops) : values.shops) throw new Error('--shops는 qr에서만 쓰고 many와 two 가운데 하나다');
if (command === 'seed') {
  const ms = Date.parse(`${today}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today ?? '') || Number.isNaN(ms) || !new Date(ms).toISOString().startsWith(today)) {
    throw new Error('--today=2026-12-18처럼 기준이 되는 영업일을 적는다');
  }
} else if ((values.rows && command !== 'qr') || today) throw new Error('--rows는 seed와 qr, --today는 seed에서만 쓴다. 다른 명령은 넣어 둔 자료의 값을 쓴다');
const saves = Number(values.saves);
if (!Number.isInteger(saves) || saves < 100 || saves > 20_000) throw new Error('--saves는 100~20000 사이의 정수다');

const startedAt = Date.now();
const say = (text) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${mask(text)}`);
const git = (...args) => execFileSync('git', args, { cwd: APP_DIR, encoding: 'utf8' }).trim();

const ticks = () => cpus().reduce((s, { times: t }) => ({ idle: s.idle + t.idle, all: s.all + t.idle + t.user + t.sys + t.irq }), { idle: 0, all: 0 });
const cpuSince = (from) => {
  const now = ticks();
  return 100 * (1 - (now.idle - from.idle) / Math.max(1, now.all - from.all));
};

if (command === 'drop') {
  say((await dropDb()) ? 'E4 DB와 자료를 지웠다' : '지울 E4 자료가 없다');
  process.exit();
}

const result = {
  command,
  startedAt: new Date(startedAt).toISOString(),
  commit: git('rev-parse', '--short', 'HEAD'),
  /** 커밋하지 않은 코드로 잰 값은 커밋과 짝지을 수 없다 */
  appChanged: git('status', '--porcelain', '--', '.').length > 0,
  machine: { cpu: cpus()[0].model.trim(), cores: cpus().length, memoryGb: Number((totalmem() / 2 ** 30).toFixed(1)), node: process.version },
  error: null,
};
const stamp = new Date(startedAt + 9 * 3_600_000).toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '');
const out = join(fileURLToPath(new URL('./results/raw/', import.meta.url)), `e4-${stamp}-${command}`);
const parts = [];

function writeResult() {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 1));
  const data = result.data ? `자료 ${result.data.rows.toLocaleString('en')}건씩, 기준일 ${result.data.today}, 시드 ${result.data.seed}, 지문 ${result.data.fingerprint}` : '';
  const text = mask([
    `# E4 ${command} ${result.startedAt}`, '',
    `커밋 ${result.commit}${result.appChanged ? ' (커밋하지 않은 변경 있음)' : ''}. ${data}`, '',
    ...(result.data && result.data.rows < 1_000_000 ? ['**명령이 맞게 도는지 보는 작은 자료다. 시간은 결과로 쓰지 않는다.**', ''] : []),
    ...(result.error ? [`**끝까지 하지 못했다: ${result.error}**`, ''] : []),
    ...parts,
  ].join('\n'));
  writeFileSync(join(out, 'summary.md'), text);
  return text;
}

let opened = false;
let stopping = false;
async function stopEarly(reason) {
  if (stopping) return;
  stopping = true;
  result.error = reason;
  say(reason);
  await closeDb().catch((e) => say(e.message));
  writeResult();
  process.exit(1);
}
const limit = setTimeout(() => void stopEarly('45분을 넘겨 멈췄다'), LIMIT_MS);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => void stopEarly('사람이 멈췄다'));

async function withDb(work) {
  const client = await connectDb();
  try {
    await assertOurs(client);
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

try {
  assertTestDb(DB_URL);
  if (command === 'seed' || command === 'qr') {
    const disk = dirname(HOME);
    assertDisk(disk);
    const need = command === 'qr' ? (rows * 260) / 2 ** 30 + 1 : estimateGb(rows);
    say(`남은 디스크 ${freeGb(disk).toFixed(0)}GB. ${rows.toLocaleString('en')}건씩 넣는 데 약 ${need < 0.1 ? '0.1GB보다 적게' : `${need.toFixed(1)}GB`} 쓴다`);
    // 이미 든 자료는 커밋할 때까지 지워지지 않으므로 빼 주지 않고 셈한다
    if (freeGb(disk) - need < MIN_LEFT_GB) throw new Error(`넣고 나면 디스크가 ${MIN_LEFT_GB}GB보다 적게 남는다. 비운 뒤 다시 한다`);
  }
  await openDb({ create: command === 'seed' });
  opened = true;
  [{ version: result.machine.postgres }] = await withDb(async (c) => (await c.query(`select split_part(version(), ',', 1) as version`)).rows);

  if (command === 'seed') {
    await withDb(async (c) => {
      result.times = await seed(c, { rows, today, say });
      result.data = await readMeta(c);
      result.seeded = await describeSeed(c);
      result.compare = await compare(c, today);
    });
    parts.push(seedTables(result.times, result.seeded), checkTable(result.compare));
    if (result.compare.some((r) => !r.same)) throw new Error('원본과 집계표가 다르다');
  } else {
    const undone = await withDb(async (c) => {
      result.data = await readMeta(c);
      await dropQr(c); // 앞 실행이 강제로 꺼져 남겼을 수 있다
      return undoSaves(c, result.data);
    });
    if (undone) say(`앞 실행이 더한 기록 ${undone}건을 치웠다`);
    result.compare = await withDb((c) => mustMatch(c, result.data.today));
    parts.push(checkTable(result.compare));
    say('대조: 원본과 집계표가 같다');
  }

  if (command === 'check') {
    result.tamper = await withDb(async (c) => {
      const r = await tamper(c, result.data.today);
      await mustMatch(c, result.data.today); // 되돌아왔는지 본다
      await c.query('vacuum return_records, report_rollup');
      return r;
    });
    parts.push(tamperTable(result.tamper));
    if (result.tamper.cases.some((c) => !c.ok)) throw new Error('일부러 어긋나게 한 것을 대조가 바르게 가리지 못했다');
  }
  if (command === 'measure' || command === 'save-cost' || command === 'qr') {
    const before = ticks();
    await sleep(3000);
    result.idleCpu = cpuSince(before);
    say(`재기 전 3초 동안 노트북 전체 CPU ${result.idleCpu.toFixed(0)}%${result.idleCpu > 20 ? '. 다른 일이 돌고 있어 숫자가 흔들릴 수 있다' : ''}`);
    const from = ticks();
    if (command === 'measure') {
      result.measured = await measure(result.data.today, say);
      parts.push(measureTables(result.measured));
    } else if (command === 'qr') {
      try {
        result.qr = await measureQr({ rows, today: result.data.today, shops: values.shops, saves }, say);
      } finally {
        await withDb(dropQr);
      }
      result.after = await withDb((c) => mustMatch(c, result.data.today));
      parts.push(qrTables(result.qr), 'QR 자료를 지운 뒤 귀가 기록을 다시 대조했다.', '', areaTable(result.after));
    } else {
      try {
        result.saved = await withDb((c) => measureSaves(c, result.data, saves, say));
      } finally {
        result.undone = await withDb((c) => undoSaves(c, result.data));
      }
      result.after = await withDb((c) => mustMatch(c, result.data.today));
      parts.push(saveTable(result.saved), `재느라 더한 ${result.undone.toLocaleString('en')}건을 지운 뒤 다시 대조했다.`, '', areaTable(result.after));
    }
    result.busyCpu = cpuSince(from);
    parts.push(`노트북 전체 CPU: 재기 전 ${result.idleCpu.toFixed(0)}%, 재는 동안 ${result.busyCpu.toFixed(0)}% (모든 코어가 100%)`, '');
  }
} catch (error) {
  result.error ??= mask(error.message);
  process.exitCode = 1;
} finally {
  if (!stopping) {
    clearTimeout(limit);
    await closeDb().catch((e) => {
      result.error ??= mask(e.message);
      process.exitCode = 1;
    });
    console.log(`\n${writeResult()}`);
    say(`${opened ? 'E4 DB를 껐다. 자료는 남아 있다. ' : ''}${((Date.now() - startedAt) / 1000).toFixed(0)}초 걸렸다`);
  }
}
