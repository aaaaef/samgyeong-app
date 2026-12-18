import { Brand } from '@/shared/Logo';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { isWeekdayService, NOT_WEEKDAY_NOTICE } from '@/contract/calendar';
import { displayNow, realNow, setDemoMode, useBellTarget, useDemoMode, useDisplayNow } from '@/contract/clock';
import { KONKUK_REPORT_HREF, passHref } from '@/contract/links';
import { serviceInstant } from '@/contract/serviceDay';
import { hubName } from '@/contract/places';
import type { BellState, Pass, StationId } from '@/contract/types';
import { bellState, minutesSince } from '@/core';
import { TimetableNote } from '@/shared/TimetableNote';
import { usePublicBaseUrl } from '@/shared/usePublicBaseUrl';
import { BellIcon } from '../BellIcon';
import { copyText } from '../device';
import styles from '../guest.module.css';
import { markSeen, noteMe, useOutbox } from '../outbox/sync';
import { PeopleChoice } from '../PeopleChoice';
import { PlaceCard } from '../PlaceCard';
import { durationText, instantText, peopleOf, shareText, timeText, type Person } from '../text';
import { useTimetable } from '../useTimetable';
import { askPush, PUSH_MAX_AHEAD_MS, PUSH_WORDS, usePushStatus, wantPush } from './bellPush';
import { chooseMe, turnOffBell, turnOnBell, useBellStore } from './bellStore';
import { unlockSound } from './toll';
import { useBell } from './useBell';

/** 종 상태의 문구 (명세 S3) */
function bellWords(state: BellState, me: Person, nowMin: number) {
  switch (state) {
    case 'before':
      return `종까지 ${durationText(me.leaveMin - nowMin)}`;
    case 'soon':
      return '곧 일어날 시간이에요';
    case 'now':
      return (
        <>
          지금 일어나세요. <span style={{ whiteSpace: 'nowrap' }}>막차 {timeText(me.lastMin)}</span>
        </>
      );
    case 'late':
      return '막차를 놓쳤을 수 있어요. 실제 운행을 확인하세요';
  }
}

/** 오프라인에서 다시 열 수 있게 서비스 워커에 이 화면을 남겨 달라고 한다 */
function keepForOffline(token: string): void {
  navigator.serviceWorker?.ready
    .then((r) => r.active?.postMessage({ type: 'keep-pass', path: passHref(token) }))
    .catch(() => {});
}

