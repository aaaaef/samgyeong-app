'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { isStationId } from '@/contract/places';
import { KEYS, readStore, writeStore } from '@/contract/storage';
import type { StationId } from '@/contract/types';

/** 어느 통행첩의 누구인가 */
export interface Who {
  token: string;
  station: StationId;
}
export interface BellStore {
  /** 마지막으로 고른 '나는 누구' */
  me: Who | null;
  /** 종은 기기에 하나다(B2). 울리면 지우지 않고 rung을 남긴다(B3) */
  bell: (Who & { rung: boolean }) | null;
}
const EMPTY: BellStore = { me: null, bell: null };

const isWho = (v: unknown): v is Who => {
  const { token, station } = (v ?? {}) as Partial<Who>;
  return typeof token === 'string' && isStationId(station);
};

export function parseBell(raw: string | null): BellStore {
  if (raw === null) return EMPTY;
  try {
    const { me, bell } = (JSON.parse(raw) ?? {}) as Partial<BellStore>;
    return {
      me: isWho(me) ? { token: me.token, station: me.station } : null,
      // 울렸는지 모르는 종은 울린 것으로 본다. 두 번 울리지 않는 쪽이 낫다
      bell: isWho(bell)
        ? { token: bell.token, station: bell.station, rung: bell.rung !== false }
        : null,
    };
  } catch {
    return EMPTY;
  }
}

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};
const readRaw = () => readStore('local', KEYS.bell);
const read = () => parseBell(readRaw());
function write(next: BellStore): void {
  writeStore('local', KEYS.bell, JSON.stringify(next));
  listeners.forEach((l) => l());
}

export function useBellStore(): BellStore {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  return useMemo(() => parseBell(raw), [raw]);
}

export const chooseMe = (me: Who): void => write({ ...read(), me });
/** 다른 통행첩에서 켜 둔 종은 이때 꺼진다 */
export const turnOnBell = (who: Who): void => write({ me: who, bell: { ...who, rung: false } });
export const turnOffBell = (): void => write({ ...read(), bell: null });

/**
 * 울릴 권리를 얻는다. 같은 통행첩을 탭 두 개에 열어 두어도 한 곳만 true다.
 * 차례를 기다리는 사이에 가려진 화면은 얻지 않는다. 보고 있는 화면이 울려야 한다.
 * 기록을 먼저 남기고 울린다.
 */
export async function claimRing(who: Who): Promise<boolean> {
  const claim = (): boolean => {
    if (document.visibilityState !== 'visible') return false;
    const now = read();
    if (now.bell?.token !== who.token || now.bell.station !== who.station || now.bell.rung) {
      return false;
    }
    write({ ...now, bell: { ...now.bell, rung: true } });
    return true;
  };
  return navigator.locks ? await navigator.locks.request('samgyeong.bell', claim) : claim();
}
