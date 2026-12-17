import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // 개발 표시 단추가 360px 화면의 아래쪽 버튼을 가리지 않게 한다
  devIndicators: false,
};

export default config;
