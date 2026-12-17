'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { isWeekdayService } from '@/contract/calendar';
import { useDisplayNow } from '@/contract/clock';
import {
  KONKUK_REPORT_HREF,
  makeHref,
  SEOUL_REPORT_HREF,
  shopPreviewHref,
} from '@/contract/links';
import { DEMO_PARTY, resetDemoExample, useParty, type Party } from '@/contract/party';
import {
  BUFFER_MIN,
  hubName,
  MAX_MEMBERS,
  memberLabels,
  stationName,
  WALK_MAX,
  WALK_MIN,
} from '@/contract/places';
import type { ChangeReason, HubResult, StationId, Timetable } from '@/contract/types';
import { explainChange, rankHubs, serviceClock } from '@/core';
import { TimetableNote } from '@/shared/TimetableNote';
import styles from './home.module.css';
import { HubMap } from './HubMap';
import { StationPicker } from './StationPicker';
import { TopCard } from './TopCard';
import { useTimetable } from './useTimetable';
import { timeText, withSubject, withToward } from './words';

const same = (a: readonly StationId[], b: readonly StationId[]) => a.join() === b.join();
/** 순서와 상관없이 대화·부평 두 명인가 */
const isDemoPair = (members: readonly StationId[]) =>
  same([...members].sort(), [...DEMO_PARTY.members].sort());

const rank = (members: StationId[], walkMin: number, table: Timetable | null) =>
  table && members.length > 0 ? rankHubs({ members, walkMin, bufferMin: BUFFER_MIN }, table) : null;

