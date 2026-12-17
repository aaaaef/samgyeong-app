// 실험이 이 컴퓨터의 실험용 서버와 DB에만 닿게 한다. 모든 스크립트가 일을 시작하기 전에 부른다.
import { statfsSync } from 'node:fs';
import { connect } from 'node:net';

export const APP_PORT = 3001;
export const APP_URL = `http://127.0.0.1:${APP_PORT}`;
export const DB_PORT = 5433;
export const DB_NAME = 'samgyeong_load';
export const DB_URL = `postgres://postgres@127.0.0.1:${DB_PORT}/${DB_NAME}`;

const LOCAL = ['localhost', '127.0.0.1'];
const MIN_FREE_GB = 10;

/** 대상이 이 컴퓨터가 아니면 바로 끝낸다 */
export function assertLocalUrl(raw) {
  const { hostname, protocol } = new URL(raw);
  if (protocol !== 'http:' || !LOCAL.includes(hostname)) {
    throw new Error('대상 주소가 localhost나 127.0.0.1이 아니다. 아무것도 보내지 않고 멈춘다');
  }
}

/** 멈추기, 지우기, 넣기 전에 부른다. 5433 포트의 samgyeong_load가 아니면 거부한다 */
export function assertTestDb(raw) {
  const { hostname, port, pathname, search } = new URL(raw);
  const ours =
    LOCAL.includes(hostname) && port === String(DB_PORT) && pathname === `/${DB_NAME}` && search === '';
  if (!ours) throw new Error(`실험용 DB(포트 ${DB_PORT}, ${DB_NAME})가 아니다. 건드리지 않고 멈춘다`);
}

export function freeGb(folder) {
  const { bavail, bsize } = statfsSync(folder);
  return (bavail * bsize) / 2 ** 30;
}
export function assertDisk(folder) {
  const free = freeGb(folder);
  if (free < MIN_FREE_GB) throw new Error(`남은 디스크가 ${free.toFixed(1)}GB다. ${MIN_FREE_GB}GB 이상 비운 뒤 다시 한다`);
}

export const portInUse = (port) =>
  new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1', timeout: 1000 });
    const done = (used) => {
      socket.destroy();
      resolve(used);
    };
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
    socket.on('timeout', () => done(false));
  });

/** 통행첩 주소와 멱등 키를 화면과 기록에서 가린다 */
export const mask = (text) =>
  String(text)
    .replace(/\/p(asses)?\/[A-Za-z0-9_-]{22}/g, '/p$1/…')
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '(키)');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sleepUntil = (at) => sleep(Math.max(0, at - Date.now()));
