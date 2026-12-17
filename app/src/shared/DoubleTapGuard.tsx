'use client';

import { useEffect } from 'react';

/*
 * 빠르게 두 번 눌러도 처음 누른 것만 된다 (명세 6번). 누르자마자 화면이 바뀌면 두 번째 누름이
 * 그 자리에 새로 들어온 다른 버튼이나 링크에 닿는다. 화면마다 막지 않고 공통 틀에 하나만 둔다.
 */

const CONTROL = 'a, button, label, input, select, textarea, summary';
/** 앞의 누름에서 이 시간, 이 거리 안이면 이어 누른 것이다 */
const AGAIN_MS = 500;
const NEAR_PX = 30;
/** 쉬지 않고 두드려도 처음 누른 뒤 이만큼 지나면 다시 받는다. 계속 막힌 채로 두지 않는다 */
const LONGEST_MS = 1500;

interface Tap {
  /** 처음 받아들인 누름. 이름은 누른 때의 것이다. 화면이 바뀌면 같은 버튼의 이름도 달라진다 */
  control: Element;
  name: string;
  firstAt: number;
  /** 무시한 것까지 넣은 마지막 누름 */
  at: number;
  x: number;
  y: number;
}

/** 누른 버튼이나 링크. 이름표를 누르면 그에 딸린 입력칸에도 click이 한 번 더 나므로 하나로 본다 */
function controlOf(e: MouseEvent): Element | null {
  const hit = e.target instanceof Element ? e.target.closest(CONTROL) : null;
  return hit instanceof HTMLLabelElement ? (hit.control ?? hit) : hit;
}

function nameOf(control: Element): string {
  const label = (control as Partial<HTMLInputElement>).labels?.[0];
  return control.getAttribute('aria-label') ?? (label ?? control).textContent ?? '';
}

export function DoubleTapGuard() {
  useEffect(() => {
    let last: Tap | null = null;

    const onClick = (e: MouseEvent) => {
      // 키보드와 보조 기술의 누름에는 좌표가 없다. 누른 자리를 겨냥한 것이므로 막지 않는다
      if (e.clientX === 0 && e.clientY === 0) return;
      const { timeStamp: at, clientX: x, clientY: y } = e;
      const control = controlOf(e);
      const again =
        last !== null &&
        at >= last.at &&
        at - last.at < AGAIN_MS &&
        at - last.firstAt < LONGEST_MS &&
        Math.hypot(x - last.x, y - last.y) <= NEAR_PX;

      if (last && again && !control) {
        last = { ...last, at, x, y }; // 빈 곳에 닿은 누름도 이어 누른 것으로 센다
      } else if (last && again && control && (control !== last.control || nameOf(control) !== last.name)) {
        last = { ...last, at, x, y };
        e.preventDefault();
        e.stopImmediatePropagation();
      } else {
        last = control && { control, name: nameOf(control), firstAt: at, at, x, y };
      }
    };

    // React와 Next의 링크는 document에서 듣는다. 그보다 먼저 보려고 window의 capture에서 듣는다
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);
  return null;
}
