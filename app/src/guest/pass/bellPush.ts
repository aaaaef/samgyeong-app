'use client';

import { useSyncExternalStore } from 'react';

/*
 * 알림 종 (명세 B1-1, F13). 화면이 꺼지거나 닫혀도 종 시각에 휴대폰 알림이 오게 한다.
 * 서버로 보내는 것은 알림 주소와 울릴 실제 시각뿐이다. 통행첩 주소와 귀가역은 보내지 않는다.
 * 공개 키(key)가 없으면 서버에 설정이 없는 것이다. 이때는 아무 요청도 보내지 않는다.
 * 여기서 실패한 일은 모두 조용히 넘긴다. 화면 안의 종은 알림과 상관없이 켜진다.
 */

export type PushStatus = 'on' | 'install' | 'denied' | 'off';

export const PUSH_WORDS: Record<PushStatus, string> = {
  on: '화면이 꺼져도 알림으로 울려요',
  install: '홈 화면에 추가하면 화면이 꺼져도 울려요. 지금은 화면이 꺼지거나 닫히면 제때 울리지 않아요',
  denied: '알림이 꺼져 있어요. 화면이 꺼지거나 닫히면 제때 울리지 않아요',
  off: '화면이 꺼지거나 닫히면 제때 울리지 않아요',
};

const API = '/api/bell-push';
/** 서버가 받는 가장 먼 시각 */
export const PUSH_MAX_AHEAD_MS = 86_400_000;
/** 서비스 워커가 없는 화면(개발 서버)에서 기다리는 한도 */
const READY_WAIT_MS = 3000;
/** 시연 시계에서 계산한 시각은 초 경계에서 1초쯤 흔들린다. 이 안의 차이는 같은 시각으로 본다 */
const SAME_MS = 1500;

/* ---- 기기 ---- */

const canPush = (): boolean =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

/** 아이폰·아이패드의 브라우저 탭. 홈 화면에 추가한 앱에서만 알림을 쓸 수 있다 */
export function isIosTab(): boolean {
  if (typeof window === 'undefined' || Reflect.has(window, 'PushManager')) return false;
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // 아이패드는 맥이라고 알린다
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  return ios && !standalone;
}

/* ---- 상태 ---- */

let status: PushStatus = 'off';
const listeners = new Set<() => void>();
function setStatus(next: PushStatus): void {
  if (status === next) return;
  status = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** 종 아래 안내에 쓰는 상태. 종을 켠 동안에만 뜻이 있다 */
export function usePushStatus(key: string | null): PushStatus {
  const now = useSyncExternalStore<PushStatus>(subscribe, () => status, () => 'off');
  return key && isIosTab() ? 'install' : now;
}

/* ---- 구독 ---- */

let registration: Promise<ServiceWorkerRegistration | null> | null = null;
function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  registration ??= Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((done) => setTimeout(() => done(null), READY_WAIT_MS)),
  ]).catch(() => null);
  return registration;
}

const toBytes = (base64url: string): Uint8Array<ArrayBuffer> => {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(text.length));
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
};
const sameKey = (held: ArrayBuffer | null | undefined, key: Uint8Array): boolean => {
  if (!held) return true; // 알려 주지 않는 브라우저는 믿는다
  const a = new Uint8Array(held);
  return a.length === key.length && a.every((v, i) => v === key[i]);
};

/** 이미 있는 구독. 새로 만들지 않는다 */
async function heldSubscription(): Promise<PushSubscription | null> {
  const reg = await getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function subscribeWith(key: string): Promise<PushSubscription | null> {
  const reg = await getRegistration();
  if (!reg) return null;
  const serverKey = toBytes(key);
  const held = await reg.pushManager.getSubscription();
  if (held && sameKey(held.options?.applicationServerKey, serverKey)) return held;
  // 서버 키가 바뀌었으면 옛 구독으로는 받지 못한다
  if (held) await held.unsubscribe();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
}

/** 이번에 누른 것으로 물은 결과 */
let asked: Promise<PushSubscription | null> | null = null;
let refused = false;

/**
 * '내 종 켜기'를 누르는 그 누름 안에서 부른다. 아이폰은 누름 밖에서 물으면 거절한다.
 * 기다리지 않는다. 결과는 wantPush가 이어서 쓴다.
 */
export function askPush(key: string | null): void {
  if (!key || !canPush()) return;
  try {
    const permission =
      Notification.permission === 'default'
        ? Promise.resolve(Notification.requestPermission())
        : Promise.resolve(Notification.permission);
    asked = permission
      .then((p) => {
        refused = p !== 'granted';
        return refused ? null : subscribeWith(key);
      })
      .catch(() => null);
  } catch {
    asked = null;
  }
}

/* ---- 서버에 맞추기 ---- */

async function send(method: 'PUT' | 'DELETE', body: unknown): Promise<boolean> {
  // 통신이 없을 때는 보내지 않는다. 실패한 요청은 콘솔에 오류를 남긴다
  if (navigator.onLine === false) return false;
  try {
    const res = await fetch(API, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    });
    return res.status === 204;
  } catch {
    return false;
  }
}

/** 한국 시간으로 쓴 ISO 8601. 예: 2026-12-18T23:08:00+09:00 */
const kstIso = (ms: number): string =>
  `${new Date(Math.round(ms / 1000) * 1000 + 9 * 3_600_000).toISOString().slice(0, 19)}+09:00`;

async function apply(key: string, ringAt: number | null): Promise<void> {
  if (!canPush()) return setStatus('off');
  if (ringAt === null) {
    setStatus('off');
    const held = await (asked ?? heldSubscription());
    if (held) await send('DELETE', { endpoint: held.endpoint });
    return;
  }
  const sub =
    (await asked) ?? (Notification.permission === 'granted' ? await subscribeWith(key) : null);
  if (!sub) {
    const denied = Notification.permission === 'denied' || refused;
    return setStatus(denied ? 'denied' : 'off');
  }
  const { endpoint, keys } = sub.toJSON();
  const saved = await send('PUT', {
    subscription: { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } },
    ringAt: kstIso(ringAt),
  });
  setStatus(saved ? 'on' : 'off');
}

/** undefined는 아직 맞춘 적 없음 */
let wanted: number | null | undefined;
let applied: number | null | undefined;
let wantedKey: string | null = null;
let running = false;
let watching = false;

const same = (a: number | null | undefined, b: number | null | undefined): boolean =>
  a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= SAME_MS);

async function run(): Promise<void> {
  if (running || !wantedKey) return;
  running = true;
  try {
    while (!same(wanted, applied) && wanted !== undefined) {
      const next = wanted;
      await apply(wantedKey, next).catch(() => setStatus('off'));
      applied = next;
    }
  } finally {
    running = false;
  }
}

/**
 * 서버의 알림 종을 이 시각(실제 시각, ms)으로 맞춘다. null이면 지운다.
 * 같은 값으로 여러 번 불러도 한 번만 보낸다. 화면이 그릴 때마다 불러도 된다.
 */
export function wantPush(key: string | null, ringAt: number | null): void {
  if (!key || typeof window === 'undefined') return;
  wantedKey = key;
  if (!watching) {
    watching = true;
    // 통신이 끊겨 보내지 못한 것은 돌아왔을 때 한 번 더 맞춘다
    window.addEventListener('online', () => {
      if (status !== 'on') applied = undefined;
      void run();
    });
  }
  if (same(wanted, ringAt)) return;
  wanted = ringAt;
  void run();
}