/** pushKey는 알림 종의 공개 키다. 서버에 알림 설정이 없으면 null이고 알림을 묻지 않는다 */
export function PassView({ pass, pushKey }: { pass: Pass; pushKey: string | null }) {
  const { token } = pass;
  const demo = useDemoMode();
  const now = useDisplayNow();
  const { table } = useTimetable();
  const base = usePublicBaseUrl();
  const store = useBellStore();
  const { saved } = useOutbox();
  const [message, setMessage] = useState('');
  /** 복사도 되지 않을 때 길게 눌러 복사하도록 보여 주는 주소 */
  const [shownUrl, setShownUrl] = useState<string | null>(null);
  useBellTarget(pass.serviceDate, pass.groupLeaveMin);

  // 시연 통행첩은 시연 시계로, 실제 통행첩은 실제 시각으로만 본다. 두 시각을 섞지 않는다
  const clockMatches = demo === pass.isDemo;
  useEffect(() => {
    if (demo !== null && !clockMatches) setDemoMode(pass.isDemo);
  }, [demo, clockMatches, pass.isDemo]);

  useEffect(() => {
    keepForOffline(token);
    markSeen(token);
  }, [token]);

  const people = peopleOf(pass.members);
  // 나중에 저장된 통행첩은 만들 때 고른 사람으로 연다. 이 화면에서 고른 사람과 켜 둔 종이 먼저다
  const picked =
    [store.bell, store.me].find((w) => w?.token === token)?.station ??
    saved.find((s) => s.token === token)?.me;
  const me = people.find((p) => p.station === picked) ?? people[0]!;
  const nowMin = now && clockMatches ? minutesSince(pass.serviceDate, now) : null;
  const stateOf = (p: Person) =>
    nowMin === null ? null : bellState(p.leaveMin, p.lastMin, pass.walkMin, nowMin);
  const state = stateOf(me);
  const ahead = (s: BellState | null) => s === 'before' || s === 'soon';

  const weekday = pass.isDemo || isWeekdayService(pass.serviceDate);
  const { on, rung, needsTouch } = useBell({ token, station: me.station }, state, weekday);

  /** 앞으로 울릴 종. 켠 채로 시각이 지난 뒤에 열었으면 울리지 않는다(B4) */
  const armed = on && ahead(state);

  // 알림 종(B1-1)을 켜 둔 종에 맞춘다. 나를 바꾸거나 시연 시각을 옮기면 다시 보내고, 끄면 지운다.
  // 같은 값이면 wantPush가 보내지 않으므로 그릴 때마다 불러도 된다
  const push = usePushStatus(pushKey);
  const otherBell = store.bell !== null && store.bell.token !== token;
  useEffect(() => {
    // 다른 통행첩에서 켠 종의 알림은 건드리지 않는다
    if (!pushKey || nowMin === null || otherBell) return;
    const real = realNow().getTime();
    // 울릴 시각은 실제 시각이다. 시연 모드는 시연 시계가 앞서거나 늦은 만큼 옮긴다
    const shift = pass.isDemo ? displayNow().getTime() - real : 0;
    const ringAt = serviceInstant(pass.serviceDate, me.leaveMin) - shift;
    wantPush(pushKey, armed && ringAt - real <= PUSH_MAX_AHEAD_MS ? ringAt : null);
  });

  const choose = (station: StationId) => {
    const next = people.find((p) => p.station === station)!;
    noteMe(token, station);
    // 켜 둔 종은 나를 따라온다. 이미 시각이 지난 사람으로 바꾸면 끈다
    if (armed && ahead(stateOf(next))) return turnOnBell({ token, station });
    if (store.bell?.token === token) turnOffBell();
    chooseMe({ token, station });
  };

  const toggle = () => {
    setMessage('');
    if (armed) return turnOffBell();
    void unlockSound();
    // 알림 허락은 이 누름 안에서 묻는다. 기다리지 않는다. 알림이 안 돼도 종은 켜진다
    askPush(pushKey);
    turnOnBell({ token, station: me.station });
  };

  /** 공유 창이 열려 있는 동안 다시 누르면 브라우저가 오류를 낸다. 그때 링크 복사로 넘어가지 않게 한다 */
  const sharing = useRef(false);
  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    try {
      await shareOrCopy();
    } finally {
      sharing.current = false;
    }
  };

  const shareOrCopy = async () => {
    const url = `${base ?? window.location.origin}${passHref(token)}`;
    setShownUrl(null);
    if (navigator.share) {
      try {
        return await navigator.share({ text: shareText(pass.hub, pass.members, url) });
      } catch (error) {
        // 공유 창을 그냥 닫은 것이다
        if ((error as DOMException).name === 'AbortError') return;
      }
    }
    if (await copyText(url)) return setMessage('링크를 복사했어요');
    setMessage('복사하지 못했어요. 아래 주소를 길게 눌러 복사해 주세요');
    setShownUrl(url);
  };

  return (
    <div className={styles.screen}>
      <p className={styles.brand}>
        <Link href="/">
          <Brand />
        </Link>
      </p>
      <h1>{hubName(pass.hub)}에서 만나요</h1>

      <PlaceCard
        people={people}
        groupLeaveMin={pass.groupLeaveMin}
        shopId={pass.shopId}
        walkMin={pass.walkMin}
        bufferMin={pass.bufferMin}
      />

      <section
        className={styles.bell}
        data-testid="bell"
        data-state={state ?? ''}
        data-on={armed}
        data-rung={rung}
        aria-labelledby="bell-title"
      >
        <BellIcon className={styles.bellIcon} />
        <div>
          <h2 id="bell-title">
            내 종 · {me.label} {timeText(me.leaveMin)}
          </h2>
          <p className={styles.bellWords} aria-live="assertive" data-testid="bell-words">
            {state && nowMin !== null && bellWords(state, me, nowMin)}
          </p>
          {armed && (
            <p data-testid="bell-push-note" data-push={push}>
              종을 켰어요. {PUSH_WORDS[push]}
            </p>
          )}
          {armed && needsTouch && <p>소리가 막혀 있어요. 화면을 한 번 누르면 종소리가 나요</p>}
          {rung && !ahead(state) && <p>종이 한 번 울렸어요</p>}
        </div>
      </section>

      <PeopleChoice people={people} me={me.station} onChoose={choose} />

      {pass.hub === 'konkuk' && (
        <p className={styles.event}>
          <Link href={KONKUK_REPORT_HREF} data-testid="open-konkuk-report">
            건대 행사 시간 비교
          </Link>
          <small>청춘포차 (시연용) 기준, 예시 일행으로 계산해요</small>
        </p>
      )}

      <div className={weekday ? styles.note : `${styles.note} ${styles.noteAlert}`}>
        {table ? (
          <TimetableNote table={table} serviceDate={pass.isDemo ? null : pass.serviceDate} />
        ) : (
          <div data-testid="timetable-note">
            <p>평일 지하철 막차 기준 · 조회일을 불러오지 못했어요</p>
            {!weekday && <p role="note">{NOT_WEEKDAY_NOTICE}</p>}
          </div>
        )}
        <p>이 통행첩은 {instantText(Date.parse(pass.expiresAt))}에 만료돼요</p>
      </div>

      <div className={styles.bar}>
        <p className={styles.barNote} role="status" data-testid="pass-message">
          {message}
        </p>
        {shownUrl && <p className={styles.copyable}>{shownUrl}</p>}
        <div className={styles.barRow}>
          <button type="button" className={styles.second} data-testid="share" onClick={share}>
            공유하기
          </button>
          <button
            type="button"
            className={styles.main}
            data-testid="bell-toggle"
            aria-pressed={armed}
            disabled={!weekday || !ahead(state)}
            onClick={toggle}
          >
            {armed ? '내 종 끄기' : '내 종 켜기'}
          </button>
        </div>
      </div>
    </div>
  );
}
