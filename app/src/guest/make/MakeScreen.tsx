'use client';

import { Brand } from '@/shared/Logo';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { CreatePassRequest } from '@/contract/api';
import { isWeekdayService } from '@/contract/calendar';
import { realNow, useDisplayNow } from '@/contract/clock';
import { passHref, readMakeParams } from '@/contract/links';
import { useParty } from '@/contract/party';
import { BUFFER_MIN, hubName, stationName, stationRegion, WALK_MAX, WALK_MIN } from '@/contract/places';
import { DEMO_SERVICE_DATE, serviceInstant } from '@/contract/serviceDay';
import type { HubId, StationId } from '@/contract/types';
import { rankHubs, serviceClock } from '@/core';
import { TimetableNote } from '@/shared/TimetableNote';
import { copyText, newKey } from '../device';
import styles from '../guest.module.css';
import { CLOSE_MIN } from '../outbox/box';
import { OutboxNotice } from '../outbox/OutboxSync';
import { sendPass, sendReturn } from '../outbox/send';
import { enqueue, noteLost, noteSaved, useOutbox } from '../outbox/sync';
import { chooseMe } from '../pass/bellStore';
import { PeopleChoice } from '../PeopleChoice';
import { PlaceCard } from '../PlaceCard';
import { instantText, peopleOf, shareText, withTopic, type Timed } from '../text';
import { useTimetable } from '../useTimetable';

/** 바로 저장하지 못한 통행첩. 링크 대신 글을 준다 */
interface Unsaved {
  key: string;
  text: string;
  /** 보낼 목록에 넣었는가. 아니면 다시 보내지 않는다 */
  queued: boolean;
  reason: string;
}

