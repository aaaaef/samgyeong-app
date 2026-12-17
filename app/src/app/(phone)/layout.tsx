import { Suspense, type ReactNode } from 'react';
import { OutboxSync } from '@/guest/outbox/OutboxSync';
import { AboutLink } from '@/shared/AboutLink';
import { DemoBar } from '@/shared/DemoBar';
import { DesktopQr } from '@/shared/DesktopQr';
import { RouteSync } from '@/shared/RouteSync';

/** S1~S4, S6~S8이 함께 쓰는 휴대폰 틀. S5는 인쇄 화면이라 쓰지 않는다 */
export default function PhoneLayout({ children }: { children: ReactNode }) {
  return (
    <div className="stage">
      <div className="phone" data-testid="phone-frame">
        <div className="phone-scroll" id="phone-scroll">
          <DemoBar />
          <OutboxSync />
          <main>{children}</main>
          <AboutLink />
        </div>
      </div>
      <Suspense>
        <DesktopQr />
        <RouteSync />
      </Suspense>
    </div>
  );
}
