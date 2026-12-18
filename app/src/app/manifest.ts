import type { MetadataRoute } from 'next';
import { START_HREF } from '@/contract/links';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '삼경 三更',
    short_name: '삼경',
    // 홈 화면 앱도 대문에서 시작한다 (명세 2.25)
    start_url: START_HREF,
    display: 'standalone',
    background_color: '#1d2642',
    theme_color: '#1d2642',
    lang: 'ko',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
