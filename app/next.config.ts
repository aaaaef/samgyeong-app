import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // 개발 표시 단추가 360px 화면의 아래쪽 버튼을 가리지 않게 한다
  devIndicators: false,
  // 통행첩 주소를 Referer에 싣지 않는다. layout.tsx의 메타 태그는 스타일과 스크립트를 받기 시작한 뒤에야
  // 읽히므로 머리글로도 알린다. 메타 태그는 서비스 워커가 머리글 없이 다시 만드는 저장본에 쓴다
  headers: async () => [
    { source: '/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
  ],
};

export default config;
