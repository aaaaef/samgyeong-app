'use client';

import { Brand } from '@/shared/Logo';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isWeekdayService } from '@/contract/calendar';
import { useDisplayNow } from '@/contract/clock';
import { EVENT_SAMPLE_MEMBERS, EVENT_SHOP_ID } from '@/contract/konkuk';
import { isPreviewEntry, KONKUK_REPORT_HREF, makeHref, shopHref } from '@/contract/links';
import { useParty } from '@/contract/party';
import {
  BUFFER_MIN,
  findShop,
  hubName,
  MAX_MEMBERS,
  memberLabels,
  SHOPS,
  stationName,
  type Shop,
} from '@/contract/places';
import type { HubResult, ServiceMin, StationId, Timetable } from '@/contract/types';
import { bellState, formatMin, serviceClock } from '@/core';
import { TimetableNote } from '@/shared/TimetableNote';
import { reportScan } from './scan';
import { seatRows, seatTimes } from './seat';
import styles from './shop.module.css';
import { StationPicker } from './StationPicker';
import { useTimetable } from './useTimetable';
import { formulaText, timeText } from './words';

/** S4 가게 QR 화면 */
export function ShopScreen({ shopId }: { shopId: string }) {
  const shop = findShop(shopId);
  return shop ? <Seat key={shop.id} shop={shop} /> : <UnknownShop />;
}

const sampleNames = EVENT_SAMPLE_MEMBERS.map(stationName).join('·');

