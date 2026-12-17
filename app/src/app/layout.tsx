import '@fontsource/noto-serif-kr/700.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { DoubleTapGuard } from '@/shared/DoubleTapGuard';
import { EmptyScreenGuard } from '@/shared/EmptyScreenGuard';
import { RegisterServiceWorker } from '@/shared/RegisterServiceWorker';
import { usableBaseUrl } from '@/shared/publicUrl';

const base = usableBaseUrl(process.env.PUBLIC_BASE_URL);

export const metadata: Metadata = {
  ...(base ? { metadataBase: new URL(base) } : {}),
  title: { default: '삼경 三更', template: '%s · 삼경' },
  description: '귀가역을 고르면 다 같이 가장 오래 있을 수 있는 동네를 알려 줘요.',
  // 통행첩 주소를 아는 사람은 누구나 통행첩을 본다. 어느 요청에도 화면 주소를 싣지 않는다
  referrer: 'no-referrer',
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-180.png' },
  appleWebApp: { capable: true, title: '삼경', statusBarStyle: 'black' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1d2642',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // 두 값은 빌드할 때 정해진다. contract/clock.ts와 shared/publicUrl.ts가 읽는다
    <html
      lang="ko"
      data-demo-default={process.env.DEMO_DEFAULT === '1' ? '1' : '0'}
      data-public-base-url={base ?? ''}
    >
      <body>
        <RegisterServiceWorker />
        <DoubleTapGuard />
        <EmptyScreenGuard />
        {children}
      </body>
    </html>
  );
}
