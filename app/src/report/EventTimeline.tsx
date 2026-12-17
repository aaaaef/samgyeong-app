import type { ServiceMin } from '@/contract/types';
import { timeText } from './report';
import styles from './report.module.css';

const FROM = 1350; // 22:30
const TO = 1470; // 다음 날 00:30
const TICKS = [1350, 1380, 1410, 1440, 1470];

const at = (min: ServiceMin) => ((Math.min(Math.max(min, FROM), TO) - FROM) / (TO - FROM)) * 100;

export interface DirectionTime {
  dir: string;
  lastMin: ServiceMin | null;
  leaveMin: ServiceMin | null;
  stays: boolean;
}

/**
 * 막차 시간축. 나갈 시각(동그라미)이 행사 띠의 오른쪽 끝보다 왼쪽이면 끝까지 있을 수 없다.
 * 줄마다 시각과 가능 여부를 글자로도 쓴다.
 */
export function EventTimeline({
  times,
  startMin,
  endMin,
}: {
  times: DirectionTime[];
  startMin: ServiceMin;
  endMin: ServiceMin;
}) {
  const shown = endMin > FROM;
  return (
    <div className={styles.timeline} data-testid="event-timeline">
      <ul className={styles.legend} aria-hidden="true">
        <li>
          <i className={styles.keyEvent} /> 행사 시간
        </li>
        <li>
          <i className={styles.keyLeave} /> 나갈 시각
        </li>
        <li>
          <i className={styles.keyLast} /> 막차
        </li>
      </ul>
      <div className={styles.lanes}>
        <div className={styles.plot} aria-hidden="true">
          {TICKS.map((t) => (
            <i key={t} className={styles.tick} style={{ left: `${at(t)}%` }} />
          ))}
          {shown && (
            <i
              className={styles.eventBand}
              style={{ left: `${at(startMin)}%`, width: `${at(endMin) - at(startMin)}%` }}
            />
          )}
        </div>
        <ul>
          {times.map((t) => (
            <li key={t.dir} data-stays={t.stays}>
              <span className={styles.dir}>{t.dir}</span>
              <span className={styles.lane} aria-hidden="true">
                {t.lastMin !== null && t.leaveMin !== null && t.leaveMin >= FROM && (
                  <>
                    <i
                      className={styles.walk}
                      style={{
                        left: `${at(t.leaveMin)}%`,
                        width: `${at(t.lastMin) - at(t.leaveMin)}%`,
                      }}
                    />
                    <i className={styles.last} style={{ left: `${at(t.lastMin)}%` }} />
                    <i className={styles.leave} style={{ left: `${at(t.leaveMin)}%` }} />
                  </>
                )}
              </span>
              <span className={styles.state}>
                {t.leaveMin === null ? (
                  '확인 중'
                ) : (
                  <>
                    <b>{timeText(t.leaveMin)}</b>
                    <small>{t.stays ? '✓ 끝까지' : '✕ 먼저'}</small>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className={styles.ticks} aria-hidden="true">
          {TICKS.filter((_, i) => i % 2 === 0).map((t) => (
            <span key={t} style={{ left: `${at(t)}%` }}>
              {/* 좁은 눈금에서는 '다음 날'을 윗줄로 올린다 */}
              {t >= 1440 && <small>다음 날</small>}
              {timeText(t).replace('다음 날 ', '')}
            </span>
          ))}
        </div>
      </div>
      {!shown && (
        <p className={styles.offAxis}>이 행사는 {timeText(endMin)}에 끝나서 시간축보다 앞이에요.</p>
      )}
    </div>
  );
}