export function HomeScreen() {
  const { ready, demo, party, setParty } = useParty({ seedDemo: true });
  const { table, failed, retry } = useTimetable();
  const [picking, setPicking] = useState(false);
  /** 방금 바꾼 일행. 1위가 바뀐 이유를 말할 때만 쓰고 저장하지 않는다 */
  const [edited, setEdited] = useState<{ from: StationId[]; to: StationId[] } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const answer = useRef<HTMLDivElement>(null);

  const { members, walkMin } = party;
  const results = useMemo(() => rank(members, walkMin, table), [members, walkMin, table]);
  const reason = useMemo(() => {
    if (!edited || !results || !same(edited.to, members)) return null;
    const before = rank(edited.from, walkMin, table);
    return before && explainChange(before, results);
  }, [edited, results, members, walkMin, table]);

  // 아래쪽을 보다가 친구를 더해도 바뀐 답이 바로 보이게 한다
  useEffect(() => {
    if (!edited) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    answer.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [edited]);

  /** 늘 저장된 최신 일행에서 고친다. 빠르게 여러 번 눌러도 어긋나지 않는다 */
  const editMembers = (change: (latest: StationId[]) => StationId[]) => {
    let from: StationId[] = [];
    let to: StationId[] = [];
    setParty((latest) => {
      from = latest.members;
      to = change(latest.members);
      return { ...latest, members: to };
    });
    if (!same(from, to)) setEdited({ from, to });
  };
  const add = (station: StationId) =>
    editMembers((latest) => (latest.length < MAX_MEMBERS ? [...latest, station] : latest));
  const closePicker = () => {
    setPicking(false);
    addButton.current?.focus({ preventScroll: true });
  };
  const changeWalk = (step: number) =>
    setParty((latest: Party) => ({ ...latest, walkMin: latest.walkMin + step }));

  // 버튼을 두 번 두드렸을 때 그 자리에 새로 나타난 링크가 열리지 않게 한다
  const ignoreDoubleTap = (e: MouseEvent) => {
    if (e.detail > 1 && (e.target as Element).closest('a')) e.preventDefault();
  };

  const count = members.length;
  const full = count >= MAX_MEMBERS;
  const top = results?.[0]?.rank === 1 ? results[0] : null;
  const tied = results?.filter((r) => r.rank === 1 && r !== top) ?? [];
  const next = top && results?.find((r) => r.rank !== null && r.rank > 1);
  const close = next ? top.groupLeaveMin! - next.groupLeaveMin! <= 3 : false;
  const quickJoin = demo && isDemoPair(members);

  const addMember = (look: string | undefined, label: string) => (
    <button
      key="add"
      ref={addButton}
      type="button"
      className={look}
      data-testid="add-member"
      disabled={full}
      aria-haspopup="dialog"
      onClick={() => setPicking(true)}
    >
      {label}
    </button>
  );

  const elsewhere = (
    <nav className={styles.more} aria-label="다른 화면">
      <Link href={shopPreviewHref('konkuk-a')} data-testid="try-shop">
        가게 체험 <small>시연용</small>
      </Link>
      <Link href={KONKUK_REPORT_HREF} data-testid="open-konkuk-report">
        행사 시간 비교
      </Link>
      <Link href={SEOUL_REPORT_HREF} data-testid="open-seoul-report">
        서울 리포트
      </Link>
    </nav>
  );

  return (
    <div className={styles.home} onClickCapture={ignoreDoubleTap}>
      <header className={styles.head}>
        <div className={styles.brand}>
          <p>
            삼경 <span lang="zh-Hant">三更</span>
          </p>
          {demo && (
            <button
              type="button"
              className={styles.reset}
              data-testid="demo-reset"
              onClick={() => {
                resetDemoExample();
                setEdited(null);
              }}
            >
              예시 처음부터
            </button>
          )}
        </div>
        {ready && count === 1 ? (
          <h1>{withToward(stationName(members[0]!))} 돌아가는 밤</h1>
        ) : (
          <h1>
            어디서 만나야 <br />
            가장 오래 함께 있을까요?
          </h1>
        )}
        <p className={styles.lead}>
          {ready && count === 1
            ? '친구를 더하면 다 같이 가장 오래 있을 동네를 알려 줘요.'
            : '귀가역을 고르면 다 같이 가장 오래 있을 동네를 알려 줘요.'}
        </p>
      </header>

      <div ref={answer} className={styles.answer}>
        {ready && count > 0 && (
          <ul className={styles.party} aria-label="함께 만날 사람">
            {members.map((station, i) => (
              <li key={i} data-testid={`member-${i}`}>
                {stationName(station)}행
                <button
                  type="button"
                  data-testid={`remove-member-${i}`}
                  aria-label={`${stationName(station)}행 빼기`}
                  onClick={() => editMembers((latest) => latest.filter((_, at) => at !== i))}
                >
                  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                    <path d="M1 1 11 11 M11 1 1 11" stroke="currentColor" strokeWidth="2" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div aria-live="polite">
          {count > 1 && top && <TopCard top={top} tied={tied} walkMin={walkMin} reason={reason} />}
          {reason && results && <Reason reason={reason} results={results} />}
          {results && !top && (
            <p className={styles.notice}>
              이 일행은 아직 막차를 확인하지 못했어요. 모르는 역:{' '}
              {[...new Set(results.flatMap((r) => r.missing))].map(stationName).join(', ')}
            </p>
          )}
        </div>
        {failed && (
          <div className={styles.notice} role="alert">
            막차표를 불러오지 못했어요.
            <button type="button" onClick={retry}>
              다시 불러오기
            </button>
          </div>
        )}
      </div>

      {ready && table && results && <BasisNote demo={demo} table={table} late={false} />}

      {count > 0 && elsewhere}

      <section className={styles.compare} aria-labelledby="compare-title">
        <div className={styles.compareHead}>
          <h2 id="compare-title">{results ? '동네마다 일어날 시각' : '비교하는 동네 여섯 곳'}</h2>
          {results && <p>평일 시간표 기준</p>}
        </div>
        {results && (
          <div className={styles.walk}>
            <span id="walk-label">역까지 걷는 시간</span>
            <div role="group" aria-labelledby="walk-label">
              <button
                type="button"
                data-testid="walk-minus"
                aria-label="1분 줄이기"
                disabled={walkMin <= WALK_MIN}
                onClick={() => changeWalk(-1)}
              >
                −
              </button>
              <output data-testid="walk-value">{walkMin}분</output>
              <button
                type="button"
                data-testid="walk-plus"
                aria-label="1분 늘리기"
                disabled={walkMin >= WALK_MAX}
                onClick={() => changeWalk(1)}
              >
                +
              </button>
            </div>
          </div>
        )}
        <HubMap results={results} />
        {results && (
          <ol className={styles.ranks}>
            {results.map((r) => (
              <HubRow key={r.hub} result={r} results={results} />
            ))}
          </ol>
        )}
        {close && (
          <p className={styles.small}>
            모든 동네에 같은 도보 시간을 적용했어요. 실제 가게별 도보 시간에 따라 순위가 달라질 수
            있어요.
          </p>
        )}
      </section>

      {ready && table && results && <BasisNote demo={demo} table={table} late />}
      {count === 0 && elsewhere}

      {ready && (
        <div className={styles.bar}>
          {full && <p id="full-note">4명까지 비교할 수 있어요</p>}
          <div>
            {count === 0 && (
              <button
                key="example"
                type="button"
                className={styles.second}
                onClick={() => editMembers(() => [...DEMO_PARTY.members])}
              >
                예시로 보기
              </button>
            )}
            {count === 0
              ? addMember(styles.main, '귀가역 고르기')
              : addMember(count === 1 ? styles.main : styles.second, '친구 한 명 더하기')}
            {quickJoin && (
              <button
                key="join"
                type="button"
                className={styles.main}
                data-testid="demo-add-seohyeon"
                onClick={() =>
                  editMembers((latest) => (isDemoPair(latest) ? [...latest, 'seohyeon'] : latest))
                }
              >
                서현역 친구 합류
              </button>
            )}
            {count > 1 && !quickJoin && top && (
              <Link key="make" className={styles.main} href={makeHref(top.hub)}>
                통행첩 만들기
              </Link>
            )}
          </div>
        </div>
      )}

      {picking && (
        <StationPicker
          onPick={(station) => {
            add(station);
            closePicker();
          }}
          onClose={closePicker}
        />
      )}
    </div>
  );
}

/** 1위가 바뀐 이유. 같은 일행으로 두 동네를 나란히 재어 보여 준다 */
function Reason({ reason, results }: { reason: ChangeReason; results: HubResult[] }) {
  const leave = (hub: ChangeReason['to']) =>
    timeText(results.find((r) => r.hub === hub)!.groupLeaveMin!);
  return (
    <div className={styles.reason}>
      <p data-testid="change-reason">
        {stationName(reason.station)}행 막차가 {hubName(reason.from)}에서{' '}
        {timeText(reason.fromLastMin)}이라, {withSubject(hubName(reason.to))}{' '}
        <strong>{reason.gainMin}분 더</strong> 길어요.
      </p>
      <dl>
        <div>
          <dt>{hubName(reason.from)}</dt>
          <dd>{leave(reason.from)}</dd>
          <dd className={styles.gauge} aria-hidden="true">
            <i />
          </dd>
        </div>
        <div>
          <dt>{hubName(reason.to)}</dt>
          <dd>{leave(reason.to)}</dd>
          <dd className={styles.gauge} aria-hidden="true">
            <i />
            <b>+{reason.gainMin}분</b>
          </dd>
        </div>
      </dl>
    </div>
  );
}

function HubRow({ result: r, results }: { result: HubResult; results: HubResult[] }) {
  const marks = { 'data-testid': `hub-row-${r.hub}`, 'data-rank': r.rank ?? '' };
  if (r.rank === null) {
    return (
      <li>
        <div className={styles.rowUnknown} {...marks}>
          <span className={styles.rowRank}>–</span>
          <span className={styles.rowName}>
            <strong>{hubName(r.hub)}</strong>
            <small>막차 미확인: {r.missing.map(stationName).join(', ')}</small>
          </span>
        </div>
      </li>
    );
  }
  const shared = results.filter((o) => o.rank === r.rank).length > 1;
  const behind = results[0]!.groupLeaveMin! - r.groupLeaveMin!;
  const first = memberLabels(r.firstLeavers.map((i) => r.members[i]!.station)).join(' · ');
  return (
    <li>
      <Link className={styles.row} href={makeHref(r.hub)} {...marks}>
        <span className={styles.rowRank}>
          {shared && <small>공동 </small>}
          {r.rank}위
        </span>
        <span className={styles.rowName}>
          <strong>{hubName(r.hub)}</strong>
          <small>
            {r.firstLeavers.length < r.members.length && `${first} 먼저`}
            {r.firstLeavers.length < r.members.length && behind > 0 && ' · '}
            {behind > 0 && `${behind}분 짧음`}
          </small>
        </span>
        <span className={styles.rowTime}>{timeText(r.groupLeaveMin!)}</span>
      </Link>
    </li>
  );
}

/**
 * 기준 안내의 자리. 평일에는 순위 아래(late)에 두고, 주말과 공휴일에는 주의 문구가
 * 먼저 보이도록 답 바로 아래로 올린다. 두 자리 중 한 곳에만 나온다.
 */
function BasisNote({ demo, table, late }: { demo: boolean; table: Timetable; late: boolean }) {
  const now = useDisplayNow();
  if (!now) return null;
  const serviceDate = demo ? null : serviceClock(now).serviceDate;
  const weekday = serviceDate === null || isWeekdayService(serviceDate);
  if (weekday !== late) return null;
  return (
    <div className={weekday ? styles.note : `${styles.note} ${styles.noteAlert}`}>
      <TimetableNote table={table} serviceDate={serviceDate} />
    </div>
  );
}
