import { defineConfig } from '@playwright/test';

// 워크스페이스마다 포트를 다르게 쓴다. 예: PORT=3001 npm run test:acceptance
const port = Number(process.env.PORT ?? 3100);

export default defineConfig({
  // 판정용은 tests/acceptance/, 작업자가 만든 화면 검사는 자기 폴더의 src/**/*.spec.ts
  testDir: '.',
  testMatch: ['tests/acceptance/**/*.spec.ts', 'src/**/*.spec.ts'],
  retries: 0,
  workers: 2,
  forbidOnly: true,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: 'chromium',
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    // 막차표를 바꿔 끼우는 검사가 서비스 워커 캐시에 가로막히지 않게 한다
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run build && npm run start -- -p ${port}`,
    url: `http://localhost:${port}`,
    timeout: 240_000,
    reuseExistingServer: false,
    // 두 값은 빌드할 때 화면에 들어간다. 시연 여부는 각 검사가 ?demo=로 정한다
    env: { DEMO_DEFAULT: '0', PUBLIC_BASE_URL: 'https://samgyeong.example' },
  },
});
