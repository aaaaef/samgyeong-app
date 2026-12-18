'use client';

import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import styles from './home.module.css';
import { lightUp, loadScene, restart, type Scene } from './scene';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 그림을 한 번 지어 돌려준다. 짓는 동안은 null이다 */
export function useScene(): Scene | null {
  const [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => {
    let live = true;
    void loadScene().then((s) => {
      if (live) setScene(s);
    });
    return () => {
      live = false;
    };
  }, []);
  return scene;
}

interface Props {
  scene: Scene | null;
  /** 밤이 얼마나 깊었나. 0은 초저녁(18:40 이전), 1은 자정 무렵 */
  depth: number;
  /** 종을 눌렀다. 소리는 내지 않는다 */
  onBell: () => void;
}

/**
 * 자개로 박은 밤의 도시 (명세 S1). 장식이라 읽어 주기에서 뺀다.
 * 눌러도 일행·순위·저장된 값은 바뀌지 않는다: 종은 흔들리고, 건물은 불이 켜지거나 꺼지고, 다리에는 열차가 지나간다.
 */
export function CityScene({ scene, depth, onBell }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const [touched, setTouched] = useState(false);
  // 같은 객체를 넘겨야 React가 그림을 다시 끼우지 않는다
  const art = useMemo(() => (scene ? { __html: scene.html } : undefined), [scene]);
  const defs = useMemo(() => (scene ? { __html: scene.defs } : undefined), [scene]);

  // 화면에 보이는 시각이 늦을수록 달이 높이 뜨고 불 켜진 창이 줄어든다
  useEffect(() => {
    const el = box.current;
    if (!scene || !el) return;
    lightUp(el, 0.62 - 0.48 * depth);
    const moon = el.querySelector<HTMLElement>('.jg-moon');
    if (moon) moon.style.transform = `translateY(${(20 - 29 * depth).toFixed(1)}%)`;
  }, [scene, depth]);

  // 화면 밖으로 나가면 반짝임과 열차를 멈춘다
  useEffect(() => {
    const el = box.current;
    if (!scene || !el) return;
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
  }, [scene]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const el = box.current;
    const hit = e.target instanceof SVGElement ? e.target.dataset : null;
    if (!el || !hit) return;
    if ('bell' in hit) onBell();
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
    setTouched(true);
  };

  return (
    <div className={styles.art} aria-hidden="true">
      <svg className={styles.defs} width="0" height="0">
        <defs dangerouslySetInnerHTML={defs} />
      </svg>
      <div ref={box} className={styles.scene} onClick={onClick} dangerouslySetInnerHTML={art} />
      <p className={styles.hint} data-touched={touched}>
        종, 건물, 다리를 눌러 보세요
      </p>
    </div>
  );
}
