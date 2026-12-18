'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { usePublicBaseUrl } from './usePublicBaseUrl';
import { QrCode } from './QrCode';

const QR_MAX_BYTES = 2331;

/** 넓은 화면에서 지금 화면을 휴대폰으로 옮기는 QR (명세 F12) */
export function DesktopQr() {
  const base = usePublicBaseUrl();
  const pathname = usePathname();
  const params = new URLSearchParams(useSearchParams());
  // 이 QR은 가게에서 찍은 것이 아니므로 집계에 넣지 않는다
  if (pathname.startsWith('/s/')) params.set('entry', 'preview');
  const query = params.toString();
  const url = base ? `${base}${pathname}${query ? `?${query}` : ''}` : '';
  // QR(오류 정정 M)에 담을 수 있는 가장 긴 내용. 넘으면 그리다 오류가 나므로 안내로 바꾼다
  const fits = new TextEncoder().encode(url).length <= QR_MAX_BYTES;

  return (
    <aside className="desktop-qr" data-testid="desktop-qr" data-url={url}>
      <p className="desktop-qr-title">휴대폰으로 열기</p>
      {url && fits && <QrCode value={url} size={160} label="지금 화면을 여는 QR" />}
      {url && !fits && <p>주소가 길어 QR로 옮길 수 없어요</p>}
      {url && fits && (
        <p>{pathname.startsWith('/p/') ? '같은 통행첩이 열려요' : '새로 시작하는 화면이 열려요'}</p>
      )}
      {base === null && <p>배포 주소에서 쓸 수 있어요</p>}
    </aside>
  );
}
