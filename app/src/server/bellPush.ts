import { createHash, timingSafeEqual } from 'node:crypto';
import { sendNotification } from 'web-push';
import { usableBaseUrl } from '@/shared/publicUrl';
import { query } from './db';
import { ApiFailure } from './http';

/*
 * A6 알림 종 (F13). 알림 주소는 기기를 가리키는 값이라 울릴 시각 말고는 아무것도 함께 두지
 * 않는다. 알림 주소와 요청 본문은 로그에 남기지 않는다. 오류 로그에도 남기지 않는다.
 * 시각은 모두 실제 시각이다. 시연 시계를 쓰지 않는다.
 */

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  cronSecret: string;
}

/** 세 값이 모두 있을 때만 켜진다. 하나라도 없으면 null이고 A6은 모두 404다 */
export function pushConfig(): PushConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!publicKey || !privateKey || !cronSecret) return null;
  return { publicKey, privateKey, cronSecret };
}

/** 화면에 내려 주는 공개 키. 설정이 없으면 null이고 화면은 알림을 묻지 않는다 */
export const pushPublicKey = (): string | null => pushConfig()?.publicKey ?? null;

/** 이보다 가까운 종은 저장하지 않고 바로 기다렸다 보낸다 */
export const DIRECT_MS = 70_000;
/** tick이 한 번에 가져오는 범위. 밖의 예약 서비스가 매분 부른다 */
export const TICK_AHEAD_MS = 60_000;
/** 이보다 늦은 종은 보내지 않고 지운다. 늦게 온 '일어날 시간'은 틀린 안내다 */
export const STALE_MS = 600_000;
const EARLIEST_MS = 60_000;
const LATEST_MS = 86_400_000;
const MAX_ENDPOINT = 2000;
const TTL_S = 600;

const PUSH_HOSTS = ['fcm.googleapis.com'];
const PUSH_HOST_ENDS = ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'];

/** https이고 알림 서비스의 주소인가. 서버가 다른 곳으로 요청을 보내지 않게 한다 */
export function isPushEndpoint(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0 || v.length > MAX_ENDPOINT) return false;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_ENDS.some((end) => host.endsWith(end));
}

/** base64url로 쓴 n바이트인가 */
function isKey(v: unknown, bytes: number): v is string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,200}={0,2}$/.test(v)) return false;
  return Buffer.from(v, 'base64url').length === bytes;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export interface BellPush {
  endpoint: string;
  p256dh: string;
  auth: string;
  ringAt: Date;
}

function hasOnly(body: Record<string, unknown>, fields: string[]): boolean {
  return Object.keys(body).every((key) => fields.includes(key));
}

/** 정해진 항목 말고는 받지 않는다. 통행첩이나 귀가역과 이을 값이 들어오지 않게 한다 */
export function parseBellPush(body: Record<string, unknown>, now: Date): BellPush {
  const { subscription, ringAt } = body;
  const sub = (typeof subscription === 'object' && subscription !== null ? subscription : {}) as Record<
    string,
    unknown
  >;
  const keys = (typeof sub.keys === 'object' && sub.keys !== null ? sub.keys : {}) as Record<string, unknown>;
  const at = typeof ringAt === 'string' && ISO.test(ringAt) ? Date.parse(ringAt) : NaN;
  if (
    !hasOnly(body, ['subscription', 'ringAt']) ||
    // 브라우저의 구독 정보에는 expirationTime이 함께 온다. 받되 쓰지 않는다
    !hasOnly(sub, ['endpoint', 'keys', 'expirationTime']) ||
    !hasOnly(keys, ['p256dh', 'auth']) ||
    !isPushEndpoint(sub.endpoint) ||
    !isKey(keys.p256dh, 65) ||
    !isKey(keys.auth, 16) ||
    !Number.isFinite(at) ||
    at < now.getTime() - EARLIEST_MS ||
    at > now.getTime() + LATEST_MS
  ) {
    throw new ApiFailure('invalid_input');
  }
  return { endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth, ringAt: new Date(at) };
}

/** 응답을 보낸 뒤에 할 일. 없으면 null */
export type Later = (() => Promise<void>) | null;

