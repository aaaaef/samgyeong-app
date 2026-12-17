import type { ReactNode } from 'react';
import { ALTERNATIVES } from '@/contract/alternatives';
import { BUFFER_MIN, hubName, SHOPS, stationName } from '@/contract/places';
import { ReportNav } from './parts';
import styles from './report.module.css';
import {
  DEV_PACKAGES,
  FONT_PACKAGE,
  HWAYANG_SHOPS,
  MATCHED_PERCENT,
  RUNTIME_PACKAGES,
  TIMETABLE_QUERIES,
  type PackageLicense,
} from './sources';

/** 두 자료에서 뽑은 값이 저장소의 첫 커밋(2026-12-06)에 들어 있다 (명세 S8) */
const BEFORE_FIRST_COMMIT = (
  <>
    2026-12-06 이전<small>정확한 날짜는 기록이 없어요</small>
  </>
);

/** S8 자료 출처와 계산 방법. 정적인 글이라 DB와 자료 파일 없이도 열린다 */
export function AboutScreen() {
  return (
    <div className={styles.screen}>
      <ReportNav place="위" />
      <header>
        <h1>자료 출처와 계산 방법</h1>
        <p className={styles.dim}>
          미리 모은 자료가 어디서 왔고 언제 것인지, 어떻게 계산했는지 적었어요.
        </p>
      </header>

      <section aria-labelledby="sources-title">
        <h2 id="sources-title">화면에 쓴 자료</h2>
        <Source
          id="source-oa-22299"
          name="수도권 생활이동 (OA-22299)"
          rows={[
            ['출처', '서울 열린데이터광장, 서울특별시·KT'],
            ['쓴 곳', '서울 리포트와 건대 리포트의 유입'],
            ['자료 기간', '2026년 10월 16·17·23·24일 (금·토 4일)'],
            ['모은 날', BEFORE_FIRST_COMMIT],
          ]}
        />
        <Source
          id="source-oa-22172"
          name="상권분석서비스 점포-행정동 (OA-22172)"
          rows={[
            ['출처', '서울 열린데이터광장'],
            ['쓴 곳', `건대 리포트의 화양동 음식점·주점 ${HWAYANG_SHOPS}곳`],
            ['자료 기간', '2025년 4분기'],
            ['모은 날', BEFORE_FIRST_COMMIT],
          ]}
        />
        <Source
          id="source-timetable"
          name="평일 지하철 막차"
          rows={[
            ['출처', '카카오맵 막차보기에서 직접 조회'],
            ['쓴 곳', '모든 화면의 막차와 일어날 시각'],
            ['자료 기간', '평일 시간표'],
            ['모은 날', TIMETABLE_QUERIES.map((q) => `${q.date} (${q.cells}칸)`).join(', ')],
          ]}
        />
        {ALTERNATIVES.map((bus) => (
          <Source
            key={bus.text}
            id={`source-bus-${bus.hub}-${bus.station}`}
            name={`${hubName(bus.hub)} → ${stationName(bus.station)} 버스`}
            rows={[
              ['출처', bus.source ?? '확인 중'],
              ['쓴 곳', '서울 리포트의 버스 안내'],
              ['확인함', bus.text],
              [
                '확인 못 함',
                `${stationName(bus.station)}역 도착 시각. 교통 상황에 따라 막차가 달라질 수 있어요`,
              ],
              ['모은 날', bus.checkedOn ?? '확인 중'],
            ]}
          />
        ))}
      </section>

      <section aria-labelledby="how-title">
        <h2 id="how-title">계산 방법</h2>
        <dl className={styles.formulas}>
          <dt>일어날 시각(인정 종)</dt>
          <dd>
            막차 − 역까지 걷는 시간 − 여유 {BUFFER_MIN}분. 일행 중 가장 이른 시각이 첫 인정 종이에요.
          </dd>
          <dt>동네 순위</dt>
          <dd>
            첫 인정 종이 늦은 동네가 앞이에요. 한 명이라도 막차를 모르면 그 동네는 추천하지 않아요.
          </dd>
          <dt>잘린 밤</dt>
          <dd>
            하루 평균 유입(건) × 막차부터 자정까지 빈 시간(분) ÷ 60. 막차를 확인한 이동{' '}
            {MATCHED_PERCENT}%만 더했어요. 손실 매출이나 실제 귀가 인원이 아니에요.
          </dd>
          <dt>행사 추천 시각</dt>
          <dd>
            건대 7개 귀가 방향 중 6개 이상이 20분 행사의 끝까지 있을 수 있는 가장 늦은 시작이에요. 6개는
            시간을 비교하려고 정한 시연 목표예요.
          </dd>
        </dl>
      </section>

      <section aria-labelledby="limits-title">
        <h2 id="limits-title">알아 두세요</h2>
        <ul className={styles.plain}>
          <li>평일 기준이에요. 토·일요일과 공휴일에는 막차가 다를 수 있어요.</li>
          <li>버스 미반영. 순위와 잘린 밤은 지하철만 계산했어요.</li>
          <li>실시간 지연은 반영하지 않아요. 출발 전에 실제 막차를 확인하세요.</li>
          <li>시연 가게는 지어낸 이름이에요: {SHOPS.map((s) => s.name).join(', ')}.</li>
          <li>
            앱에서 모은 기록은 공개 자료와 따로 보여 줘요. 귀가 기록이 10건보다 적으면 수를 숨겨요.
          </li>
        </ul>
      </section>

      <section aria-labelledby="license-title">
        <h2 id="license-title">오픈소스와 글꼴</h2>
        <h3>글꼴</h3>
        <Licenses list={[FONT_PACKAGE]} />
        <p className={styles.dim}>
          제목은 Noto Serif KR(SIL Open Font License 1.1), 본문은 기기에 있는 글꼴이에요.
        </p>
        <h3>서비스에 쓰는 것</h3>
        <Licenses list={RUNTIME_PACKAGES} />
        <h3>만들고 검사할 때 쓰는 것</h3>
        <Licenses list={DEV_PACKAGES} />
        <p className={styles.dim}>
          직접 고른 패키지만 적었어요. 이 패키지들이 함께 설치하는 것은 빠져 있어요.
        </p>
      </section>

      <ReportNav place="아래" />
    </div>
  );
}

function Source({ id, name, rows }: { id: string; name: string; rows: [string, ReactNode][] }) {
  return (
    <article className={styles.source} data-testid={id}>
      <h3>{name}</h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function Licenses({ list }: { list: readonly PackageLicense[] }) {
  return (
    <ul className={styles.licenses}>
      {list.map((p) => (
        <li key={p.name}>
          <span>
            {p.name}
            <small>{p.role}</small>
          </span>
          <b>{p.license}</b>
        </li>
      ))}
    </ul>
  );
}