export function MakeScreen() {
  const params = useSearchParams();
  const { hub, shop } = readMakeParams(params);
  const router = useRouter();
  const { ready, demo, party, setParty } = useParty();
  const { table, failed, retry } = useTimetable();
  const now = useDisplayNow();
  const [picked, setPicked] = useState<StationId | null>(null);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [unsaved, setUnsaved] = useState<Unsaved | null>(null);
  /** 화면이 다시 그려지기 전에 들어온 두 번째 누름을 막는다 */
  const busy = useRef(false);
  /** 이 화면에서 귀가 기록을 이미 보냈거나 보낼 목록에 넣었는가. 통행첩을 다시 만들어도 한 번만 보탠다 */
  const [shared, setShared] = useState(false);

  /** 지금 보고 있는 S2의 주소. 떠났으면 null */
  const here = useRef<string | null>(null);
  const address = params.toString();
  useEffect(() => {
    here.current = address;
    return () => {
      here.current = null;
    };
  }, [address]);

  if (unsaved) {
    return (
      <UnsavedPass
        unsaved={unsaved}
        onAgain={() => {
          busy.current = false;
          setSending(false);
          setUnsaved(null);
        }}
      />
    );
  }

  if (!hub) return <Detour title="만날 동네를 먼저 골라 주세요" action="만날 동네 고르기" />;
  if (!ready || !now) return <Frame title={`${hubName(hub)}에서 만나요`} />;
  const { members } = party;
  if (members.length === 0) {
    return <Detour title="함께 만날 사람을 먼저 골라 주세요" action="귀가역 고르기" />;
  }
  if (!table) {
    return (
      <Frame title={`${hubName(hub)}에서 만나요`}>
        {failed && (
          <div className={styles.notice} role="alert">
            막차표를 불러오지 못했어요.
            <button type="button" onClick={retry}>
              다시 불러오기
            </button>
          </div>
        )}
      </Frame>
    );
  }

  const walkMin = shop ? shop.walkMin : party.walkMin;
  const result = rankHubs({ members, walkMin, bufferMin: BUFFER_MIN }, table).find(
    (r) => r.hub === hub,
  )!;
  if (result.groupLeaveMin === null) {
    const names = result.missing.map(stationName).join(', ');
    return (
      <Detour
        title="이 일행은 아직 막차를 확인하지 못했어요"
        text={`${hubName(hub)}에서 ${withTopic(names)} 막차 미확인이라 통행첩을 만들 수 없어요.`}
        action="다른 동네 고르기"
      />
    );
  }

  const timed = result.members as Timed[]; // 순위가 있으면 모두의 막차를 안다
  const people = peopleOf(timed);
  const me = people.find((p) => p.station === picked) ?? people[0]!;
  const serviceDate = demo ? DEMO_SERVICE_DATE : serviceClock(now).serviceDate;
  const weekday = demo || isWeekdayService(serviceDate);

  const make = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);

    const firstTriedAt = realNow().getTime();
    const request: CreatePassRequest = {
      idempotencyKey: newKey(),
      hub,
      shopId: shop?.id ?? null,
      serviceDate,
      walkMin,
      members,
      isDemo: demo,
    };
    const from = here.current;
    const sent = await sendPass(request);
    const queued = sent.status === 'retry' && enqueue({ kind: 'pass', firstTriedAt, request, me: me.station });
    // 통행첩을 저장하지도, 목록에 넣지도 못했으면 다시 만들 것이므로 귀가 기록도 그때 보낸다
    if (consent && !demo && !shared && (sent.status === 'sent' || queued)) {
      setShared(true);
      void shareReturn(hub, serviceDate, me);
    }

    if (here.current !== from) {
      // 그사이 다른 화면으로 갔다. 끌고 오지 않고 알림으로 남긴다. 목록에 넣은 것은 저절로 알려진다
      if (sent.status === 'sent' && sent.pass) noteSaved(request.idempotencyKey, sent.pass, me.station);
      else if (!queued) noteLost();
      busy.current = false;
      setSending(false);
      return;
    }
    if (sent.status === 'sent' && sent.pass) {
      chooseMe({ token: sent.pass.token, station: me.station });
      router.push(passHref(sent.pass.token));
      return;
    }
    setUnsaved({
      key: request.idempotencyKey,
      text: shareText(hub, timed, null),
      queued,
      reason:
        sent.status === 'rejected'
          ? '이 내용으로는 통행첩을 만들 수 없어요. 일행과 동네를 다시 확인해 주세요'
          : '보낼 목록이 가득 차서 저장하지 못했어요. 연결된 뒤 다시 만들어 주세요',
    });
  };

  const changeWalk = (step: number) =>
    setParty((latest) => ({ ...latest, walkMin: latest.walkMin + step }));

  return (
    <Frame title={`${hubName(hub)}에서 만나요`}>
      <PlaceCard
        people={people}
        groupLeaveMin={result.groupLeaveMin}
        shopId={shop?.id ?? null}
        walkMin={walkMin}
        bufferMin={BUFFER_MIN}
      />

      <PeopleChoice people={people} me={me.station} disabled={sending} onChoose={setPicked} />

      <section className={styles.walk} aria-labelledby="walk-label">
        <h2 id="walk-label">역까지 걷는 시간</h2>
        {shop ? (
          <p>
            <output data-testid="walk-value">{walkMin}분</output>
            <small>가게에서 정한 값이에요</small>
          </p>
        ) : (
          <div role="group" aria-labelledby="walk-label">
            <button
              type="button"
              data-testid="walk-minus"
              aria-label="1분 줄이기"
              disabled={sending || walkMin <= WALK_MIN}
              onClick={() => changeWalk(-1)}
            >
              −
            </button>
            <output data-testid="walk-value">{walkMin}분</output>
            <button
              type="button"
              data-testid="walk-plus"
              aria-label="1분 늘리기"
              disabled={sending || walkMin >= WALK_MAX}
              onClick={() => changeWalk(1)}
            >
              +
            </button>
          </div>
        )}
      </section>

      <section className={styles.consent}>
        <label>
          <input
            type="checkbox"
            data-testid="consent"
            checked={consent && !demo}
            disabled={demo || sending || shared}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <strong>서울시 막차 리포트에 보태기</strong>
        </label>
        <p>
          {demo
            ? '시연 중에는 귀가 기록을 보내지 않아요'
            : shared
              ? '이 만남의 귀가 기록은 앞에서 보태기로 했어요. 다시 보내지 않아요.'
              : '동의하면 영업일, 만난 동네, 내 귀가 지역과 일어날 시각을 별도로 보내요. 시각은 10분 단위로 저장해요.'}
        </p>
      </section>

      <div className={weekday ? styles.note : `${styles.note} ${styles.noteAlert}`}>
        <TimetableNote table={table} serviceDate={demo ? null : serviceDate} />
      </div>

      <div className={styles.bar}>
        <p className={styles.barNote} data-testid="save-notice">
          통행첩을 만들면 일행의 귀가역과 도보 시간, 출발 시각이 서버에 저장돼요. 링크를 받은
          사람도 볼 수 있어요.
          <strong style={{ display: 'block' }}>
            {demo
              ? '시연 통행첩은 저장한 때부터 24시간 뒤에 만료돼요.'
              : `${instantText(serviceInstant(serviceDate, CLOSE_MIN))}에 만료돼요.`}
          </strong>
        </p>
        <div className={styles.barRow}>
          <button
            type="button"
            className={styles.main}
            data-testid="make-pass"
            disabled={sending}
            onClick={make}
          >
            {sending ? '만드는 중' : '통행첩 만들기'}
          </button>
        </div>
      </div>
    </Frame>
  );
}

