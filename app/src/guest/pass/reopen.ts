import type { PassLookup, PassResponse } from '@/contract/api';
import type { ApiError } from '@/contract/types';
import { retryDelay, TIMEOUT_MS } from '../retry';

async function lookUp(token: string): Promise<PassLookup> {
  try {
    const res = await fetch(`/api/passes/${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json()) as Partial<PassResponse & ApiError>;
    if (res.ok && body.pass) return { status: 'ok', pass: body.pass };
    const code = body.error?.code;
    return { status: code === 'not_found' || code === 'expired' ? code : 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

const isVisible = () => document.visibilityState === 'visible';

export interface Reopening {
  /** 바로 조회한다. 조회하는 중이면 그 답을 함께 기다린다 */
  now(): Promise<void>;
  stop(): void;
}

/**
 * 일시 오류인 통행첩을 열릴 때까지 다시 조회한다 (명세 S3). 보고 있는 화면에서만 한다.
 * 여전히 일시 오류면 화면에 알리지 않는다. 열렸거나 없거나 만료됐을 때만 onFound를 부른다.
 */
export function startReopening(token: string, onFound: (found: PassLookup) => void): Reopening {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let step = 0;
  let stopped = false;
  let asking: Promise<void> | null = null;

  const wait = () => {
    clearTimeout(timer);
    if (isVisible()) timer = setTimeout(ask, retryDelay(step++));
  };
  const ask = (): Promise<void> => {
    clearTimeout(timer);
    asking ??= lookUp(token).then((found) => {
      asking = null;
      if (stopped) return;
      if (found.status === 'unavailable') wait();
      else onFound(found);
    });
    return asking;
  };
  const now = () => {
    step = 0;
    return ask();
  };

  const onOnline = () => {
    if (isVisible()) void now();
  };
  const onVisibility = () => {
    if (isVisible()) void now();
    else clearTimeout(timer);
  };
  // 처음 열 때도 오는 사건이다. 뒤로 가기로 되살아난 화면만 다시 조회한다
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) onVisibility();
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('pageshow', onShow);
  document.addEventListener('visibilitychange', onVisibility);
  wait();

  return {
    now,
    stop() {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
