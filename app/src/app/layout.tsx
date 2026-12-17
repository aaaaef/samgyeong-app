import '@fontsource/noto-serif-kr/700.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { RegisterServiceWorker } from '@/shared/RegisterServiceWorker';
import { usableBaseUrl } from '@/shared/publicUrl';

const base = usableBaseUrl(process.env.PUBLIC_BASE_URL);

export const metadata: Metadata = {
  ...(base ? { metadataBase: new URL(base) } : {}),
  title: { default: '삼경 三更', template: '%s · 삼경' },
  description: '귀가역을 고르면 다 같이 가장 오래 있을 수 있는 동네를 알려 줘요.',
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
        {children}
      </body>
    </html>
  );
}
