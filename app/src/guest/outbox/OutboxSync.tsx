'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { passHref } from '@/contract/links';
import { hubName } from '@/contract/places';
import styles from '../guest.module.css';
import { dismissLost, markSeen, startSync, useOutbox } from './sync';

/** 공통 레이아웃에 하나만 둔다. 어느 화면을 열어도 보낼 목록을 다시 보낸다 */
export function OutboxSync() {
  const pathname = usePathname();
  useEffect(startSync, []);
  // S2는 방금 만든 통행첩의 상태를 화면 안에서 보여 준다
  return pathname === '/make' ? null : <OutboxNotice />;
}

/** 보낼 목록의 상태. 보낼 것도 알릴 것도 없으면 아무것도 그리지 않는다 */
export function OutboxNotice({ skipKey }: { skipKey?: string }) {
  const { items, saved, lost } = useOutbox();
  const passes = items.filter((i) => i.kind === 'pass' && i.request.idempotencyKey !== skipKey);
  const returns = items.some((i) => i.kind === 'return');
  const links = saved.filter((s) => !s.seen && s.key !== skipKey);
  if (passes.length === 0 && !returns && links.length === 0 && !lost) return null;

  return (
    <section className={styles.outbox} role="status" data-testid="outbox-notice">
      {passes.length > 0 && (
        <p data-testid="outbox-pending">
          아직 저장하지 못했어요. 연결되면 자동으로 보낼게요
        </p>
      )}
      {returns && (
        <p data-testid="outbox-return">
          귀가 기록을 아직 저장하지 못했어요. 연결되면 자동으로 보낼게요
        </p>
      )}
      {links.map((s) => (
        <p key={s.token} className={styles.outboxRow}>
          <Link href={passHref(s.token)} data-testid="outbox-link">
            저장된 {hubName(s.hub)} 통행첩 보기
          </Link>
          <button type="button" onClick={() => markSeen(s.token)}>
            닫기
          </button>
        </p>
      ))}
      {lost && (
        <p className={styles.outboxRow}>
          <span>저장하지 못한 통행첩이 있어요. 필요하면 다시 만들어 주세요</span>
          <button type="button" onClick={dismissLost}>
            닫기
          </button>
        </p>
      )}
    </section>
  );
}