function Seat({ shop }: { shop: Shop }) {
  const preview = isPreviewEntry(useSearchParams());
  const { ready, demo, party, setParty } = useParty();
  const { table, failed, retry } = useTimetable();
  const [picking, setPicking] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!preview) reportScan(shop.id);
  }, [preview, shop.id]);

  const { members } = party;
  const seat = useMemo(() => table && seatTimes(shop, members, table), [shop, members, table]);
  const count = members.length;
  const full = count >= MAX_MEMBERS;

  // 늘 저장된 최신 일행에서 고친다. 편집 중인 도보 값은 가게의 도보로 덮어쓰지 않는다
  const editMembers = (change: (latest: StationId[]) => StationId[]) =>
    setParty((latest) => ({ ...latest, members: change(latest.members) }));
  const closePicker = () => {
    setPicking(false);
    addButton.current?.focus({ preventScroll: true });
  };

  const eventLink = (
    <section className={styles.event}>
      <Link href={KONKUK_REPORT_HREF} data-testid="open-konkuk-report">
        건대 행사 시간 비교
      </Link>
      <p>
        {findShop(EVENT_SHOP_ID)!.name} 기준 예시 일행({sampleNames})으로 계산해요.
      </p>
    </section>
  );

  return (
    <div className={styles.shop}>
      <header className={styles.head}>
        <p className={styles.brand}>
          <Brand />
        </p>
        <h1 data-testid="shop-name">{shop.name}</h1>
        <p className={styles.lead} data-testid="shop-walk" data-walk={shop.walkMin}>
          {hubName(shop.hub)}역까지 걸어서 {shop.walkMin}분 · 가게가 정한 시간
        </p>
      </header>

      {ready && count === 0 && (
        <section className={styles.empty}>
          <h2>이 자리에서 몇 시에 일어나면 될까요?</h2>
          <p>막차에 맞춰 일어날 시각을 알려 줘요.</p>
        </section>
      )}

      {ready && count > 0 && (
        <ul className={styles.party} aria-label="함께 있는 사람">
          {members.map((station, i) => (
            <li key={`${station}-${members.slice(i).filter((s) => s === station).length}`} data-testid={`member-${i}`}>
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

      <div aria-live="polite">{ready && seat && <SeatCard seat={seat} shop={shop} demo={demo} />}</div>

      {failed && (
        <div className={styles.notice} role="alert">
          막차표를 불러오지 못했어요.
          <button type="button" onClick={retry}>
            다시 불러오기
          </button>
        </div>
      )}

      {ready && table && seat && <BasisNote demo={demo} table={table} />}

      {count > 0 && eventLink}

      {ready && (
        <div className={styles.bar}>
          {full && <p>4명까지 비교할 수 있어요</p>}
          <div>
            {count === 0 && (
              <button
                key="example"
                type="button"
                className={styles.second}
                data-testid="use-example"
                onClick={() => editMembers(() => [...EVENT_SAMPLE_MEMBERS])}
              >
                예시 일행으로 보기
                <small>{sampleNames}</small>
              </button>
            )}
            <button
              key="add"
              ref={addButton}
              type="button"
              className={count === 0 ? styles.main : styles.second}
              data-testid="add-member"
              disabled={full}
              aria-haspopup="dialog"
              onClick={() => setPicking(true)}
            >
              {count === 0 ? '귀가역 고르기' : '친구 한 명 더하기'}
            </button>
            {/* 막차를 모르는 사람이 있으면 통행첩을 만들 수 없다 (명세 A1의 422) */}
            {seat && seat.groupLeaveMin !== null && (
              <Link
                key="make"
                className={styles.main}
                data-testid="make-pass"
                href={makeHref(shop.hub, shop.id)}
              >
                통행첩 만들기
              </Link>
            )}
          </div>
        </div>
      )}

      {count === 0 && eventLink}

      {picking && (
        <StationPicker
          onPick={(station) => {
            editMembers((latest) => (latest.length < MAX_MEMBERS ? [...latest, station] : latest));
            closePicker();
          }}
          onClose={closePicker}
        />
      )}
    </div>
  );
}

/** '이 자리 기준' 첫 인정 종과 사람별 계산식 */
function SeatCard({ seat, shop, demo }: { seat: HubResult; shop: Shop; demo: boolean }) {
  const stations = seat.members.map((m) => m.station);
  const first = memberLabels(seat.firstLeavers.map((i) => stations[i]!)).join(' · ');
  const leave = seat.groupLeaveMin === null ? null : formatMin(seat.groupLeaveMin);

  return (
    <section className={styles.card} aria-labelledby="seat-title">
      <h2 id="seat-title" className={styles.seatTitle}>
        이 자리 기준
      </h2>
      {leave ? (
        <>
          <p className={styles.leaveLabel}>첫 인정 종 · 자리에서 일어날 시각</p>
          <p className={styles.leave} data-testid="group-leave" data-min={seat.groupLeaveMin!}>
            {leave.nextDay && <span className={styles.nextDay}>다음 날 </span>}
            {leave.text}
          </p>
          <BellNotice
            leaveMin={seat.groupLeaveMin!}
            lastMin={seat.groupLastMin!}
            walkMin={shop.walkMin}
            demo={demo}
          />
          {stations.length > 1 && (
            <p className={styles.who}>
              {seat.firstLeavers.length === stations.length
                ? '다 같이 일어나요'
                : `${first}이 먼저 일어나요`}
            </p>
          )}
        </>
      ) : (
        <p className={styles.unknown} data-testid="seat-unknown">
          {seat.missing.map((s) => `${stationName(s)}행`).join(' · ')} 막차를 아직 확인하지 못했어요.
          그래서 일행의 첫 인정 종을 정할 수 없어요.
        </p>
      )}
      <ul className={styles.times}>
        {seatRows(seat.members).map((m) => (
          <li
            key={m.station}
            data-testid={`seat-time-${m.station}`}
            data-min={m.leaveMin ?? ''}
          >
            <strong>{memberLabels(stations.filter((s) => s === m.station))[0]}</strong>
            <span className={styles.time}>{m.leaveMin === null ? '–' : timeText(m.leaveMin)}</span>
            <small>
              {m.lastMin === null ? '막차 미확인' : formulaText(m.lastMin, shop.walkMin, BUFFER_MIN)}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface BellNoticeProps {
  leaveMin: ServiceMin;
  lastMin: ServiceMin;
  walkMin: number;
  demo: boolean;
}

/** 첫 인정 종이 이미 지났을 때의 한 줄 안내. 평일 시간표를 믿을 수 없는 날에는 내지 않는다 */
function BellNotice({ leaveMin, lastMin, walkMin, demo }: BellNoticeProps) {
  const now = useDisplayNow();
  if (!now) return null;
  const { serviceDate, nowMin } = serviceClock(now);
  if (!demo && !isWeekdayService(serviceDate)) return null;
  const state = bellState(leaveMin, lastMin, walkMin, nowMin);
  if (state !== 'now' && state !== 'late') return null;
  return (
    <p className={styles.bellNotice} data-testid="bell-notice" data-state={state}>
      {state === 'now'
        ? `지금 일어나세요. 막차 ${timeText(lastMin)}`
        : '막차를 놓쳤을 수 있어요. 실제 운행을 확인하세요'}
    </p>
  );
}

function BasisNote({ demo, table }: { demo: boolean; table: Timetable }) {
  const now = useDisplayNow();
  if (!now) return null;
  return (
    <div className={styles.note}>
      <TimetableNote table={table} serviceDate={demo ? null : serviceClock(now).serviceDate} />
    </div>
  );
}

/** 없는 가게 id. 여기서 고른 것은 QR을 찍은 것이 아니므로 집계에 넣지 않는다 */
function UnknownShop() {
  return (
    <div className={styles.shop} data-testid="shop-unknown">
      <header className={styles.head}>
        <p className={styles.brand}>
          <Brand />
        </p>
        <h1>
          이 QR은 쓸 수 없어요. <br />
          가게를 골라 주세요
        </h1>
      </header>
      <ul className={styles.shops}>
        {SHOPS.map((s) => (
          <li key={s.id}>
            <Link href={`${shopHref(s.id)}?entry=preview`} data-testid={`shop-option-${s.id}`}>
              <strong>{s.name}</strong>
              <span>
                {hubName(s.hub)}역까지 걸어서 {s.walkMin}분
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
