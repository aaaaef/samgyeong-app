'use client';

import { Brand } from '@/shared/Logo';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { PassLookup } from '@/contract/api';
import { realNow, useDisplayNow } from '@/contract/clock';
import styles from '../guest.module.css';
import { PassView } from './PassView';
import { startReopening, type Reopening } from './reopen';

type Problem = Exclude<PassLookup['status'], 'ok'>;

/**
 * S3 통행첩 보기.
 * data-pass-state와 data-pass-expires는 public/sw.js가 읽는다. 열 수 있는 통행첩만
 * 만료 시각과 함께 저장하기 위해서다.
 */
export function PassScreen(props: { token: string; initial: PassLookup; pushKey?: string | null }) {
  const { token, initial, pushKey = null } = props;
  const [found, setFound] = useState(initial);
  const ticking = useDisplayNow() !== null;
  if (found.status !== 'ok') return <PassProblem token={token} status={found.status} onFound={setFound} />;

  const { pass } = found;
  // 열어 둔 사이에 만료될 수 있다. 시연 시계가 아니라 실제 시각으로 본다
  if (ticking && realNow().getTime() >= Date.parse(pass.expiresAt)) {
    return <PassProblem token={token} status="expired" onFound={setFound} />;
  }
  return (
    <div data-pass-state="ok" data-pass-expires={pass.expiresAt}>
      <PassView pass={pass} pushKey={pushKey} />
    </div>
  );
}

const WORDS: Record<Problem, { title: string; text: string }> = {
  not_found: {
    title: '통행첩을 찾을 수 없어요',
    text: '주소가 잘리지 않았는지 확인해 주세요.',
  },
  expired: {
    title: '기간이 지난 통행첩이에요',
    text: '오늘 만날 동네를 새로 골라 주세요.',
  },
  unavailable: {
    title: '지금은 통행첩을 불러오지 못했어요',
    text: '통행첩은 그대로 있어요. 누르지 않아도 저절로 다시 열어 볼게요.',
  },
};

function PassProblem(props: { token: string; status: Problem; onFound(found: PassLookup): void }) {
  const { token, status, onFound } = props;
  const [busy, setBusy] = useState(false);
  const { title, text } = WORDS[status];
  const reopening = useRef<Reopening | null>(null);
  useEffect(() => {
    if (status !== 'unavailable') return;
    const started = startReopening(token, onFound);
    reopening.current = started;
    return started.stop;
  }, [token, status, onFound]);
  /** 누른 조회만 버튼에 나타낸다. 저절로 하는 조회는 화면을 바꾸지 않는다 */
  const retry = async () => {
    setBusy(true);
    await reopening.current?.now();
    setBusy(false);
  };
  return (
    <div className={styles.screen} data-pass-state={status} data-testid="pass-problem">
      <p className={styles.brand}>
        <Link href="/">
          <Brand />
        </Link>
      </p>
      <h1>{title}</h1>
      <p className={styles.lead}>{text}</p>
      <div className={styles.actions}>
        {status === 'unavailable' && (
          <button
            type="button"
            className={styles.main}
            data-testid="pass-retry"
            disabled={busy}
            onClick={retry}
          >
            {busy ? '불러오는 중' : '다시 시도하기'}
          </button>
        )}
        <Link className={status === 'unavailable' ? styles.second : styles.main} href="/">
          만날 동네 고르기
        </Link>
      </div>
    </div>
  );
}
