'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { DEMO_SERVICE_DATE, DEMO_START_MIN, serviceInstant } from './serviceDay';
import { KEYS, readStore, writeStore } from './storage';
import type { ServiceDate, ServiceMin } from './types';

/*
 * 시각은 두 가지다. 섞지 않는다.
 *   realNow()    만료, 캐시, 재시도, 저장 기록, 리포트 기간
 *   displayNow() 화면에 보이는 시각, 인정 종
 */

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** 마지막으로 반영한 주소. 같은 주소의 ?demo=를 두 번 적용하지 않는다 */
let appliedHref: string | null = null;

/** 이 탭이 시연 모드인가. 브라우저에서만 부른다 */
export function isDemoMode(): boolean {
  if (window.location.href !== appliedHref) {
    appliedHref = window.location.href;
    const param = new URLSearchParams(window.location.search).get('demo');
    if (param === '1' || param === '0') writeStore('session', KEYS.demoMode, param);
  }
  const saved = readStore('session', KEYS.demoMode);
  if (saved !== null) return saved === '1';
  return document.documentElement.dataset.demoDefault === '1';
}

/** 시연 통행첩을 열면 S3가 setDemoMode(true)를 부른다 */
export function setDemoMode(on: boolean): void {
  isDemoMode(); // 주소의 값을 먼저 반영해 뒤늦게 덮어쓰지 않게 한다
  writeStore('session', KEYS.demoMode, on ? '1' : '0');
  emit();
}

/** 주소가 바뀐 뒤 화면들이 시연 여부를 다시 읽게 한다. 공통 틀이 부른다 */
export const refreshMode = (): void => emit();

function demoOffset(): number {
  const raw = readStore('session', KEYS.demoOffset);
  const saved = raw === null ? NaN : Number(raw);
  if (Number.isFinite(saved)) return saved;
  const offset = serviceInstant(DEMO_SERVICE_DATE, DEMO_START_MIN) - Date.now();
  writeStore('session', KEYS.demoOffset, String(offset));
  return offset;
}

export const realNow = (): Date => new Date();
export const displayNow = (): Date =>
  isDemoMode() ? new Date(Date.now() + demoOffset()) : new Date();

/** 시연 시계를 옮긴다. 옮긴 뒤에도 실제 속도로 흐른다 */
export function jumpDemoClock(instantMs: number): void {
  writeStore('session', KEYS.demoOffset, String(instantMs - Date.now()));
  emit();
}
export const resetDemoClock = (): void =>
  jumpDemoClock(serviceInstant(DEMO_SERVICE_DATE, DEMO_START_MIN));

/* ---- '첫 종 5초 전' 단추가 쓰는, 지금 보는 통행첩 ---- */

export interface BellTarget {
  serviceDate: ServiceDate;
  groupLeaveMin: ServiceMin;
}
let bellTarget: BellTarget | null = null;

/** S3가 통행첩을 보여 주는 동안 부른다. 떠나면 저절로 풀린다 */
export function useBellTarget(serviceDate: ServiceDate, groupLeaveMin: ServiceMin): void {
  useEffect(() => {
    const mine = { serviceDate, groupLeaveMin };
    bellTarget = mine;
    emit();
    return () => {
      if (bellTarget === mine) bellTarget = null;
      emit();
    };
  }, [serviceDate, groupLeaveMin]);
}
export const useCurrentBellTarget = (): BellTarget | null =>
  useSyncExternalStore(subscribe, () => bellTarget, () => null);

/* ---- 화면용 훅 ---- */

/** 서버에서 그릴 때와 첫 그리기에서는 null(아직 모름), 그 뒤에는 true나 false */
export const useDemoMode = (): boolean | null =>
  useSyncExternalStore<boolean | null>(subscribe, isDemoMode, () => null);

function subscribeSecond(l: () => void): () => void {
  const off = subscribe(l);
  const timer = setInterval(l, 250);
  document.addEventListener('visibilitychange', l);
  return () => {
    off();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', l);
  };
}
const displaySecond = () => Math.floor(displayNow().getTime() / 1000);

/** 초마다 갱신되는 화면용 시각. 첫 그리기에서는 null. 화면이 다시 보이면 바로 새로 읽는다 */
export function useDisplayNow(): Date | null {
  const second = useSyncExternalStore<number | null>(subscribeSecond, displaySecond, () => null);
  return second === null ? null : new Date(second * 1000);
}