/** 동의한 귀가 기록. 통행첩의 키, 주소, 가게를 넣지 않고 키를 새로 만든다 (명세 A3) */
async function shareReturn(hub: HubId, serviceDate: string, me: Timed): Promise<void> {
  const request = {
    idempotencyKey: newKey(),
    serviceDate,
    hub,
    region: stationRegion(me.station),
    leaveMin: me.leaveMin,
  };
  const sent = await sendReturn(request);
  if (sent.status === 'retry') enqueue({ kind: 'return', request });
}

function Frame({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className={styles.screen}>
      <p className={styles.brand}>
        <Link href="/">
          <Brand />
        </Link>
      </p>
      <OutboxNotice />
      <h1>{title}</h1>
      {children}
    </div>
  );
}

/** 아직 통행첩을 만들 수 없을 때 첫 화면으로 안내한다 */
function Detour({ title, text, action }: { title: string; text?: string; action: string }) {
  return (
    <Frame title={title}>
      {text && <p className={styles.lead}>{text}</p>}
      <div className={styles.actions}>
        <Link className={styles.main} href="/">
          {action}
        </Link>
      </div>
    </Frame>
  );
}

function UnsavedPass({ unsaved, onAgain }: { unsaved: Unsaved; onAgain(): void }) {
  const { items, saved } = useOutbox();
  const [message, setMessage] = useState('');
  // 한번 저장된 것을 봤으면, 만료되어 기기의 목록에서 빠져도 저장하지 못했다고 하지 않는다
  const found = saved.find((s) => s.key === unsaved.key);
  const [token, setToken] = useState<string | null>(null);
  const link = found?.token ?? token;
  useEffect(() => {
    if (found) setToken(found.token);
  }, [found]);
  const pending = unsaved.queued && items.some((i) => i.request.idempotencyKey === unsaved.key);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  const copy = async () =>
    setMessage(
      (await copyText(unsaved.text))
        ? '글을 복사했어요'
        : '복사하지 못했어요. 위의 글을 길게 눌러 복사해 주세요',
    );

  return (
    <div className={styles.screen}>
      <p className={styles.brand}>
        <Link href="/">
          <Brand />
        </Link>
      </p>
      <OutboxNotice skipKey={unsaved.key} />
      <div role="status" data-testid="make-status" data-state={link ? 'saved' : pending ? 'pending' : 'failed'}>
        <h1 ref={title} tabIndex={-1}>
          {link ? '통행첩을 저장했어요' : '친구에게는 글로 먼저 보내 주세요'}
        </h1>
        <p className={styles.lead}>
          {link
            ? '이제 링크로 보낼 수 있어요.'
            : pending
              ? '아직 저장하지 못했어요. 연결되면 자동으로 보낼게요'
              : unsaved.queued
                ? '통행첩을 저장하지 못했어요. 다시 만들어 주세요'
                : unsaved.reason}
        </p>
      </div>
      <pre className={styles.letter} data-testid="share-text">
        {unsaved.text}
      </pre>
      <p className={styles.lead} role="status">
        {message}
      </p>
      <div className={styles.actions}>
        {link && (
          <Link className={styles.main} href={passHref(link)} data-testid="saved-link">
            통행첩 보기
          </Link>
        )}
        <button
          type="button"
          className={link ? styles.second : styles.main}
          data-testid="copy-text"
          onClick={copy}
        >
          글로 복사하기
        </button>
        {!link && !pending && (
          <button type="button" className={styles.second} onClick={onAgain}>
            다시 만들기
          </button>
        )}
      </div>
    </div>
  );
}
