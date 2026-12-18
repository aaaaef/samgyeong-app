// 시계와 DB 연결을 정해서 앱 서버를 따로 켠다. DB 서비스는 멈추지 않고, 앱과 DB 사이의 중계 포트를 여닫는다.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import net from 'node:net';
import { databaseUrl } from './db';

const PORT = Number(process.env.PORT ?? 3001);
const URL_ = `http://localhost:${PORT}`;

/** DB 앞의 중계 포트. close()하면 앱에게는 DB가 꺼진 것과 같다 */
export class DbGate {
  private server: net.Server | null = null;
  private readonly sockets = new Set<net.Socket>();
  port = 0;
  async open(): Promise<void> {
    if (this.server) return;
    const server = net.createServer((from) => {
      const to = net.connect(Number(databaseUrl.port || 5432), databaseUrl.hostname);
      for (const s of [from, to]) {
        this.sockets.add(s);
        s.on('close', () => this.sockets.delete(s));
        s.on('error', () => (from.destroy(), to.destroy()));
      }
      from.pipe(to).pipe(from);
    });
    await new Promise<void>((done) => server.listen(this.port, '127.0.0.1', done));
    this.port = (server.address() as net.AddressInfo).port;
    this.server = server;
  }
  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  }
  get url(): string {
    const url = new URL(databaseUrl);
    url.hostname = '127.0.0.1';
    url.port = String(this.port);
    return url.href;
  }
}

let running: ChildProcess | null = null;
export function stopServer(): void {
  if (!running?.pid || running.exitCode !== null) return;
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/PID', String(running.pid), '/T', '/F'], { stdio: 'ignore' });
  } else running.kill('SIGKILL');
  running = null;
}
/** 이미 빌드한 앱을 켠다. at을 주면 서버의 지금이 그 시각이 된다 */
export async function startServer(options: { at?: Date; db?: string } = {}): Promise<void> {
  stopServer();
  for (let i = 0; i < 50 && (await fetch(URL_).then(() => true, () => false)); i += 1) {
    if (i === 49) throw new Error(`${PORT} 포트를 다른 서버가 쓰고 있다`);
    await new Promise((r) => setTimeout(r, 100));
  }
  mkdirSync('out/e2e', { recursive: true });
  const log = openSync('out/e2e/server.log', 'a');
  running = spawn(
    process.execPath,
    ['--require', './e2e/lib/shift-time.cjs', 'node_modules/next/dist/bin/next', 'start', '-p', String(PORT)],
    {
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        DATABASE_URL: options.db ?? databaseUrl.href,
        E2E_CLOCK_OFFSET_MS: String(options.at ? options.at.getTime() - Date.now() : 0),
      },
    },
  );
  for (let i = 0; i < 150; i += 1) {
    if (await fetch(URL_).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('앱이 30초 안에 켜지지 않았다');
}
