import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TIMETABLE_URL } from '@/contract/data';
import { shopHref, START_HREF } from '@/contract/links';
import { SHOPS } from '@/contract/places';

// sw.js는 묶지 않는 파일이라 contract를 import하지 못한다. 여기서 어긋남을 잡는다
const sw = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

describe('sw.js의 고정 목록', () => {
  it('막차표 주소가 contract와 같다', () => {
    expect(sw).toContain(`const TIMETABLE = '${TIMETABLE_URL}';`);
  });
  it('첫 화면, 대문, 만들기, 모든 시연 가게를 미리 받는다', () => {
    const paths = ['/', START_HREF, '/make', ...SHOPS.map((s) => shopHref(s.id))];
    expect(sw).toContain(`const SCREEN_PATHS = [${paths.map((p) => `'${p}'`).join(', ')}];`);
  });
});
