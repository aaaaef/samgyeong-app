// 한 라운드를 돌리고 results/rounds.csv에 한 줄을 더한다.
//   node e2e/round.mjs <라운드 이름> <라운드 시드>
// 1라운드 = L1 대조 + L2 24번(8명 × 화면 3종) + L3 76번. 첫 실패에서 멈추지 않고 자동 재시도도 없다.
// 서버를 따로 켜 두었으면 REUSE_SERVER=1. L3_SEEDS=small:1080,large:1081을 주면 L3만 그 시드로 돌린다.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';

const [name, seed] = process.argv.slice(2);
if (!name || !/^\d+$/.test(seed ?? '')) throw new Error('쓰는 법: node e2e/round.mjs <라운드 이름> <시드>');
const l3only = Boolean(process.env.L3_SEEDS);
const used = () => 1 - os.freemem() / os.totalmem();
// 메모리가 85%를 넘으면 한 명으로 줄인다. WORKERS=1을 주면 늘 한 명이다
const workers = process.env.WORKERS === '1' || used() > 0.85 ? 1 : 2;
const json = `out/e2e/round-${name}-${seed}.json`;
mkdirSync('out/e2e', { recursive: true });
mkdirSync('e2e/results', { recursive: true });

const projects = ['l3-small', 'l3-iphone', 'l3-large'];
if (!l3only) projects.unshift('l1', 'l2-small', 'l2-iphone', 'l2-large');
const started = Date.now();
spawnSync(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', '-c', 'e2e', '--reporter=list,json', ...projects.map((p) => `--project=${p}`)],
  {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ROUND_SEED: seed, WORKERS: String(workers), PLAYWRIGHT_JSON_OUTPUT_NAME: `${process.cwd()}/${json}` },
  },
);

const report = JSON.parse(readFileSync(json, 'utf8'));
const runs = [];
const walk = (suite) => {
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests) runs.push({ project: t.projectName, title: spec.title, ok: t.status === 'expected' });
  }
  for (const child of suite.suites ?? []) walk(child);
};
report.suites.forEach(walk);
const of = (prefix) => runs.filter((r) => r.project.startsWith(prefix));
const bad = runs.filter((r) => !r.ok);
const uses = [...of('l2'), ...of('l3')];
const want = l3only ? process.env.L3_SEEDS.split(',').length : 100;
if (uses.length !== want) throw new Error(`사용 ${uses.length}번. ${want}번이어야 한다`);

const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const file = 'e2e/results/rounds.csv';
if (!existsSync(file)) {
  writeFileSync(file, '라운드,시드,검사한 커밋,L1 대조 건수,실행 수,실패 수,실패한 것,원인,고친 커밋,걸린 초,작업자 수\n');
}
const l1 = of('l1');
const compared = l1.length && l1.every((r) => r.ok) ? 69750 * 2 : l1.length ? '실패' : 0;
const failed = bad.map((r) => (r.title.match(/시드 \d+/)?.[0] ?? r.title.split(':')[0]) + ` (${r.project})`).join(' / ');
const row = [name, seed, commit, compared, uses.length, bad.length, failed, '', '', Math.round((Date.now() - started) / 1000), workers];
appendFileSync(file, `${row.map((v) => (/[",]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v)).join(',')}\n`);
console.log(`라운드 ${name}, 시드 ${seed}: 사용 ${uses.length}번 중 실패 ${bad.length}. 메모리 ${Math.round(used() * 100)}%`);
process.exitCode = bad.length ? 1 : 0;
