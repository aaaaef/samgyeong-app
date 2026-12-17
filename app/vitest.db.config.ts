import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

// DB가 필요한 검사만 돌린다. DATABASE_URL의 DB 이름에 _test를 붙인 DB를 쓰고, 그 DB의 표는 매번 새로 만든다
const url = new URL(
  loadEnv('', fileURLToPath(new URL('.', import.meta.url)), 'DATABASE_URL').DATABASE_URL ??
    'postgres://localhost:5432/samgyeong',
);
if (!url.pathname.endsWith('_test')) url.pathname += '_test';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.db.test.ts'],
    globalSetup: ['src/server/testing/setupDb.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    env: { TZ: 'America/New_York', DATABASE_URL: url.href },
  },
});
