import type { StationId } from '@/contract/types';
import styles from './guest.module.css';
import { timeText, type Person } from './text';

interface Props {
  people: Person[];
  me: StationId;
  /** 통행첩을 보내는 중이다. 보이는 사람과 저장되는 사람이 달라지지 않게 막는다 */
  disabled?: boolean;
  onChoose(station: StationId): void;
}

/** 사람별 인정 종과 막차. 한 줄을 누르면 '나는 누구'가 바뀐다 */
export function PeopleChoice({ people, me, disabled, onChoose }: Props) {
  return (
    <fieldset className={styles.people} disabled={disabled}>
      <legend>나는 누구</legend>
      {people.map((p) => (
        <label key={p.station} className={styles.person} data-testid={`person-${p.station}`}>
          <input
            type="radio"
            name="me"
            value={p.station}
            checked={p.station === me}
            onChange={() => onChoose(p.station)}
          />
          <span className={styles.personName}>
            <strong>{p.label}</strong>
            <small data-testid={`last-${p.station}`} data-min={p.lastMin}>
              막차 {timeText(p.lastMin)}
            </small>
          </span>
          <span
            className={styles.personTime}
            data-testid={`leave-${p.station}`}
            data-min={p.leaveMin}
          >
            {timeText(p.leaveMin)}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
