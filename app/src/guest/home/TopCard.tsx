import Link from 'next/link';
import { useMemo } from 'react';
import { makeHref } from '@/contract/links';
import { BUFFER_MIN, hubName, memberLabels } from '@/contract/places';
import type { ChangeReason, HubResult } from '@/contract/types';
import { formatMin } from '@/core';
import styles from './home.module.css';
import { timeText, withSubject } from './words';

interface Props {
  top: HubResult;
  /** 같은 1위인 다른 동네 */
  tied: HubResult[];
  walkMin: number;
  reason: ChangeReason | null;
  /** 구운 종 판 그림(scene.panel). 다 구워지기 전에는 null이다 */
  panel: string | null;
}

/** 1위 동네와 일어날 시각. 화면에서 가장 큰 글자는 첫 인정 종이다 */
export function TopCard({ top, tied, walkMin, reason, panel }: Props) {
  // 같은 객체를 넘겨야 React가 그림을 다시 끼우지 않는다
  const panelArt = useMemo(() => (panel ? { __html: panel } : undefined), [panel]);
  const leave = formatMin(top.groupLeaveMin!);
  const first = memberLabels(top.firstLeavers.map((i) => top.members[i]!.station));
  const everyone = top.firstLeavers.length === top.members.length;

  return (
    <Link
      key={top.hub}
      className={reason ? `${styles.card} ${styles.cardChanged}` : styles.card}
      href={makeHref(top.hub)}
      data-testid="top-hub"
      data-hub={top.hub}
      data-light
    >
      <p className={styles.place}>
        <span className={styles.rankTag}>{tied.length > 0 ? '공동 1위' : '1위'}</span>
        {reason && (
          <span className={styles.oldPlace}>
            <s>{hubName(reason.from)}</s> →
          </span>
        )}
        <strong>{hubName(top.hub)}</strong>
      </p>
      <p className={styles.leaveLabel}>첫 인정 종 · 자리에서 일어날 시각</p>
      <p className={styles.leave} data-testid="group-leave" data-min={top.groupLeaveMin!}>
        {leave.nextDay && <span className={styles.nextDay}>다음 날 </span>}
        {leave.text}
      </p>
      <p className={styles.who}>
        {everyone ? '다 같이 일어나요' : `${first.join(' · ')}이 먼저 일어나요`}
        {tied.length > 0 && ` · ${withSubject(tied.map((t) => hubName(t.hub)).join(', '))} 같은 시각`}
      </p>
      <p className={styles.formula}>
        <span data-testid="group-last" data-min={top.groupLastMin!}>
          첫 막차 {timeText(top.groupLastMin!)}
        </span>{' '}
        · 도보 {walkMin}분 · 여유 {BUFFER_MIN}분
      </p>
      <span className={styles.panel} aria-hidden="true" dangerouslySetInnerHTML={panelArt} />
      <span className={styles.stamp} aria-hidden="true" lang="zh-Hant">
        三更
      </span>
    </Link>
  );
}
