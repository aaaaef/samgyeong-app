import type { CreatePassRequest, ReturnRequest } from '@/contract/api';
import { isHubId } from '@/contract/places';
import { serviceInstant } from '@/contract/serviceDay';
import type { HubId, Pass } from '@/contract/types';

/*
 * 보낼 목록의 모양과 규칙 (명세 7번). 저장소와 시각은 인자로만 받는다.
 * 요청은 처음 만든 그대로 둔다. 키, 영업일, 시연 여부를 다시 만들지 않는다.
 */

export const MAX_ITEMS = 20;
const DEMO_LIFETIME_MS = 24 * 3_600_000;
/** 일반 통행첩이 끝나는, 영업일 다음 날 06:00 */
export const CLOSE_MIN = 1440 + 360;

export interface PassItem {
  kind: 'pass';
  /** 처음 저장을 시도한 실제 시각. 시연 요청은 이때부터 24시간까지만 보낸다 */
  firstTriedAt: number;
  request: CreatePassRequest;
}
/** 통행첩과 이을 수 있는 값(시도한 시각, 통행첩의 키)을 함께 두지 않는다 */
export interface ReturnItem {
  kind: 'return';
  request: ReturnRequest;
}
export type OutboxItem = PassItem | ReturnItem;

/** 나중에 저장된 통행첩 */
export interface SavedPass {
  key: string;
  token: string;
  hub: HubId;
  expiresAt: string;
  /**
   * 링크를 열거나 닫아 더 알리지 않는다. 지우지 않고 남겨야, 이 통행첩을 기다리는
   * 다른 탭이 저장된 것을 저장하지 못한 것으로 잘못 알리지 않는다
   */
  seen: boolean;
}

export interface Outbox {
  items: OutboxItem[];
  saved: SavedPass[];
  /** 끝내 저장하지 못하고 목록에서 뺀 통행첩이 있는가 */
  lost: boolean;
}
export const EMPTY_BOX: Outbox = { items: [], saved: [], lost: false };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function isItem(v: unknown): v is OutboxItem {
  if (!isObject(v) || !isObject(v.request)) return false;
  const { idempotencyKey, serviceDate } = v.request;
  if (typeof idempotencyKey !== 'string' || typeof serviceDate !== 'string') return false;
  if (Number.isNaN(serviceInstant(serviceDate, 0))) return false;
  if (v.kind === 'return') return true;
  return (
    v.kind === 'pass' && Number.isFinite(v.firstTriedAt) && typeof v.request.isDemo === 'boolean'
  );
}
const isSaved = (v: unknown): v is SavedPass =>
  isObject(v) &&
  typeof v.key === 'string' &&
  typeof v.token === 'string' &&
  isHubId(v.hub) &&
  typeof v.expiresAt === 'string';

/** 망가진 값은 버리고 읽을 수 있는 것만 남긴다 */
export function parseBox(raw: string | null): Outbox {
  if (raw === null) return EMPTY_BOX;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isObject(v)) return EMPTY_BOX;
    return {
      items: Array.isArray(v.items) ? v.items.filter(isItem) : [],
      saved: Array.isArray(v.saved)
        ? v.saved.filter(isSaved).map((s) => ({ ...s, seen: s.seen === true }))
        : [],
      lost: v.lost === true,
    };
  } catch {
    return EMPTY_BOX;
  }
}

/** 이 순간부터는 보내지 않는다 */
export function deadline(item: OutboxItem): number {
  return item.kind === 'pass' && item.request.isDemo
    ? item.firstTriedAt + DEMO_LIFETIME_MS
    : serviceInstant(item.request.serviceDate, CLOSE_MIN);
}

/** 기간이 지난 요청과 만료된 링크를 뺀다 */
export function prune(box: Outbox, nowMs: number): Outbox {
  const items = box.items.filter((i) => nowMs < deadline(i));
  const saved = box.saved.filter((s) => nowMs < Date.parse(s.expiresAt));
  if (items.length === box.items.length && saved.length === box.saved.length) return box;
  const lost = box.lost || box.items.some((i) => i.kind === 'pass' && !items.includes(i));
  return { items, saved, lost };
}

/** 목록이 가득 차면 null. 먼저 넣은 요청을 밀어내지 않는다 */
export const addItem = (box: Outbox, item: OutboxItem): Outbox | null =>
  box.items.length >= MAX_ITEMS ? null : { ...box, items: [...box.items, item] };

const without = (box: Outbox, key: string): OutboxItem[] =>
  box.items.filter((i) => i.request.idempotencyKey !== key);

/** 보내는 데 성공했다. 통행첩이면 링크를 남긴다 */
export function settleSent(box: Outbox, key: string, pass: Pass | null): Outbox {
  const items = without(box, key);
  if (!pass) return { ...box, items };
  // 다른 탭이 같은 요청을 먼저 보내 이미 열어 봤을 수 있다
  const seen = box.saved.some((s) => s.key === key && s.seen);
  const saved = { key, token: pass.token, hub: pass.hub, expiresAt: pass.expiresAt, seen };
  return {
    ...box,
    items,
    saved: [...box.saved.filter((s) => s.key !== key), saved].slice(-MAX_ITEMS),
  };
}

/** 다시 보내도 소용없는 요청이라 버린다 */
export const settleRejected = (box: Outbox, item: OutboxItem): Outbox => ({
  ...box,
  items: without(box, item.request.idempotencyKey),
  lost: box.lost || item.kind === 'pass',
});
