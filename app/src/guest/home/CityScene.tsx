'use client';

import { useEffect, useRef, type MouseEvent } from 'react';
import styles from './home.module.css';
import { restart } from './scene';
import { SceneArt } from './SceneArt';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Props {
  /** 밤이 얼마나 깊었나. 0은 초저녁(18:40 이전), 1은 자정 무렵 */
  depth: number;
  /** 종을 눌렀다. 소리는 내지 않는다 */
  onBell?: () => void;
}

/**
 * 자개로 박은 밤의 도시 (명세 S1). 장식이라 읽어 주기에서 뺀다.
 * 눌러도 일행·순위·저장된 값은 바뀌지 않는다: 종은 흔들리고, 건물은 불이 켜지거나 꺼지고, 다리에는 열차가 지나간다.
 */
export function CityScene({ depth, onBell }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);

  // 화면 밖으로 나가면 반짝임과 열차를 멈춘다
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let seen = true;
    const watch = new IntersectionObserver(([entry]) => {
      seen = entry?.isIntersecting ?? true;
      el.classList.toggle('jg-paused', !seen);
    });
    watch.observe(el);
    const timer = calm()
      ? null
      : window.setInterval(() => {
          if (!document.hidden && seen) restart(el, 'jg-run');
        }, 9000);
    return () => {
      watch.disconnect();
      window.clearTimeout(flashTimer.current);
      if (timer !== null) window.clearInterval(timer);
    };
  }, []);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const el = box.current;
    const hit = e.target instanceof SVGElement ? e.target.dataset : null;
    if (!el || !hit) return;
    if ('bell' in hit) onBell?.();
    else if ('bridge' in hit) restart(el, 'jg-run');
    else if (hit.b !== undefined) {
      // 건물을 누르면 그 건물의 불이 다 켜지거나 꺼진다
      const wins = [...el.querySelectorAll(`.jg-win[data-b="${hit.b}"]`)];
      const on = wins.filter((w) => w.classList.contains('jg-on')).length < wins.length * 0.9;
      const still = calm();
      wins.forEach((w, i) => window.setTimeout(() => w.classList.toggle('jg-on', on), still ? 0 : i * 14));
    } else return;
    if (calm()) {
      window.clearTimeout(flashTimer.current);
      el.querySelector('[data-lit]')?.removeAttribute('data-lit');
      hit.lit = '';
      flashTimer.current = window.setTimeout(() => delete hit.lit, 300);
    }
  };

  return (
    <div className={styles.art} aria-hidden="true">
      <div ref={box} className={styles.scene} onClick={onBell ? onClick : undefined}>
        <SceneArt depth={depth} ratio={0.62 - 0.48 * depth} interactive={!!onBell} />
      </div>
    </div>
  );
}