/**
 * 알림 종 저장. 70초 안에 울릴 종은 저장하지 않고, 응답 뒤에 그 시각까지 기다려 바로 보낸다.
 * 이때 먼저 저장해 둔 같은 기기의 종은 지운다. 두 번 울리지 않게 하기 위해서다.
 */
export async function saveBellPush(body: Record<string, unknown>, config: PushConfig): Promise<Later> {
  const now = new Date();
  const bell = parseBellPush(body, now);
  if (bell.ringAt.getTime() - now.getTime() <= DIRECT_MS) {
    await query('delete from bell_pushes where endpoint = $1', [bell.endpoint]);
    return () => ringAll([bell], config);
  }
  await query(
    `insert into bell_pushes (endpoint, p256dh, auth, ring_at) values ($1, $2, $3, $4)
     on conflict (endpoint) do update
       set p256dh = excluded.p256dh, auth = excluded.auth, ring_at = excluded.ring_at`,
    [bell.endpoint, bell.p256dh, bell.auth, bell.ringAt],
  );
  return null;
}

/** 알림 종 지우기. 없어도 된다 */
export async function removeBellPush(body: Record<string, unknown>): Promise<void> {
  const { endpoint } = body;
  if (!hasOnly(body, ['endpoint']) || !isPushEndpoint(endpoint)) throw new ApiFailure('invalid_input');
  await query('delete from bell_pushes where endpoint = $1', [endpoint]);
}

/** 길이가 달라도 걸리는 시간이 같게, 해시끼리 비교한다 */
export function isCronCall(request: Request, config: PushConfig): boolean {
  const given = request.headers.get('authorization') ?? '';
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(given), digest(`Bearer ${config.cronSecret}`));
}

interface Row {
  endpoint: string;
  p256dh: string;
  auth: string;
  ring_at: Date;
}

/**
 * 곧 울릴 종을 지우면서 가져온다. 지운 줄만 돌아오므로 tick이 겹쳐 불려도 같은 종을 두 번
 * 보내지 않는다. 10분 넘게 지난 줄은 같이 지우되 보내지 않는다.
 */
export async function claimBellPushes(config: PushConfig): Promise<{ claimed: number; later: Later }> {
  const now = Date.now();
  const rows = await query<Row>(
    `delete from bell_pushes where ring_at <= $1 returning endpoint, p256dh, auth, ring_at`,
    [new Date(now + TICK_AHEAD_MS)],
  );
  const due = rows
    .map((r) => ({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, ringAt: new Date(r.ring_at) }))
    .filter((b) => b.ringAt.getTime() >= now - STALE_MS);
  return { claimed: due.length, later: due.length > 0 ? () => ringAll(due, config) : null };
}

const sleepUntil = (at: number): Promise<void> =>
  new Promise((done) => setTimeout(done, Math.max(0, at - Date.now())));

/** PUBLIC_BASE_URL이 https 주소면 그것을, 아니면 형식만 맞춘 주소를 알림 서비스에 보낸다 */
function vapidSubject(): string {
  const base = usableBaseUrl(process.env.PUBLIC_BASE_URL);
  return base?.startsWith('https://') ? base : 'https://samgyeong.example';
}

async function ringAll(bells: BellPush[], config: PushConfig): Promise<void> {
  await Promise.all(bells.map((bell) => ring(bell, config)));
}

/** 그 시각까지 기다려 한 번 보낸다. 실패해도 다시 보내지 않는다 */
async function ring(bell: BellPush, config: PushConfig): Promise<void> {
  await sleepUntil(bell.ringAt.getTime());
  try {
    await sendNotification(
      { endpoint: bell.endpoint, keys: { p256dh: bell.p256dh, auth: bell.auth } },
      JSON.stringify({ type: 'bell' }),
      {
        vapidDetails: {
          subject: vapidSubject(),
          publicKey: config.publicKey,
          privateKey: config.privateKey,
        },
        TTL: TTL_S,
        urgency: 'high',
      },
    );
  } catch (error) {
    // 오류에는 알림 주소가 들어 있다. 응답 번호만 남긴다. 404와 410은 없어진 주소라 적지 않는다
    const status = (error as { statusCode?: unknown } | null)?.statusCode;
    if (status === 404 || status === 410) return;
    console.error(`[서버 오류] 알림 종 전송: ${typeof status === 'number' ? status : 'unknown'}`);
  }
}
