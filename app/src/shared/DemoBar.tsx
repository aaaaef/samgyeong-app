'use client';

import {
  jumpDemoClock,
  resetDemoClock,
  useCurrentBellTarget,
  useDemoMode,
  useDisplayNow,
} from '@/contract/clock';
import { DEMO_SERVICE_DATE, serviceInstant } from '@/contract/serviceDay';

const two = (n: number) => String(n).padStart(2, '0');
const jumpTo = (min: number) => jumpDemoClock(serviceInstant(DEMO_SERVICE_DATE, min));

/** 시연 모드의 맨 위 막대 (명세 10번). 시연 영업일은 늘 12월 18일이다 */
export function DemoBar() {
  const demo = useDemoMode();
  const now = useDisplayNow();
  const bell = useCurrentBellTarget();
  if (!demo || !now) return null;

  const min = Math.floor((now.getTime() - serviceInstant(DEMO_SERVICE_DATE, 0)) / 60_000);
  const clock = `${min >= 1440 ? '다음 날 ' : ''}${two(Math.floor(min / 60) % 24)}:${two(min % 60)}`;

  return (
    <section className="demo-bar" data-testid="demo-bar" aria-label="시연 시각">
      <p data-testid="demo-clock" data-min={min}>
        시연 · 12월 18일 금요일 {clock}
      </p>
      <div className="demo-jumps">
        <button type="button" data-testid="demo-jump-start" onClick={resetDemoClock}>
          18:40
        </button>
        <button type="button" data-testid="demo-jump-2231" onClick={() => jumpTo(1351)}>
          22:31
        </button>
        {bell && (
          <button
            type="button"
            data-testid="demo-jump-bell"
            onClick={() =>
              jumpDemoClock(serviceInstant(bell.serviceDate, bell.groupLeaveMin) - 5_000)
            }
          >
            첫 종 5초 전
          </button>
        )}
        <button type="button" data-testid="demo-jump-0001" onClick={() => jumpTo(1441)}>
          다음 날 00:01
        </button>
      </div>
    </section>
  );
}
