import { describe, expect, it } from 'vitest';
import { durationText, instantText, peopleOf, shareText, withTopic, type Timed } from './text';

const t = (station: Timed['station'], lastMin: number, spare = 20): Timed => ({
  station,
  lastMin,
  leaveMin: lastMin - spare,
});

describe('글과 조사', () => {
  it('공유 글은 명세 S2의 예시와 같다', () => {
    const members = [t('seohyeon', 1411), t('daehwa', 1408), t('bupyeong', 1411)];
    expect(shareText('konkuk', members, 'https://example.test/p/x')).toBe(
      [
        '[삼경] 건대입구에서 만나요',
        '23:08 대화행 (막차 23:28)',
        '23:11 서현행 (막차 23:31)',
        '23:11 부평행 (막차 23:31)',
        '평일 지하철 막차 기준',
        'https://example.test/p/x',
      ].join('\n'),
    );
  });

  it('링크가 없으면 마지막 줄을 뺀다', () => {
    expect(shareText('konkuk', [t('daehwa', 1408)], null).split('\n').at(-1)).toBe(
      '평일 지하철 막차 기준',
    );
  });

  it('AC-11 자정을 넘는 막차는 다음 날로 쓴다', () => {
    expect(shareText('hongdae', [t('sau', 1448, 21)], null)).toContain(
      '23:47 사우행 (막차 다음 날 00:08)',
    );
  });

  it('같은 역은 한 줄로 묶고 이른 순서로 늘어놓는다', () => {
    const people = peopleOf([t('seohyeon', 1411), t('suwon', 1383), t('suwon', 1383)]);
    expect(people.map((p) => p.label)).toEqual(['수원행 2명', '서현행']);
  });

  it('남은 시간과 순간, 조사', () => {
    expect([72, 60, 12, 0, 1500].map(durationText)).toEqual([
      '1시간 12분',
      '1시간',
      '12분',
      '0분',
      '25시간',
    ]);
    expect(instantText(Date.parse('2026-12-19T06:00:00+09:00'))).toBe('12월 19일 06:00');
    expect([withTopic('대화'), withTopic('기흥')]).toEqual(['대화는', '기흥은']);
  });
});
