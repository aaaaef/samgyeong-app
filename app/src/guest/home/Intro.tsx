'use client';

import { useEffect, useMemo, useRef } from 'react';
import styles from './home.module.css';
import { START_HREF } from '@/contract/links';
import { Logo } from '@/shared/Logo';
import { lightUp, restart, type Scene } from './scene';

/** 인트로의 길이 (명세 S1) */
export const INTRO_MS = 1900;

const SEEN_KEY = 'samgyeong.intro.v1';

/**
 * 이 탭에서 S1을 처음 보는가. 탭을 S1이나 대문으로 연 경우만 튼다(대문은 묻지 않으므로 대문을 누르고
 * S1로 넘어올 때 튼다). 다른 화면으로 바로 들어온 탭, 새로고침, 뒤로 가기, 움직임 줄이기에서는 틀지 않는다.
 * 한 번 물으면 본 것으로 적어 둔다.
 */
export function shouldPlayIntro(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const opened = nav ? new URL(nav.name).pathname : null;
    const first =
      sessionStorage.getItem(SEEN_KEY) === null &&
      nav?.type === 'navigate' &&
      (opened === '/' || opened === START_HREF);
    sessionStorage.setItem(SEEN_KEY, '1');
    return first && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false; // 저장소를 못 쓰면 틀지 않는다
  }
}

/**
 * 도시가 떠오르고 '삼경' 글자가 그려지고 종이 한 번 흔들린다. 장식이라 읽어 주기에서 빼고,
 * 누르기를 막지 않는다(pointer-events: none). 아래 화면을 그대로 누를 수 있다.
 */
export function Intro({ scene, onDone }: { scene: Scene | null; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const art = useMemo(() => (scene ? { __html: scene.html } : undefined), [scene]);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!scene || !el) return;
    lightUp(el, 0.7);
    const timers = [
      window.setTimeout(() => restart(el, 'jg-run'), 150),
      window.setTimeout(() => restart(el, 'jg-ringing'), 850),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [scene]);

  return (
    <div className={styles.intro} aria-hidden="true" data-testid="intro">
      <div className={styles.introFrame} />
      <div className={styles.introLogo}>
        <Logo draw />
        <p lang="zh-Hant">三更</p>
      </div>
      <div ref={box} className={`${styles.scene} ${styles.introScene}`} dangerouslySetInnerHTML={art} />
    </div>
  );
}
