'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { realNow } from '@/contract/clock';
import { KEYS, readStore, writeStore } from '@/contract/storage';
import type { Pass, StationId } from '@/contract/types';
import { retryDelay } from '../retry';
import {
  addItem,
  chooseSavedMe,
  deadline,
  EMPTY_BOX,
  parseBox,
  prune,
  settleRejected,
  settleSent,
  type Outbox,
  type OutboxItem,
} from './box';
import { sendItem } from './send';

/*
 * 저장하지 못한 요청을 다시 보낸다 (명세 7번). 서비스 워커가 아니라 열려 있는 화면이 한다.
 * 다시 보내는 때: 통신이 돌아왔을 때, 앱을 다시 열거나 다시 볼 때, 실패하고 retryDelay만큼 뒤.
 * 기다리는 시간과 기한은 모두 실제 시각이다.
 */

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};
const readRaw = () => readStore('local', KEYS.outbox);

/** 늘 저장된 최신 목록에서 고친다. 다른 탭이 넣은 요청을 잃지 않는다 */
function update(change: (box: Outbox) => Outbox): void {
  const box = parseBox(readRaw());
  const next = change(box);
  if (next === box) return;
  writeStore('local', KEYS.outbox, JSON.stringify(next));
  listeners.forEach((l) => l());
}

/** 첫 그리기에서는 빈 목록이다 */
export function useOutbox(): Outbox {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  return useMemo(() => (raw === null ? EMPTY_BOX : parseBox(raw)), [raw]);
}

/** 링크를 열었거나 닫았다 */
export const markSeen = (token: string): void =>
  update((box) =>
    box.saved.some((s) => s.token === token && !s.seen)
      ? { ...box, saved: box.saved.map((s) => (s.token === token ? { ...s, seen: true } : s)) }
      : box,
  );
/** 나중에 저장된 통행첩을 열어 '나는 누구'를 다시 골랐다 */
export const noteMe = (token: string, me: StationId): void =>
  update((box) => chooseSavedMe(box, token, me));
/** 기다리던 화면을 떠난 뒤에 저장됐다. 어느 화면에서든 링크를 알린다 */
export const noteSaved = (key: string, pass: Pass, me: StationId): void =>
  update((box) => settleSent(box, key, pass, me));
/** 기다리던 화면을 떠난 뒤에 저장하지 못했고, 다시 보내지도 않는다 */
export const noteLost = (): void => update((box) => (box.lost ? box : { ...box, lost: true }));
export const dismissLost = (): void => update((box) => (box.lost ? { ...box, lost: false } : box));

let timer: ReturnType<typeof setTimeout> | undefined;
let step = 0;
let running = false;

/** 목록이 남아 있으면 delay 뒤에 보낸다. 그 전에 기한이 되는 요청은 그때 빼고 남은 시간을 마저 기다린다 */
function wait(delay = retryDelay(step++)): void {
  clearTimeout(timer);
  const { items } = parseBox(readRaw());
  if (items.length === 0) return;
  const now = realNow().getTime();
  const untilDeadline = Math.max(0, Math.min(...items.map(deadline)) - now);
  if (delay < untilDeadline) {
    timer = setTimeout(flush, delay);
  } else {
    timer = setTimeout(() => {
      update((box) => prune(box, realNow().getTime()));
      wait(delay - untilDeadline);
    }, untilDeadline);
  }
}

async function flush(): Promise<void> {
  if (running) return;
  running = true;
  clearTimeout(timer);
  try {
    update((box) => prune(box, realNow().getTime()));
    for (const item of parseBox(readRaw()).items) {
      if (realNow().getTime() >= deadline(item)) continue;
      const result = await sendItem(item);
      const key = item.request.idempotencyKey;
      const me = item.kind === 'pass' ? item.me : undefined;
      if (result.status === 'sent') update((box) => settleSent(box, key, result.pass, me));
      else if (result.status === 'rejected') update((box) => settleRejected(box, item));
      else if (result.offline) break; // 나머지도 닿지 않는다
    }
  } finally {
    running = false;
    wait();
  }
}

/** 방금 실패한 요청을 넣는다. 목록이 가득 차면 넣지 않고 false */
export function enqueue(item: OutboxItem): boolean {
  let added = false;
  update((box) => {
    const next = addItem(prune(box, realNow().getTime()), item);
    added = next !== null;
    return next ?? box;
  });
  if (added) {
    step = 0;
    if (!running) wait();
  }
  return added;
}

/** 화면이 열려 있는 동안 다시 보낼 때를 지켜본다 */
export function startSync(): () => void {
  const again = () => {
    step = 0;
    void flush();
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') again();
  };
  window.addEventListener('online', again);
  window.addEventListener('pageshow', onVisible);
  document.addEventListener('visibilitychange', onVisible);
  again();
  return () => {
    window.removeEventListener('online', again);
    window.removeEventListener('pageshow', onVisible);
    document.removeEventListener('visibilitychange', onVisible);
    clearTimeout(timer);
  };
}
