'use client';

import type { ReportArea, ReportResponse } from '@/contract/api';
import { hubName, REGION_NAMES } from '@/contract/places';
import { Origin, useLoaded } from './parts';
import styles from './report.module.css';

async function load(area: ReportArea): Promise<ReportResponse> {
  const res = await fetch(`/api/report/${area}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`리포트 응답 ${res.status}`);
  return (await res.json()) as ReportResponse;
}
const LOADERS = { seoul: () => load('seoul'), konkuk: () => load('konkuk') };

const asked = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** 앱에서 모은 기록. DB가 멈춰도 이 구역만 비고 공개 자료는 그대로 보인다 */
export function AppRecords({ area }: { area: ReportArea }) {
  const { data, failed, retry } = useLoaded(LOADERS[area]);
  // 10건 미만은 수를 모르므로 맨 뒤에 둔다
  const returns = data && [...data.returns].sort((a, b) => (b.n ?? 0) - (a.n ?? 0));

  return (
    <section className={styles.records} aria-labelledby="records-title" data-testid="app-records">
      <Origin>앱에서 모은 기록</Origin>
      <h2 id="records-title">동의하고 보낸 귀가 기록</h2>
      <p className={styles.dim}>
        {area === 'konkuk' ? '건대입구에서 ' : ''}삼경 이용자가 직접 동의해 보낸 기록이에요. 위 공개
        자료와 합치지 않아요.
      </p>

      {!data && !failed && <p className={styles.dim}>기록을 불러오고 있어요.</p>}
      {failed && (
        <div className={styles.notice} role="status">
          앱 기록을 지금 불러오지 못했어요. 위 공개 자료는 그대로 볼 수 있어요.
          <button type="button" onClick={retry}>
            기록 다시 불러오기
          </button>
        </div>
      )}

      {data && returns && (
        <>
          {returns.length === 0 ? (
            <p className={styles.empty}>아직 모인 기록이 없어요</p>
          ) : (
            <ul className={styles.recordList}>
              {returns.map((r) => (
                <li key={`${r.hub}-${r.region}`} data-testid={`return-${r.hub}-${r.region}`}>
                  <span>
                    {area === 'seoul' && `${hubName(r.hub)} → `}
                    {REGION_NAMES[r.region]}
                  </span>
                  <strong>
                    {r.few || r.n === null ? '10건 미만' : `${r.n.toLocaleString('ko-KR')}건`}
                  </strong>
                </li>
              ))}
            </ul>
          )}
          {data.qrScans && (
            <dl className={styles.scans} data-testid="qr-scans">
              <div>
                <dt>가게 QR로 들어온 횟수</dt>
                <dd>{data.qrScans.real.toLocaleString('ko-KR')}회</dd>
              </div>
              <div>
                <dt>시연 중에 들어온 횟수</dt>
                <dd>{data.qrScans.demo.toLocaleString('ko-KR')}회</dd>
              </div>
            </dl>
          )}
          <p className={styles.dim}>
            최근 28개 영업일 합계 · {asked.format(new Date(data.updatedAt))} 조회
          </p>
        </>
      )}
    </section>
  );
}
