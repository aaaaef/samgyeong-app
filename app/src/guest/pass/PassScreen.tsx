'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { PassLookup, PassResponse } from '@/contract/api';
import { realNow, useDisplayNow } from '@/contract/clock';
import type { ApiError } from '@/contract/types';
import styles from '../guest.module.css';
import { PassView } from './PassView';

type Problem = Exclude<PassLookup['status'], 'ok'>;

/**
 * S3 통행첩 보기.
 * data-pass-state와 data-pass-expires는 public/sw.js가 읽는다. 열 수 있는 통행첩만
 * 만료 시각과 함께 저장하기 위해서다.
 */
export function PassScreen({ token, initial }: { token: string; initial: PassLookup }) {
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
      <PassView pass={pass} />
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
    text: '통행첩은 그대로 있어요. 잠시 뒤 다시 시도해 주세요.',
  },
};

async function lookUp(token: string): Promise<PassLookup> {
  try {
    const res = await fetch(`/api/passes/${encodeURIComponent(token)}`);
    const body = (await res.json()) as Partial<PassResponse & ApiError>;
    if (res.ok && body.pass) return { status: 'ok', pass: body.pass };
    const code = body.error?.code;
    return { status: code === 'not_found' || code === 'expired' ? code : 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

function PassProblem(props: { token: string; status: Problem; onFound(found: PassLookup): void }) {
  const { token, status, onFound } = props;
  const [busy, setBusy] = useState(false);
  const { title, text } = WORDS[status];
  const retry = async () => {
    setBusy(true);
    onFound(await lookUp(token));
    setBusy(false);
  };
  return (
    <div className={styles.screen} data-pass-state={status} data-testid="pass-problem">
      <p className={styles.brand}>
        <Link href="/">
          삼경 <span lang="zh-Hant">三更</span>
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
