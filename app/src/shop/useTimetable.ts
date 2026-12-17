import { useCallback, useEffect, useState } from 'react';
import { loadTimetable } from '@/contract/data';
import type { Timetable } from '@/contract/types';

/** 막차표를 한 번 읽는다. 실패하면 화면에서 다시 시도할 수 있다 */
export function useTimetable() {
  const [table, setTable] = useState<Timetable | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    loadTimetable().then(
      (t) => alive && setTable(t),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return { table, failed, retry };
}
