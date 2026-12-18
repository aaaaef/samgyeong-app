'use client';

import { Brand } from '@/shared/Logo';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useDemoMode, useDisplayNow } from '@/contract/clock';
import { loadCutRank, loadTimetable, type CutRankRow } from '@/contract/data';
import { KONKUK_REPORT_HREF, SEOUL_REPORT_HREF } from '@/contract/links';
import type { Timetable } from '@/contract/types';
import { serviceClock } from '@/core';
import { TimetableNote } from '@/shared/TimetableNote';
import styles from './report.module.css';

/** 한 번 읽고, 실패하면 다시 시도할 수 있다. load는 컴포넌트 밖의 함수여야 한다 */
export function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    load().then(
      (d) => alive && setData(d),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [load, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return { data, failed, retry };
}

export interface PublicData {
  rows: CutRankRow[];
  table: Timetable;
}
/** 공개 자료. 서버의 DB와 상관없이 정적 파일에서 읽는다 */
export async function loadPublicData(): Promise<PublicData> {
  const [rows, table] = await Promise.all([loadCutRank(), loadTimetable()]);
  return { rows, table };
}

export function LoadNotice({ failed, retry }: { failed: boolean; retry: () => void }) {
  if (!failed) return <p className={styles.notice}>막차 자료를 불러오고 있어요.</p>;
  return (
    <div className={styles.notice} role="alert">
      막차 자료를 불러오지 못했어요.
      <button type="button" onClick={retry}>
        다시 불러오기
      </button>
    </div>
  );
}

const SCREENS = [
  { href: '/', label: '첫 화면' },
  { href: KONKUK_REPORT_HREF, label: '건대 행사 시간' },
  { href: SEOUL_REPORT_HREF, label: '서울 리포트' },
];

/** 위와 아래에 같은 이동 줄을 둔다 */
export function ReportNav({ here, place }: { here?: string; place: '위' | '아래' }) {
  return (
    <nav className={styles.nav} aria-label={`다른 화면, ${place}`}>
      {place === '위' && <Brand />}
      {SCREENS.filter((s) => s.href !== here).map((s) => (
        <Link key={s.href} href={s.href}>
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/** 어떤 자료인지 제목 위에 붙이는 말. 공개 자료, 예시, 앱 기록을 섞지 않는다 */
export function Origin({ children }: { children: string }) {
  return <p className={styles.origin}>{children}</p>;
}

/** 평일 기준과 조회일. 주말과 공휴일에는 주의 문구가 붙고, 시연 모드는 예외다 */
export function BasisNote({ table }: { table: Timetable }) {
  const demo = useDemoMode();
  const now = useDisplayNow();
  if (demo === null || !now) return null;
  return (
    <div className={styles.basis}>
      <TimetableNote table={table} serviceDate={demo ? null : serviceClock(now).serviceDate} />
    </div>
  );
}
