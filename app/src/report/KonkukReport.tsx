'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  EVENT_DEFAULT_START,
  EVENT_DURATION_MIN,
  EVENT_LAST_START,
  EVENT_MIN_DIRECTIONS,
  EVENT_STEP_MIN,
  KONKUK_DIRECTIONS,
} from '@/contract/konkuk';
import { ABOUT_HREF, KONKUK_REPORT_HREF } from '@/contract/links';
import { BUFFER_MIN, stationName } from '@/contract/places';
import type { EventComparison, EventResult, MemberTime, ServiceMin } from '@/contract/types';
import { compareEvent } from '@/core';
import { AppRecords } from './AppRecords';
import { EventTimeline, type DirectionTime } from './EventTimeline';
import {
  BasisNote,
  LoadNotice,
  loadPublicData,
  Origin,
  ReportNav,
  useLoaded,
  type PublicData,
} from './parts';
import {
  cellsOf,
  EVENT_SHOP,
  EVENT_STARTS,
  konkukRows,
  leaveFromShop,
  onlyCells,
  parseLast,
  queryDates,
  sampleMembers,
  timeText,
} from './report';
import styles from './report.module.css';
import { HWAYANG_SHOPS } from './sources';

const TOTAL = KONKUK_DIRECTIONS.length;

/** S7 건대 상권 리포트. 점주가 20분 행사의 시작을 정하는 화면이다 */
export function KonkukReport() {
  const { data, failed, retry } = useLoaded(loadPublicData);
  return (
    <div className={styles.screen}>
      <ReportNav here={KONKUK_REPORT_HREF} place="위" />
      <header>
        <h1>{EVENT_DURATION_MIN}분 행사를 몇 시에 시작할까요?</h1>
      </header>
      {data ? (
        <EventPlanner data={data} />
      ) : (
        <>
          <LoadNotice failed={failed} retry={retry} />
          {/* 읽는 중에 미리 그리면 자료가 온 뒤 다시 만들어져 요청이 두 번 나간다 */}
          {failed && <AppRecords area="konkuk" />}
        </>
      )}
    </div>
  );
}

