// E3. 재는 동안 프로세스별 CPU와 남은 메모리를 1초마다, DB 연결과 대기 상태를 0.5초마다 적는다.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cpus, freemem } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { connectDb } from './e4-db.mjs';
import { sleep } from './guard.mjs';
import { HOME } from './postgres.mjs';

export const WATCHER = 'e3-watch';

const dbPid = () => {
  try {
    return Number(readFileSync(join(HOME, 'pg-e4', 'postmaster.pid'), 'utf8').split('\n')[0]);
  } catch {
    return null;
  }
};

// 프로세스가 지금까지 쓴 CPU 시간(100ns 단위)을 1초마다 적는다. 실험이 강제로 꺼지면 스스로 끝난다
const PS = `while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) {
  $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $p = Get-CimInstance Win32_Process -Filter "Name='postgres.exe' or Name='node.exe' or Name='k6.exe'" |
    ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.Name),$($_.KernelModeTime + $_.UserModeTime)" }
  [Console]::Out.WriteLine("$t|" + ($p -join ';'))
  Start-Sleep -Milliseconds 1000
}`;

/** @param {() => { port: number, pid: number }[]} servers 지금 떠 있는 앱 서버 */
export function startWatch(servers) {
  /** { t, app: { 3001: n }, db, k6, all, freeGb } 코어 하나를 다 쓰면 100. all은 노트북 전체를 100으로 본 값 */
  const cpu = [];
  /** { t, byApp: { 이름: 연결 수 }, total, active, waits: ['종류:이름'] } */
  const connections = [];
  let last = null;
  let lastAll = null;
  let running = true;

  const shell = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  createInterface({ input: shell.stdout }).on('line', (line) => {
    const [t, rest = ''] = line.split('|');
    const db = dbPid();
    const apps = servers();
    const used = new Map();
    for (const item of rest.split(';').filter(Boolean)) {
      const [pid, parent, name, time] = item.split(',');
      const app = name === 'node.exe' ? apps.find((s) => s.pid === Number(pid) || s.pid === Number(parent)) : null;
      const role =
        name === 'k6.exe' ? 'k6'
        : app ? `app:${app.port}`
        : name === 'postgres.exe' && db !== null && (Number(pid) === db || Number(parent) === db) ? 'db'
        : null;
      if (role) used.set(pid, { role, time: Number(time) });
    }
    const ticks = cpus().reduce((s, { times: c }) => ({ idle: s.idle + c.idle, all: s.all + c.idle + c.user + c.sys + c.irq }), { idle: 0, all: 0 });
    if (last) {
      const row = { t: Number(t), app: {}, db: 0, k6: 0, all: 0, freeGb: freemem() / 2 ** 30 };
      const span = Number(t) - last.t;
      for (const [pid, { role, time }] of used) {
        const before = last.used.get(pid);
        if (!before) continue;
        const share = Math.max(0, (time - before.time) / 10_000 / span) * 100;
        if (role.startsWith('app:')) row.app[role.slice(4)] = (row.app[role.slice(4)] ?? 0) + share;
        else row[role] += share;
      }
      row.all = 100 * (1 - (ticks.idle - lastAll.idle) / Math.max(1, ticks.all - lastAll.all));
      cpu.push(row);
    }
    last = { t: Number(t), used };
    lastAll = ticks;
  });

  const watching = (async () => {
    let client = null;
    while (running) {
      const t = Date.now();
      try {
        client ??= await connectDb(WATCHER);
        const { rows } = await client.query(
          `select application_name as app, state, wait_event_type as type, wait_event as event
           from pg_stat_activity where datname = current_database() and application_name like 'e3-app%'`,
        );
        const byApp = {};
        const waits = [];
        let active = 0;
        for (const r of rows) {
          byApp[r.app] = (byApp[r.app] ?? 0) + 1;
          if (r.state !== 'active') continue;
          active++;
          waits.push(r.event ? `${r.type}:${r.event}` : '대기 없음(CPU)');
        }
        connections.push({ t, byApp, total: rows.length, active, waits });
      } catch {
        connections.push({ t, down: true });
        await client?.end().catch(() => {});
        client = null;
      }
      await sleep(500);
    }
    await client?.end().catch(() => {});
  })();

  return {
    cpu,
    connections,
    freeGb: () => freemem() / 2 ** 30,
    async stop() {
      running = false;
      shell.kill();
      await watching;
    },
  };
}

const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const max = (list) => (list.length ? Math.max(...list) : null);

/** from~to 사이에 잰 것을 한 줄로 줄인다 */
export function summarizeWatch(watch, from, to) {
  // 1초 표본은 앞 1초를 잰 값이다
  const cpu = watch.cpu.filter((c) => c.t - 1000 >= from && c.t <= to);
  const ports = [...new Set(cpu.flatMap((c) => Object.keys(c.app)))].sort();
  const stat = (pick) => ({ avg: avg(cpu.map(pick)), max: max(cpu.map(pick)) });
  const conns = watch.connections.filter((c) => c.t >= from && c.t <= to && !c.down);
  const names = [...new Set(conns.flatMap((c) => Object.keys(c.byApp)))].sort();
  const waits = {};
  for (const c of conns) for (const w of c.waits) waits[w] = (waits[w] ?? 0) + 1;
  return {
    cpuSamples: cpu.length,
    app: Object.fromEntries(ports.map((p) => [p, stat((c) => c.app[p] ?? 0)])),
    db: stat((c) => c.db),
    k6: stat((c) => c.k6),
    all: stat((c) => c.all),
    freeGbMin: cpu.length ? Math.min(...cpu.map((c) => c.freeGb)) : null,
    connSamples: conns.length,
    connDownSamples: watch.connections.filter((c) => c.t >= from && c.t <= to && c.down).length,
    connMaxByApp: Object.fromEntries(names.map((n) => [n, max(conns.map((c) => c.byApp[n] ?? 0))])),
    connMaxTotal: max(conns.map((c) => c.total)),
    activeAvg: avg(conns.map((c) => c.active)),
    activeMax: max(conns.map((c) => c.active)),
    /** 일하는 중인 연결을 볼 때마다 한 번씩 센 것 */
    waits,
  };
}
