import { hubName, HUBS } from '@/contract/places';
import type { HubId, HubResult } from '@/contract/types';
import styles from './home.module.css';
import { timeText } from './words';

/** 실제 방향만 살린 약도다. 거리는 맞지 않는다 */
const SPOTS: Record<HubId, { x: number; y: number }> = {
  hongdae: { x: 44, y: 66 },
  jongno3ga: { x: 128, y: 28 },
  euljiro3ga: { x: 150, y: 100 },
  seongsu: { x: 220, y: 48 },
  konkuk: { x: 284, y: 92 },
  gangnam: { x: 196, y: 182 },
};

/** 번화가 6곳의 밤. 같은 내용이 아래 순위에 글로 있으므로 읽어 주기에서는 뺀다 */
export function HubMap({ results }: { results: HubResult[] | null }) {
  return (
    <svg className={styles.map} viewBox="0 0 328 240" aria-hidden="true">
      <path
        className={styles.river}
        d="M-10 146 C 40 150 70 176 118 174 S 190 142 232 146 S 296 166 340 160"
      />
      <text className={styles.riverName} x="34" y="156">
        한강
      </text>
      {/* 2호선. 종로3가만 이 선 밖에 있다 */}
      <path
        className={styles.line2}
        d="M44 66 C 70 88 110 100 150 100 C 184 100 190 52 220 48 C 254 46 270 72 284 92 C 300 130 300 178 196 182 C 110 188 20 200 22 130 C 22 100 30 80 44 66 Z"
      />
      {HUBS.map(({ id }) => {
        const { x, y } = SPOTS[id];
        const r = results?.find((h) => h.hub === id);
        const known = r?.groupLeaveMin ?? null;
        const top = r?.rank === 1;
        const state = top ? styles.spotTop : r && known === null ? styles.spotUnknown : styles.spot;
        return (
          <g key={id} className={state} transform={`translate(${x} ${y})`}>
            {top && <circle className={styles.halo} r="24" />}
            {top && <circle className={styles.halo} r="19" />}
            <circle className={styles.lamp} r={r ? 13 : 6} />
            {r && (
              <text className={styles.lampRank} y="5">
                {r.rank ?? '?'}
              </text>
            )}
            <text className={styles.spotName} y={r ? 28 : 22}>
              {hubName(id)}
            </text>
            {r && (
              <text className={known === null ? styles.spotName : styles.spotTime} y={top ? 48 : 45}>
                {known === null ? '막차 미확인' : timeText(known)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
