import { useEffect, useRef, type KeyboardEvent } from 'react';
import { REGION_NAMES, STATIONS } from '@/contract/places';
import type { StationId } from '@/contract/types';
import styles from './shop.module.css';

interface Props {
  onPick(station: StationId): void;
  onClose(): void;
}

/** 귀가역 15곳. 엄지가 닿는 아래쪽에 한 번에 다 보이게 편다. 고르면 바로 추가된다 */
export function StationPicker({ onPick, onClose }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => sheet.current?.focus(), []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    if (e.key !== 'Tab') return;
    // 열려 있는 동안 초점이 뒤 화면으로 빠지지 않게 한다
    const buttons = [...sheet.current!.querySelectorAll('button')];
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    if (document.activeElement === edge || (e.shiftKey && document.activeElement === sheet.current)) {
      e.preventDefault();
      (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
    }
  };

  return (
    <div className={styles.overlay} onKeyDown={onKeyDown}>
      <div className={styles.backdrop} onClick={onClose} />
      <div
        ref={sheet}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="picker-title"
        tabIndex={-1}
      >
        <div className={styles.sheetHead}>
          <h2 id="picker-title">어느 역으로 돌아가나요?</h2>
          <button type="button" className={styles.sheetClose} onClick={onClose}>
            닫기
          </button>
        </div>
        <p className={styles.sheetNote}>막차를 직접 확인한 역만 있어요</p>
        <ul className={styles.stations}>
          {STATIONS.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                data-testid={`station-option-${s.id}`}
                onClick={() => onPick(s.id)}
              >
                <strong>{s.name}</strong>
                <span>{REGION_NAMES[s.region]}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
