// 지금 코드를 production으로 빌드해 127.0.0.1:3001에서 띄운다. .env.local은 읽히더라도 아래 값이 이긴다.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_PORT, APP_URL, assertLocalUrl, assertTestDb, DB_URL, portInUse, sleep } from './guard.mjs';

export const APP_DIR = fileURLToPath(new URL('../..', import.meta.url));
const NEXT = 'node_modules/next/dist/bin/next';
const env = {
  ...process.env,
  DATABASE_URL: DB_URL,
  DEMO_DEFAULT: '0',
  PUBLIC_BASE_URL: '',
  NEXT_TELEMETRY_DISABLED: '1',
};

let server = null;

export async function buildApp({ skip, logFile }) {
  if (skip) {
    if (!existsSync(`${APP_DIR}/.next/BUILD_ID`)) throw new Error('빌드한 것이 없다. --skip-build를 빼고 실행한다');
    return;
  }
  const log = openSync(logFile, 'a');
  for (const args of [['scripts/build-data.mjs'], [NEXT, 'build']]) {
    await new Promise((done, fail) => {
      const child = spawn(process.execPath, args, { cwd: APP_DIR, env, stdio: ['ignore', log, log], windowsHide: true });
      child.on('error', fail);
      child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`빌드 실패. 기록: ${logFile}`))));
    });
  }
}

export async function startApp(logFile) {
  assertLocalUrl(APP_URL);
  assertTestDb(env.DATABASE_URL);
  if (await portInUse(APP_PORT)) throw new Error(`${APP_PORT} 포트를 이미 쓰고 있다. 그 서버를 끄고 다시 한다`);
  const log = openSync(logFile, 'a');
  server = spawn(process.execPath, [NEXT, 'start', '-p', String(APP_PORT), '-H', '127.0.0.1'], {
    cwd: APP_DIR,
    env,
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) throw new Error(`앱이 켜지지 않았다. 기록: ${logFile}`);
    if (await fetch(APP_URL).then((r) => r.ok, () => false)) return;
    await sleep(200);
  }
  throw new Error('앱이 30초 안에 켜지지 않았다');
}

export const appPid = () => server?.pid ?? null;

export function stopApp() {
  if (!server || server.exitCode !== null) return;
  try {
    execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } catch {
    server.kill();
  }
  server = null;
}
