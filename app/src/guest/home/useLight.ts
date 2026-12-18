'use client';

import { useEffect, type RefObject } from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * 빛이 오는 쪽 (명세 S1). 포인터, 스크롤, 기기 기울기에 따라 자개의 색이 흐른다.
 * 한 프레임에 한 번, 빛을 받는 조각(data-light와 그림의 빛 띠)에만 값을 적는다.
 */
export function useLight(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (calm()) return;
    let frame = 0;
    const light = (x: number, y: number) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        root.current?.querySelectorAll<HTMLElement>('[data-light], .jg-shine i').forEach((el) => {
          el.style.setProperty('--px', x.toFixed(3));
          el.style.setProperty('--py', y.toFixed(3));
        });
      });
    };
    const onPointer = (e: PointerEvent) => {
      const box = root.current?.getBoundingClientRect();
      if (box) light(clamp((e.clientX - box.left) / box.width), clamp(e.clientY / window.innerHeight));
    };
    // 넓은 화면에서는 휴대폰 틀 안쪽이 스크롤한다. scroll은 올라오지 않으므로 capture로 듣는다
    const onScroll = (e: Event) => {
      const top = e.target instanceof Element ? e.target.scrollTop : window.scrollY;
      light(0.5 + 0.5 * Math.sin(top / 140), (top / 600) % 1);
    };
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      light(clamp(0.5 + e.gamma / 60), clamp((e.beta - 20) / 60));
    };
    // 허락을 물어야 하는 기기(iOS)에서는 기울기를 받지 않는다
    const Orientation = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & { requestPermission?: unknown }) | undefined;
    const tiltOk = Orientation !== undefined && typeof Orientation.requestPermission !== 'function';

    window.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    if (tiltOk) window.addEventListener('deviceorientation', onTilt);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('scroll', onScroll, { capture: true });
      if (tiltOk) window.removeEventListener('deviceorientation', onTilt);
    };
  }, [root]);
}

/** 1위 카드는 마우스가 있는 기기에서 포인터를 따라 살짝 기운다 */
export function useTilt(wrap: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (calm() || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const card = () => wrap.current?.firstElementChild as HTMLElement | null | undefined;
    const onMove = (e: PointerEvent) => {
      const box = wrap.current?.getBoundingClientRect();
      const el = card();
      if (!box || !el) return;
      el.style.setProperty('--ry', `${(((e.clientX - box.left) / box.width - 0.5) * 7).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - (e.clientY - box.top) / box.height) * 6).toFixed(2)}deg`);
    };
    const onLeave = () => {
      card()?.style.setProperty('--rx', '0deg');
      card()?.style.setProperty('--ry', '0deg');
    };
    // 카드는 일행에 따라 나타났다 사라지므로 문서에서 듣고 카드 위일 때만 기울인다
    const onDocMove = (e: PointerEvent) => {
      if (wrap.current && e.target instanceof Node && wrap.current.contains(e.target)) onMove(e);
      else onLeave();
    };
    document.addEventListener('pointermove', onDocMove, { passive: true });
    return () => document.removeEventListener('pointermove', onDocMove);
  }, [wrap]);
}
