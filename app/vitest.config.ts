import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts', 'tests/acceptance/**/*.test.ts'],
    // DB가 필요한 검사는 npm run test:db로 따로 돌린다
    exclude: [...configDefaults.exclude, '**/*.db.test.ts'],
    // 한국이 아닌 시간대에서 돌려 기기 시간대에 기대는 계산을 잡아낸다 (명세 C4)
    env: { TZ: 'America/New_York' },
  },
});
