'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { isDemoMode, resetDemoClock, useDemoMode } from './clock';
import { isStationId, MAX_MEMBERS, WALK_DEFAULT, WALK_MAX, WALK_MIN } from './places';
import { KEYS, readStore, writeStore } from './storage';
import type { StationId } from './types';

/** 편집 중인 일행. 일반 모드와 시연 모드는 서로 다른 곳에 저장한다 */
export interface Party {
  members: StationId[];
  walkMin: number;
}

export const EMPTY_PARTY: Party = { members: [], walkMin: WALK_DEFAULT };
export const DEMO_PARTY: Party = { members: ['daehwa', 'bupyeong'], walkMin: WALK_DEFAULT };

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};

const readRaw = (demo: boolean): string | null =>
  demo ? readStore('session', KEYS.demoParty) : readStore('local', KEYS.party);

function isParty(v: unknown): v is Party {
  const { members, walkMin } = (v ?? {}) as Partial<Party>;
  return (
    Array.isArray(members) &&
    members.length <= MAX_MEMBERS &&
    members.every(isStationId) &&
    Number.isInteger(walkMin) &&
    walkMin! >= WALK_MIN &&
    walkMin! <= WALK_MAX
  );
}

/** 저장된 글자를 일행으로 바꾼다. 저장한 적이 없거나 망가졌으면 null */
export function parseParty(raw: string | null): Party | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isParty(v) ? { members: [...v.members], walkMin: v.walkMin } : null;
  } catch {
    return null;
  }
}

type PartyChange = Party | ((latest: Party) => Party);

/** 5명째나 도보 31분처럼 범위를 벗어난 변경은 무시하고 지금 일행을 지킨다 */
export function applyChange(latest: Party, change: PartyChange): Party {
  const next = typeof change === 'function' ? change(latest) : change;
  return isParty(next) ? next : latest;
}

function writeParty(demo: boolean, party: Party): void {
  const raw = JSON.stringify({ members: party.members, walkMin: party.walkMin });
  if (demo) writeStore('session', KEYS.demoParty, raw);
  else writeStore('local', KEYS.party, raw);
  emit();
}

/** '예시 처음부터': 시연 일행, 도보, 시연 시계만 되돌린다. 일반 모드 일행은 그대로다 */
export function resetDemoExample(): void {
  writeParty(true, DEMO_PARTY);
  resetDemoClock();
}

/**
 * 대문이 부른다 (명세 '대문'). 시연 탭에 저장된 일행이 없으면 빈 일행을 적어 둔다.
 * 그러면 S1이 예시를 넣지 않고 0명 화면에서 시작한다. 이미 있는 일행은 건드리지 않는다.
 */
export function startDemoEmpty(): void {
  if (isDemoMode() && parseParty(readRaw(true)) === null) writeParty(true, EMPTY_PARTY);
}

export interface PartyStore {
  /** 저장소를 읽기 전에는 false. 이때는 party로 판단하지 않는다 */
  ready: boolean;
  demo: boolean;
  party: Party;
  /**
   * 함수를 주면 늘 저장된 최신 값을 받는다. 연속으로 눌러도 앞의 변경을 잃지 않는다.
   * 범위를 벗어난 변경은 무시한다.
   */
  setParty(change: PartyChange): void;
}

/**
 * seedDemo는 S1만 켠다. 시연 탭에 저장된 일행이 없을 때 대화·부평을 넣는다.
 * 사용자가 비운 일행은 저장된 것이므로 다시 채우지 않는다.
 */
export function useParty(options: { seedDemo?: boolean } = {}): PartyStore {
  const seedDemo = options.seedDemo ?? false;
  const demo = useDemoMode();
  const raw = useSyncExternalStore(
    subscribe,
    () => (demo === null ? null : readRaw(demo)),
    () => null,
  );
  const saved = useMemo(() => parseParty(raw), [raw]);
  const needsSeed = demo === true && seedDemo && saved === null;

  useEffect(() => {
    if (needsSeed && parseParty(readRaw(true)) === null) writeParty(true, DEMO_PARTY);
  }, [needsSeed]);

  const setParty = useCallback<PartyStore['setParty']>((change) => {
    const mode = isDemoMode();
    const latest = parseParty(readRaw(mode)) ?? EMPTY_PARTY;
    writeParty(mode, applyChange(latest, change));
  }, []);

  return {
    ready: demo !== null && !needsSeed,
    demo: demo === true,
    party: saved ?? EMPTY_PARTY,
    setParty,
  };
}
