'use client';

import { Fragment } from 'react';
import type { CutRankRow } from '@/contract/data';
import { ABOUT_HREF, SEOUL_REPORT_HREF } from '@/contract/links';
import { stationName } from '@/contract/places';
import Link from 'next/link';
import { AppRecords } from './AppRecords';
import { BasisNote, LoadNotice, loadPublicData, Origin, ReportNav, useLoaded } from './parts';
import {
  alternativesFor,
  cellsOf,
  onlyCells,
  parseLast,
  sourceHubName,
  summarizeSeoul,
  timeText,
  TOP_DIRECTIONS,
} from './report';
import styles from './report.module.css';
import { MATCHED_PERCENT } from './sources';

/** S6 서울시 막차 리포트 */
export function SeoulReport() {
  const { data, failed, retry } = useLoaded(loadPublicData);
  const seoul = data && summarizeSeoul(data.rows);

  return (
    <div className={styles.screen}>
      <ReportNav here={SEOUL_REPORT_HREF} place="위" />
      <header>
        <Origin>공개 자료로 계산</Origin>
        <h1>서울의 밤은 어느 막차에서 잘릴까요?</h1>
      </header>

      {!data || !seoul ? (
        <LoadNotice failed={failed} retry={retry} />
      ) : (
        <>
          <dl className={styles.headline}>
            <div>
              <dt>잘린 밤</dt>
              <dd data-testid="seoul-total" data-hours={seoul.totalHours}>
                <small>하룻밤 약</small> {seoul.totalHours.toLocaleString('ko-KR')}시간
              </dd>
            </div>
            <div>
              <dt>{TOP_DIRECTIONS.join('·')} 방향</dt>
              <dd data-testid="seoul-share" data-percent={seoul.topShare}>
                {seoul.topShare}%
              </dd>
            </div>
          </dl>
          <p className={styles.dim}>
            잘린 밤은 하루 평균 유입에 막차부터 자정까지 빈 시간을 곱한 값이에요. 클수록 먼저 살펴볼
            방향이에요.
          </p>
          <BasisNote table={onlyCells(data.table, cellsOf(data.rows))} />

          <section className={styles.ledger} aria-labelledby="cut-title">
            <h2 id="cut-title">자정 전에 끊기는 {seoul.cut.length}개 방향</h2>
            <RankTable rows={seoul.cut} label="cut-title" />
          </section>

          <section className={styles.ledger} aria-labelledby="late-title">
            <h2 id="late-title">자정 넘어 운행 · 알리기 먼저</h2>
            <p className={styles.dim}>
              막차가 자정을 넘는 {seoul.late.length}개 방향이에요. 늘리기보다 아직 탈 수 있다고 알리는
              일이 먼저예요.
            </p>
            <RankTable rows={seoul.late} label="late-title" />
          </section>

          <section aria-labelledby="read-title">
            <h2 id="read-title">이 숫자를 읽는 법</h2>
            <p>
              2026년 10월 금·토 4일, 17~21시에 경기·인천에서 온 20~30대 이동의 하루 평균이에요. 막차를
              확인한 {MATCHED_PERCENT}%만 계산했어요.
            </p>
            <p>버스는 반영하지 않았어요. 손실 매출이나 실제 귀가 인원이 아니에요.</p>
            <p className={styles.dim}>
              출처: 서울특별시·KT 수도권 생활이동(OA-22299), 카카오맵 평일 막차 조회(2026-12-04·06).
              <Link href={ABOUT_HREF}>자료 기간과 계산식 보기</Link>
            </p>
          </section>
        </>
      )}

      <AppRecords area="seoul" />
      <ReportNav here={SEOUL_REPORT_HREF} place="아래" />
    </div>
  );
}

function RankTable({ rows, label }: { rows: CutRankRow[]; label: string }) {
  return (
    <table className={styles.ranks} aria-labelledby={label}>
      <thead>
        <tr>
          <th scope="col">번화가</th>
          <th scope="col">귀가 방향</th>
          <th scope="col">막차</th>
          <th scope="col">
            하루 평균 유입<small>건</small>
          </th>
          <th scope="col">
            자정까지 빈 시간<small>분</small>
          </th>
          <th scope="col">
            잘린 밤<small>시간</small>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const last = parseLast(r.last);
          return (
            <Fragment key={`${r.hub}|${r.dir}`}>
              <tr data-testid="seoul-row" data-hub={r.hub} data-dir={r.dir}>
                <td>{sourceHubName(r.hub)}</td>
                <th scope="row">{r.dir}</th>
                <td>{last === null ? '미확인' : timeText(last)}</td>
                <td>{r.inflow.toLocaleString('ko-KR')}</td>
                <td>{r.cut}</td>
                <td>{Math.round(r.ph).toLocaleString('ko-KR')}</td>
              </tr>
              {alternativesFor(r).map((bus) => (
                <tr key={bus.text} className={styles.busRow}>
                  <td colSpan={6} data-testid="bus-note">
                    <dl>
                      <dt>확인한 버스</dt>
                      <dd>
                        <strong>{bus.text}</strong>
                        <small>
                          출처 {bus.source ?? '확인 중'} · 조회일 {bus.checkedOn ?? '확인 중'}
                        </small>
                      </dd>
                      <dt>확인하지 못한 것</dt>
                      <dd>
                        교통 상황에 따라 막차가 달라질 수 있어요. {stationName(bus.station)}역 도착
                        시각은 확인하지 못했어요
                      </dd>
                    </dl>
                    <small>지하철 순위와 잘린 밤 계산에는 넣지 않았어요.</small>
                  </td>
                </tr>
              ))}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
