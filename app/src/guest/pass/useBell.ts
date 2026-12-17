import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BellState } from '@/contract/types';
import { claimRing, useBellStore, type Who } from './bellStore';
import { soundReady, toll, unlockSound } from './toll';

function subscribeVisible(l: () => void): () => void {
  document.addEventListener('visibilitychange', l);
  return () => document.removeEventListener('visibilitychange', l);
}
const isVisible = () => document.visibilityState === 'visible';

/**
 * 켜 둔 종을 지켜보다가 now로 넘어가는 순간 한 번 울린다 (명세 B3~B5).
 * 가려진 화면은 울리지도, 울렸다고 적지도 않는다. 다시 보일 때 아직 now면 그때 울린다.
 * state는 화면이 지금 시각으로 다시 계산한 값이다. 타이머 횟수를 세지 않는다.
 */
export function useBell(who: Who, state: BellState | null, allowed: boolean) {
  const { token, station } = who;
  const { bell } = useBellStore();
  const mine = bell?.token === token && bell.station === station ? bell : null;
  const visible = useSyncExternalStore(subscribeVisible, isVisible, () => true);
  const on = allowed && mine !== null && !mine.rung;

  /** 이 화면에서 종 시각 전이었던 것을 본 사람. 이미 지난 채로 열었으면 null이라 조용하다(B4) */
  const before = useRef<string | null>(null);
  const [needsTouch, setNeedsTouch] = useState(false);
  const [opened, setOpened] = useState(0);

  useEffect(() => {
    if (state === null) return;
    const key = `${token} ${station}`;
    if (state === 'before' || state === 'soon') {
      before.current = key;
      return;
    }
    if (state === 'late' || !on || before.current !== key) {
      before.current = null;
      return;
    }
    // 울리면 on이 꺼져 여기에 다시 오지 않는다
    if (visible) void claimRing({ token, station }).then((won) => (won ? toll() : undefined));
  }, [token, station, state, on, visible, opened]);

  // 뒤로 가기로 되살아난 화면도 새로 연 것으로 본다
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      before.current = null;
      setOpened((n) => n + 1); // 지금 시각으로 상태를 다시 본다
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  // 새로고침하면 브라우저가 소리를 다시 막는다. 화면을 한 번 누르면 풀린다
  useEffect(() => {
    if (!on) return;
    const check = () => setNeedsTouch(!soundReady());
    const unlock = () => void unlockSound().then(check);
    check();
    document.addEventListener('pointerup', unlock);
    document.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', check);
    return () => {
      document.removeEventListener('pointerup', unlock);
      document.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', check);
    };
  }, [on]);

  return { on, rung: mine?.rung === true, needsTouch: on && needsTouch };
}
