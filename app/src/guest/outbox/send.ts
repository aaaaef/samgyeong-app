import type { CreatePassRequest, PassResponse, ReturnRequest } from '@/contract/api';
import type { ApiErrorCode, Pass } from '@/contract/types';
import type { OutboxItem } from './box';

/** 서버는 DB를 최대 6초 기다린다. 그보다 길게 붙잡히면 통신 오류로 본다 */
const TIMEOUT_MS = 10_000;

export type SendResult =
  | { status: 'sent'; pass: Pass | null }
  /** 통신 오류나 503. 같은 키로 다시 보낸다. offline이면 서버에 닿지도 못했다 */
  | { status: 'retry'; offline: boolean }
  /** 400·409·422. 다시 보내지 않는다 */
  | { status: 'rejected'; code: ApiErrorCode | null };

const RETRY_STATUS: readonly number[] = [408, 429];

async function post(url: string, body: CreatePassRequest | ReturnRequest): Promise<SendResult> {
  let res: Response;
  let json: unknown = null;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // 화면 주소에 통행첩 주소(/p/…)나 가게 id가 들어 있다. 귀가 기록과 함께 보내지 않는다
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 204) json = await res.json().catch(() => null);
  } catch {
    return { status: 'retry', offline: true };
  }

  if (res.status >= 500 || RETRY_STATUS.includes(res.status)) return { status: 'retry', offline: false };
  if (res.status >= 400) {
    const code = (json as { error?: { code?: ApiErrorCode } } | null)?.error?.code ?? null;
    return { status: 'rejected', code };
  }
  if (res.status === 204) return { status: 'sent', pass: null };
  const pass = (json as Partial<PassResponse> | null)?.pass;
  // 와이파이 로그인 화면처럼 우리 서버가 아닌 곳의 답은 저장된 것으로 보지 않는다
  return typeof pass?.token === 'string' && typeof pass.expiresAt === 'string'
    ? { status: 'sent', pass }
    : { status: 'retry', offline: true };
}

export async function sendPass(request: CreatePassRequest): Promise<SendResult> {
  const result = await post('/api/passes', request);
  return result.status === 'sent' && !result.pass ? { status: 'retry', offline: true } : result;
}

export async function sendReturn(request: ReturnRequest): Promise<SendResult> {
  const result = await post('/api/returns', request);
  return result.status === 'sent' && result.pass ? { status: 'retry', offline: true } : result;
}

export const sendItem = (item: OutboxItem): Promise<SendResult> =>
  item.kind === 'pass' ? sendPass(item.request) : sendReturn(item.request);
