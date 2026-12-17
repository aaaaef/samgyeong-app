'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { usePublicBaseUrl } from './usePublicBaseUrl';
import { QrCode } from './QrCode';

/** 넓은 화면에서 지금 화면을 휴대폰으로 옮기는 QR (명세 F12) */
export function DesktopQr() {
  const base = usePublicBaseUrl();
  const pathname = usePathname();
  const params = new URLSearchParams(useSearchParams());
  // 이 QR은 가게에서 찍은 것이 아니므로 집계에 넣지 않는다
  if (pathname.startsWith('/s/')) params.set('entry', 'preview');
  const query = params.toString();
  const url = base ? `${base}${pathname}${query ? `?${query}` : ''}` : '';

  return (
    <aside className="desktop-qr" data-testid="desktop-qr" data-url={url}>
      <p className="desktop-qr-title">휴대폰으로 열기</p>
      {url && <QrCode value={url} size={160} label="지금 화면을 여는 QR" />}
      {url && (
        <p>{pathname.startsWith('/p/') ? '같은 통행첩이 열려요' : '새로 시작하는 화면이 열려요'}</p>
      )}
      {base === null && <p>배포 주소에서 쓸 수 있어요</p>}
    </aside>
  );
}
