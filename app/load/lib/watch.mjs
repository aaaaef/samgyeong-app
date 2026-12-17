// 실험 중 CPU와 DB 연결을 1초와 0.5초마다 잰다.
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { createInterface } from 'node:readline';
import { DB_URL, sleep } from './guard.mjs';
import { connectTo, isWatcher, postmasterPid } from './postgres.mjs';

// 프로세스가 지금까지 쓴 CPU 시간(100ns 단위)을 1초마다 적는다
// 실험이 강제로 꺼지면 이 프로세스도 스스로 끝난다
const PS = `while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) {
  $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $p = Get-CimInstance Win32_Process -Filter "Name='postgres.exe' or Name='node.exe' or Name='k6.exe'" |
    ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.Name),$($_.KernelModeTime + $_.UserModeTime)" }
  [Console]::Out.WriteLine("$t|" + ($p -join ';'))
  Start-Sleep -Milliseconds 1000
}`;

/** @param {() => number | null} appPid */
export function startWatch(appPid) {
  const cpu = []; // { t, app, db, k6, all } 코어 하나를 다 쓰면 100. all은 노트북 전체를 100으로 본 값
  const connections = []; // { t, down } 또는 { t, total, active, waits }
  let last = null;
  let lastAll = null;
  let running = true;

  const shell = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  createInterface({ input: shell.stdout }).on('line', (line) => {
    const [t, rest = ''] = line.split('|');
    const db = postmasterPid();
    const app = appPid();
    const used = new Map();
    for (const item of rest.split(';').filter(Boolean)) {
      const [pid, parent, name, time] = item.split(',');
      const role =
        name === 'k6.exe' ? 'k6'
        : Number(pid) === app || (name === 'node.exe' && Number(parent) === app) ? 'app'
        : name === 'postgres.exe' && db !== null && (Number(pid) === db || Number(parent) === db) ? 'db'
        : null;
      if (role) used.set(pid, { role, time: Number(time) });
    }
    const ticks = cpus().reduce(
      (sum, { times }) => ({
        idle: sum.idle + times.idle,
        all: sum.all + times.idle + times.user + times.sys + times.irq,
      }),
      { idle: 0, all: 0 },
    );
    if (last) {
      const row = { t: Number(t), app: 0, db: 0, k6: 0, all: 0 };
      const span = Number(t) - last.t;
      for (const [pid, { role, time }] of used) {
        const before = last.used.get(pid);
        if (before) row[role] += Math.max(0, (time - before.time) / 10_000 / span) * 100;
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
        client ??= await connectTo(DB_URL);
        const { rows } = await client.query(
          `select count(*)::int as total, count(*) filter (where state = 'active')::int as active,
                  coalesce(json_agg(wait_event_type || ':' || wait_event) filter (where state = 'active' and wait_event is not null), '[]') as waits
           from pg_stat_activity where datname = current_database() and not (${isWatcher})`,
        );
        connections.push({ t, ...rows[0] });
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
    async stop() {
      running = false;
      shell.kill();
      await watching;
    },
  };
}
