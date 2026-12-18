'use client';

import Link from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';
import { makeHref } from '@/contract/links';
import { BUFFER_MIN, hubName, memberLabels, stationName } from '@/contract/places';
import type { HubId, HubResult } from '@/contract/types';
import styles from './home.module.css';
import { timeText } from './words';

/**
 * 동네 순위 줄 (명세 S1). 동네를 누르면 S2로 가고, 오른쪽 단추로 줄을 펼치거나 접는다.
 * 펼치면 1위는 '첫 막차 · 도보 · 여유'를, 나머지는 길이 막대와 1위보다 몇 분 먼저 일어나는지를 보여 준다.
 * 순위가 바뀌면 줄이 제자리로 미끄러져 간다.
 */
export function RankList({ results, walkMin }: { results: HubResult[]; walkMin: number }) {
  const [open, setOpen] = useState<ReadonlySet<HubId>>(new Set());
  const list = useRef<HTMLOListElement>(null);
  const tops = useRef(new Map<string, number>());
  const order = results.map((r) => r.hub).join();

  // 순서가 바뀐 줄을 앞의 자리에서 지금 자리로 미끄러뜨린다. transform만 움직인다
  useLayoutEffect(() => {
    const ol = list.current;
    if (!ol) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const before = tops.current;
    const now = new Map<string, number>();
    for (const li of ol.children) {
      const id = (li as HTMLElement).dataset.hub!;
      // 스크롤과 상관없는 목록 안의 자리
      const top = (li as HTMLElement).offsetTop;
      now.set(id, top);
      const moved = (before.get(id) ?? top) - top;
      if (moved !== 0 && !still && typeof li.animate === 'function') {
        li.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], {
          duration: 700,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
      }
    }
    tops.current = now;
  }, [order]);

  const toggle = (hub: HubId) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(hub)) next.add(hub);
      return next;
    });

  const best = results[0]!;
  return (
    <ol ref={list} className={styles.ranks}>
      {results.map((r) => (
        <li key={r.hub} data-hub={r.hub} data-best={r.rank === 1}>
          <HubRow
            result={r}
            results={results}
            best={best}
            walkMin={walkMin}
            open={open.has(r.hub)}
            onToggle={() => toggle(r.hub)}
          />
        </li>
      ))}
    </ol>
  );
}

interface RowProps {
  result: HubResult;
  results: HubResult[];
  best: HubResult;
  walkMin: number;
  open: boolean;
  onToggle: () => void;
}

function HubRow({ result: r, results, best, walkMin, open, onToggle }: RowProps) {
  const marks = { 'data-testid': `hub-row-${r.hub}`, 'data-rank': r.rank ?? '' };
  if (r.rank === null) {
    return (
      <div className={styles.rowUnknown} {...marks}>
        <span className={styles.rowRank}>–</span>
        <span className={styles.rowName}>
          <strong>{hubName(r.hub)}</strong>
          <small>막차 미확인: {r.missing.map(stationName).join(', ')}</small>
        </span>
      </div>
    );
  }
  const shared = results.filter((o) => o.rank === r.rank).length > 1;
  const behind = best.groupLeaveMin! - r.groupLeaveMin!;
  const first = memberLabels(r.firstLeavers.map((i) => r.members[i]!.station)).join(' · ');
  const moreId = `hub-more-${r.hub}`;
  return (
    <>
      <div className={styles.rowLine}>
        <Link className={styles.row} href={makeHref(r.hub)} {...marks}>
          <span className={styles.rowRank}>
            {shared && <small>공동 </small>}
            {r.rank}위
          </span>
          <span className={styles.rowName}>
            <strong>{hubName(r.hub)}</strong>
            <small>
              {r.firstLeavers.length < r.members.length && `${first} 먼저`}
              {r.firstLeavers.length < r.members.length && behind > 0 && ' · '}
              {behind > 0 && `${behind}분 짧음`}
            </small>
          </span>
          <span className={styles.rowTime}>{timeText(r.groupLeaveMin!)}</span>
        </Link>
        <button
          type="button"
          className={styles.rowMore}
          data-testid={`hub-more-${r.hub}`}
          aria-expanded={open}
          aria-controls={moreId}
          aria-label={`${hubName(r.hub)} ${open ? '접기' : '펼치기'}`}
          onClick={onToggle}
        >
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2 4 6 8 10 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </div>
      <div id={moreId} className={styles.rowDetail} hidden={!open}>
        {open &&
          (behind > 0 ? (
            <>
              <i
                className={styles.rowLength}
                style={{ transform: `scaleX(${Math.max(0.3, 1 - behind * 0.026).toFixed(3)})` }}
                aria-hidden="true"
              />
              <p>
                {hubName(best.hub)}보다 {behind}분 먼저 일어나요
              </p>
            </>
          ) : (
            <p>
              첫 막차 {timeText(r.groupLastMin!)} · 도보 {walkMin}분 · 여유 {BUFFER_MIN}분
            </p>
          ))}
      </div>
    </>
  );
}