function EventPlanner({ data }: { data: PublicData }) {
  const [start, setStart] = useState<ServiceMin>(EVENT_DEFAULT_START);
  /** 추천을 적용하기 전의 시각. 되돌리기 버튼이 쓴다 */
  const [before, setBefore] = useState<ServiceMin | null>(null);
  const applyButton = useRef<HTMLButtonElement>(null);

  const rows = konkukRows(data.rows);
  const directions = rows.map((r) => ({ dir: r.dir, lastMin: parseLast(r.last) }));
  const members = sampleMembers(data.table);
  const compare = (at: ServiceMin) => compareEvent(at, directions, members);

  const result = compare(start);
  const { selected, recommended } = result;
  const applied = recommended?.startMin === start;
  const times: DirectionTime[] = KONKUK_DIRECTIONS.map((dir) => {
    const found = directions.filter((d) => d.dir === dir);
    const lastMin = found.length === 1 ? found[0]!.lastMin : null;
    return {
      dir,
      lastMin,
      leaveMin: lastMin === null ? null : leaveFromShop(lastMin),
      stays: selected.eligibleDirections.includes(dir),
    };
  }).sort((a, b) => (a.leaveMin ?? Infinity) - (b.leaveMin ?? Infinity));
  const directionCells = cellsOf(rows);
  const memberCells = members.map((m) => ({ hub: EVENT_SHOP.hub, station: m.station }));
  const dates = (cells: typeof memberCells) => queryDates(onlyCells(data.table, cells)).join(', ');
  const maxInflow = Math.max(...rows.map((r) => r.inflow));

  const pick = (at: ServiceMin) => {
    setStart(at);
    setBefore(null);
  };
  const apply = () => {
    if (!recommended || applied) return;
    setBefore(start);
    setStart(recommended.startMin);
  };
  const undo = () => {
    if (before === null) return;
    pick(before);
    applyButton.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className={styles.versus}>
        <div className={styles.mine}>
          <h2>고른 시각</h2>
          <EventTimes result={selected} marked />
          <Counts result={selected} members={members} marked />
        </div>
        <Recommendation result={result} members={members} />
      </div>
      <p className={styles.verdict} aria-live="polite" data-testid="event-verdict">
        <Verdict result={result} times={times} />
      </p>
      {recommended && (
        <p className={styles.why} data-testid="event-why">
          {TOTAL}개 귀가 방향 중 {EVENT_MIN_DIRECTIONS}개 이상이 끝까지 참여할 수 있는 가장 늦은
          시작이 <b>{timeText(recommended.startMin)}</b>이에요.{' '}
          <NextSlot from={recommended.startMin} compare={compare} />
        </p>
      )}

      <section aria-labelledby="pick-title">
        <h2 id="pick-title">시작 시각 고르기</h2>
        <p className={styles.dim}>작은 숫자는 {TOTAL}개 방향 중 끝까지 있을 수 있는 방향 수예요.</p>
        <div className={styles.options} role="group" aria-labelledby="pick-title">
          {EVENT_STARTS.map((at) => {
            const count = compare(at).selected.eligibleDirections.length;
            return (
              <button
                key={at}
                type="button"
                data-testid={`event-option-${at}`}
                data-enough={count >= EVENT_MIN_DIRECTIONS}
                aria-pressed={at === start}
                onClick={() => pick(at)}
              >
                <strong>{timeText(at)}</strong>
                <span>
                  {count}/{TOTAL}
                  {recommended?.startMin === at && ' 추천'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="axis-title">
        <Origin>공개 자료</Origin>
        <h2 id="axis-title">방향마다 언제 나가야 할까요?</h2>
        <EventTimeline times={times} startMin={selected.startMin} endMin={selected.endMin} />
        <p className={styles.dim}>
          {EVENT_SHOP.name} 기준 · 막차에서 도보 {EVENT_SHOP.walkMin}분과 여유 {BUFFER_MIN}분을 뺀
          시각이에요.
        </p>
        <BasisNote table={onlyCells(data.table, [...directionCells, ...memberCells])} />
        <p className={styles.dim} data-testid="event-dates">
          귀가 방향은 {dates(directionCells)}, 예시 일행은 {dates(memberCells)}에 조회했어요.
        </p>
        <details className={styles.details}>
          <summary>방향 이름과 나가는 시각 보기</summary>
          <dl>
            <dt>끝까지 참여할 수 있는 방향</dt>
            <dd>{selected.eligibleDirections.join(', ') || '없어요'}</dd>
            <dt>{timeText(selected.endMin)} 전에 나가야 하는 방향</dt>
            <dd data-testid="early-directions">
              {times
                .filter((t) => !t.stays && t.leaveMin !== null)
                .map((t) => `${t.dir}행 ${timeText(t.leaveMin!)}`)
                .join(', ') || '없어요'}
            </dd>
            {result.problemDirections.length > 0 && (
              <>
                <dt>막차를 확인 중인 방향</dt>
                <dd>{result.problemDirections.join(', ')}</dd>
              </>
            )}
          </dl>
        </details>
      </section>

      <section aria-labelledby="sample-title">
        <Origin>예시 일행 · 실제 손님이 아니에요</Origin>
        <h2 id="sample-title">대화·부평·서현으로 가는 3명</h2>
        <ul className={styles.sample}>
          {members.map((m) => {
            const stays = selected.eligibleMemberIndices.includes(m.index);
            return (
              <li key={m.index}>
                <span>{stationName(m.station)}행</span>
                <span>{m.leaveMin === null ? '막차 미확인' : `${timeText(m.leaveMin)}에 나가요`}</span>
                <strong data-stays={stays}>
                  {m.leaveMin === null ? '확인 중' : stays ? '✓ 끝까지' : '✕ 먼저'}
                </strong>
              </li>
            );
          })}
        </ul>
        <p className={styles.dim}>
          방향 수는 각 대표 역을 한 번씩 셉니다. 예시 일행은 대화·부평·서현 3명입니다. 실제 손님 수와
          매출 효과는 조사 전입니다.
        </p>
      </section>

      <section aria-labelledby="inflow-title">
        <Origin>공개 자료</Origin>
        <h2 id="inflow-title">건대로 오는 사람들의 귀가 방향</h2>
        <table className={styles.inflow} aria-labelledby="inflow-title">
          <thead>
            <tr>
              <th scope="col">방향</th>
              <th scope="col">막차</th>
              <th scope="col">하루 평균 유입</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const lastMin = directions[i]!.lastMin;
              return (
                <tr key={i}>
                  <th scope="row">{r.dir}</th>
                  <td>{lastMin === null ? '미확인' : timeText(lastMin)}</td>
                  <td>
                    <span>{r.inflow.toLocaleString('ko-KR')}건</span>
                    <i aria-hidden="true" style={{ width: `${(r.inflow / maxInflow) * 100}%` }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className={styles.dim}>
          2026년 10월 금·토 4일, 17~21시에 경기·인천에서 온 20~30대 이동이에요. 유입은 추천 계산에 쓰지
          않았어요.
        </p>
        <p className={styles.shops}>
          화양동 음식점·주점 <strong>{HWAYANG_SHOPS.toLocaleString('ko-KR')}곳</strong>
          <small>2025년 4분기 · 커피와 제과는 뺐어요</small>
        </p>
        <p className={styles.dim}>
          출처: 수도권 생활이동(OA-22299), 상권분석서비스 점포(OA-22172).
          <Link href={ABOUT_HREF}>자료 기간과 출처 보기</Link>
        </p>
      </section>

      <AppRecords area="konkuk" />
      <ReportNav here={KONKUK_REPORT_HREF} place="아래" />

      <div className={styles.bar}>
        <button
          ref={applyButton}
          type="button"
          className={styles.main}
          data-testid="apply-recommendation"
          disabled={!recommended}
          aria-disabled={applied || undefined}
          onClick={apply}
        >
          추천 시각 {recommended && `${timeText(recommended.startMin)} `}
          {applied ? '적용됨' : '적용'}
        </button>
        {applied && before !== null && (
          <button
            type="button"
            className={styles.second}
            data-testid="undo-recommendation"
            onClick={undo}
          >
            {timeText(before)} 되돌리기
          </button>
        )}
      </div>
    </>
  );
}

function EventTimes({ result, marked }: { result: EventResult; marked?: boolean }) {
  return (
    <p className={styles.times}>
      <strong {...(marked && { 'data-testid': 'event-start', 'data-min': result.startMin })}>
        {timeText(result.startMin)}
      </strong>
      <span {...(marked && { 'data-testid': 'event-end', 'data-min': result.endMin })}>
        {timeText(result.endMin)}에 끝나요
      </span>
    </p>
  );
}

function Counts({
  result,
  members,
  marked,
}: {
  result: EventResult;
  members: MemberTime[];
  marked?: boolean;
}) {
  const lines = [
    {
      id: 'event-directions',
      label: '귀가 방향',
      count: result.eligibleDirections.length,
      total: TOTAL,
    },
    {
      id: 'event-members',
      label: '예시 일행',
      count: result.eligibleMemberIndices.length,
      total: members.length,
    },
  ];
  return (
    <dl className={styles.counts}>
      {lines.map(({ id, label, count, total }) => (
        <div
          key={id}
          {...(marked && { 'data-testid': id, 'data-count': count, 'data-total': total })}
        >
          <dt>{label}</dt>
          <dd>
            {count}/{total}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Recommendation({ result, members }: { result: EventComparison; members: MemberTime[] }) {
  const { status, recommended, problemDirections } = result;
  return (
    <div
      className={styles.best}
      data-testid="event-recommendation"
      data-status={status}
      data-min={recommended?.startMin ?? ''}
    >
      <h2>추천 시각</h2>
      <span className={styles.pickSeal} aria-hidden="true" lang="zh-Hant">
        鐘
      </span>
      {recommended && (
        <>
          <EventTimes result={recommended} />
          <Counts result={recommended} members={members} />
        </>
      )}
      {status === 'no_candidate' && (
        <p className={styles.problem}>
          <strong>조건을 만족하는 시간이 없어요</strong>
          {TOTAL}개 방향 중 {EVENT_MIN_DIRECTIONS}개 이상이 끝까지 있을 수 있는 시작이 없어요.
        </p>
      )}
      {status === 'incomplete' && (
        <p className={styles.problem}>
          <strong>막차 자료 확인 중</strong>
          {problemDirections.join(', ')} 방향을 확인하면 추천할 수 있어요.
        </p>
      )}
    </div>
  );
}

/** 고른 시각이 왜 되고 안 되는지 한 문장으로 말한다 */
function Verdict({ result, times }: { result: EventComparison; times: DirectionTime[] }) {
  const { selected, status, recommended } = result;
  const end = timeText(selected.endMin);
  const early = times.filter((t) => !t.stays && t.leaveMin !== null);
  if (status === 'incomplete') {
    return (
      <>
        확인된 방향만 세면 {selected.eligibleDirections.length}개가 {end}까지 있을 수 있어요.
      </>
    );
  }
  if (early.length === 0) {
    const later = recommended ? recommended.startMin - selected.startMin : 0;
    return (
      <>
        {end}까지 모든 방향이 있을 수 있어요.
        {later > 0 && ` ${later}분 늦춰도 ${EVENT_MIN_DIRECTIONS}개 이상이 남아요.`}
      </>
    );
  }
  if (early.length === 1) {
    return (
      <>
        {early[0]!.dir}행만 <b>{timeText(early[0]!.leaveMin!)}</b>에 먼저 나가야 해요.
      </>
    );
  }
  return (
    <>
      {timeText(selected.startMin)}에 시작하면{' '}
      <b>
        {TOTAL}개 중 {early.length}개 방향
      </b>
      이 끝나기 전에 나가야 해요.
    </>
  );
}

/** 추천보다 한 칸 늦으면 어떻게 되는지. 가장 늦은 시작인 까닭이다 */
function NextSlot({
  from,
  compare,
}: {
  from: ServiceMin;
  compare: (at: ServiceMin) => EventComparison;
}) {
  const next = from + EVENT_STEP_MIN;
  if (next > EVENT_LAST_START) return null;
  return (
    <>
      {timeText(next)}에 시작하면 {compare(next).selected.eligibleDirections.length}개로 줄어요.
    </>
  );
}
