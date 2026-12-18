import Link from 'next/link';
import { makeHref } from '@/contract/links';
import { BUFFER_MIN, hubName, memberLabels } from '@/contract/places';
import type { ChangeReason, HubResult } from '@/contract/types';
import { formatMin } from '@/core';
import styles from './home.module.css';
import { BELL_ART } from './scene';
import { timeText, withSubject } from './words';

interface Props {
  top: HubResult;
  /** 같은 1위인 다른 동네 */
  tied: HubResult[];
  walkMin: number;
  reason: ChangeReason | null;
}

/** 흑칠 판에 자개로 박은 종각과 인정 종. 무늬(#shell, #gpearl)는 도시 그림이 문서에 둔 것을 함께 쓴다 */
const PANEL = `<defs><mask id="p-bell"><g transform="translate(19.6 37) scale(0.44)">${BELL_ART}</g></mask></defs>
<g fill="none" stroke="url(#gpearl)" stroke-width="0.7" opacity="0.75"><circle cx="46" cy="72" r="35" stroke-dasharray="90 10 20 6 34 12"/><circle cx="46" cy="72" r="40" stroke-dasharray="16 24 3 6 70 11"/></g>
<path d="M3.5 25 C18 29.5 74 29.5 88.5 25 L78.5 14.5 C66 11 26 11 13.5 14.5 Z M19 8.5 H73 V12 H19 Z M12 29.5 H80 V33 H12 Z M11 33 H15 V117 H11 Z M77 33 H81 V117 H77 Z M5 117 H87 V121 H5 Z" fill="url(#shell)" stroke="#0b0c12" stroke-width="0.9" stroke-linejoin="round"/>
<path d="M20 12 L8 26 M25.5 12 L16.5 27.5 M31 12 L25 28.2 M36.5 12 L33.5 28.6 M41.5 12 L40 28.8 M46 12 V28.8 M50.5 12 L52 28.8 M55.5 12 L58.5 28.6 M61 12 L67 28.2 M66.5 12 L75.5 27.5 M72 12 L84 26" stroke="#0b0c12" stroke-width="0.8" fill="none"/>
<path d="M46 33 V39" stroke="#f3eee8" stroke-width="1.2"/>
<g class="jg-swing"><rect x="19" y="33" width="54" height="2" fill="none"/><rect x="19" y="36" width="54" height="74" fill="url(#shell)" mask="url(#p-bell)"/></g>`;
const PANEL_ART = { __html: PANEL };

/** 1위 동네와 일어날 시각. 화면에서 가장 큰 글자는 첫 인정 종이다 */
export function TopCard({ top, tied, walkMin, reason }: Props) {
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
      <span className={styles.panel} aria-hidden="true">
        <svg viewBox="0 0 92 128" dangerouslySetInnerHTML={PANEL_ART} />
      </span>
      <span className={styles.stamp} aria-hidden="true" lang="zh-Hant">
        三更
      </span>
    </Link>
  );
}
