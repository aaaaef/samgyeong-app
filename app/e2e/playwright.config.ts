// 사용자 반복 테스트 설정. 화면 판정용 설정과 따로 둔다.
// 실행: PORT=3001 npx playwright test -c e2e
import { defineConfig, type PlaywrightTestProject } from '@playwright/test';

const port = Number(process.env.PORT ?? 3001);
// Node 명령을 도중에 바꾸지 않게, 서버를 따로 켜 둔 때만 REUSE_SERVER=1을 준다
const reuse = process.env.REUSE_SERVER === '1';

const small = { browserName: 'chromium', viewport: { width: 360, height: 640 }, isMobile: true } as const;
// Windows의 WebKit이다. 실제 아이폰 Safari가 아니다
const iphone = { browserName: 'webkit', viewport: { width: 390, height: 844 }, isMobile: true } as const;
const large = { browserName: 'chromium', viewport: { width: 430, height: 932 }, isMobile: true } as const;

const screens = { small, iphone, large };
const perScreen = (name: string, file: string): PlaywrightTestProject[] =>
  Object.entries(screens).map(([screen, use]) => ({ name: `${name}-${screen}`, testMatch: file, use }));

export default defineConfig({
  testDir: '.',
  outputDir: '../out/e2e/playwright',
  retries: 0,
  workers: Number(process.env.WORKERS ?? 2),
  fullyParallel: true,
  forbidOnly: true,
  timeout: 120_000,
  expect: { timeout: 7_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    hasTouch: true,
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'l1', testMatch: 'l1.spec.ts' },
    { name: 'ac', testMatch: 'ac.spec.ts', use: small },
    ...perScreen('found', 'found.spec.ts'),
    ...perScreen('taps', 'taps.spec.ts'),
    { name: 'selfcheck', testMatch: 'selfcheck.spec.ts', use: small },
    ...perScreen('l2', 'people.spec.ts'),
    ...perScreen('l3', 'random.spec.ts').map((p) => ({ ...p, grep: new RegExp(`L3 ${p.name!.slice(3)} `) })),
    // 서버를 직접 켜고 끄는 검사. 따로 한 명으로 돌린다: OWN_SERVER=1 ... --project=server
    ...(process.env.OWN_SERVER === '1' ? [{ name: 'server', testMatch: 'server.spec.ts', use: small }] : []),
  ],
  webServer:
    process.env.OWN_SERVER === '1'
      ? undefined
      : {
          command: `npm run build && npm run start -- -p ${port}`,
          cwd: '..',
          url: `http://localhost:${port}`,
          timeout: 240_000,
          reuseExistingServer: reuse,
          env: { DEMO_DEFAULT: '0', PUBLIC_BASE_URL: 'https://samgyeong.example' },
        },
});
