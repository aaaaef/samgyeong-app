import { findShop } from '@/contract/places';
import type { ServiceMin } from '@/contract/types';
import { formatMin } from '@/core';
import { BellIcon } from './BellIcon';
import styles from './guest.module.css';
import { timeText, type Person } from './text';

interface Props {
  people: Person[];
  groupLeaveMin: ServiceMin;
  shopId: string | null;
  walkMin: number;
  bufferMin: number;
}

/** 첫 인정 종. 화면에서 가장 큰 글자다 */
export function PlaceCard({ people, groupLeaveMin, shopId, walkMin, bufferMin }: Props) {
  const shop = findShop(shopId);
  const leave = formatMin(groupLeaveMin);
  const first = people.filter((p) => p.leaveMin === groupLeaveMin);
  const groupLastMin = Math.min(...people.map((p) => p.lastMin));
  return (
    <section className={styles.card}>
      {shop && (
        <p className={styles.seat} data-testid="pass-shop">
          오늘의 자리 · {shop.name}
        </p>
      )}
      <h2 className={styles.leaveLabel}>첫 인정 종 · 자리에서 일어날 시각</h2>
      <p className={styles.leave} data-testid="group-leave" data-min={groupLeaveMin}>
        {leave.nextDay && <span className={styles.nextDay}>다음 날 </span>}
        {leave.text}
      </p>
      <p className={styles.who}>
        {first.length === people.length
          ? '다 같이 일어나요'
          : `${first.map((p) => p.label).join(' · ')}이 먼저 일어나요`}
      </p>
      <p className={styles.formula}>
        <span data-testid="group-last" data-min={groupLastMin}>
          첫 막차 {timeText(groupLastMin)}
        </span>{' '}
        · 도보 {walkMin}분 · 여유 {bufferMin}분
      </p>
      <BellIcon className={styles.cardBell} />
      <span className={styles.docTitle} aria-hidden="true" lang="zh-Hant">
        通行帖
      </span>
      <span className={styles.stamp} aria-hidden="true" lang="zh-Hant">
        三更
      </span>
    </section>
  );
}
