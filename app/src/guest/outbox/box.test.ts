import { describe, expect, it } from 'vitest';
import { addItem, chooseSavedMe, deadline, EMPTY_BOX, MAX_ITEMS, parseBox, prune, settleRejected, settleSent, type Outbox, type PassItem, type ReturnItem } from './box';

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-17T21:00:00+09:00');
const pass = (key: string, isDemo = false): PassItem => ({
  kind: 'pass',
  firstTriedAt: T0,
  request: {
    idempotencyKey: key,
    hub: 'konkuk',
    shopId: null,
    serviceDate: isDemo ? '2026-12-18' : '2026-12-17',
    walkMin: 5,
    members: ['daehwa'],
    isDemo,
  },
});
const ret = (key: string): ReturnItem => ({
  kind: 'return',
  request: { idempotencyKey: key, serviceDate: '2026-12-17', hub: 'konkuk', region: 'goyang', leaveMin: 1388 },
});
const box = (...items: Outbox['items']): Outbox => ({ ...EMPTY_BOX, items });

describe('보낼 목록', () => {
  it('일반 요청은 영업일 다음 날 06:00, 시연 요청은 처음 시도하고 24시간이 기한이다', () => {
    const close = Date.parse('2026-12-18T06:00:00+09:00');
    expect(deadline(pass('a'))).toBe(close);
    expect(deadline(ret('b'))).toBe(close);
    expect(deadline(pass('c', true))).toBe(T0 + 24 * HOUR);
  });

  it('기한이 되면 빼고, 통행첩이었으면 알린다', () => {
    const b = box(pass('a'), ret('b'), pass('c', true));
    const close = deadline(pass('a'));
    expect(prune(b, close - 1)).toBe(b);
    expect(prune(b, close)).toEqual({ ...box(pass('c', true)), lost: true });
    expect(prune(box(ret('b')), close)).toEqual(box());
  });

  it('20개까지만 넣고, 먼저 넣은 것을 밀어내지 않는다', () => {
    let b = EMPTY_BOX;
    for (let i = 0; i < MAX_ITEMS; i++) b = addItem(b, pass(`k${i}`))!;
    expect(b.items).toHaveLength(20);
    expect(addItem(b, pass('one-more'))).toBeNull();
  });

  it('보낸 통행첩은 링크로 남고, 귀가 기록은 아무것도 남지 않는다', () => {
    const saved = { token: 't', hub: 'konkuk', expiresAt: '2026-12-18T06:00:00+09:00' };
    const b = settleSent(box(pass('a'), ret('b')), 'a', saved as never);
    expect(b.items).toEqual([ret('b')]);
    expect(b.saved).toEqual([{ key: 'a', ...saved, seen: false }]);
    expect(settleSent(b, 'b', null)).toEqual({ ...b, items: [] });
    expect(prune(b, Date.parse(saved.expiresAt)).saved).toEqual([]);
  });

  it('다른 탭이 이미 열어 본 통행첩은 다시 알리지 않는다', () => {
    const entry = { key: 'a', token: 't', hub: 'konkuk' as const, expiresAt: '2026-12-18T06:00:00+09:00', seen: true };
    const b = settleSent({ ...box(pass('a')), saved: [entry] }, 'a', entry as never);
    expect(b).toEqual({ ...EMPTY_BOX, saved: [entry] });
  });

  it('고른 사람은 저장된 통행첩으로 이어지고, 먼저 고른 사람을 덮어쓰지 않는다', () => {
    const reply = { token: 't', hub: 'konkuk', expiresAt: '2026-12-18T06:00:00+09:00' } as never;
    const b = settleSent(box({ ...pass('a'), me: 'bupyeong' }), 'a', reply, 'bupyeong');
    expect(b.saved[0]!.me).toBe('bupyeong');
    expect(parseBox(JSON.stringify(b))).toEqual(b);
    const changed = chooseSavedMe(b, 't', 'seohyeon');
    expect(changed.saved[0]!.me).toBe('seohyeon');
    expect(settleSent(changed, 'a', reply, 'bupyeong').saved[0]!.me).toBe('seohyeon');
    expect(chooseSavedMe(b, 'other', 'seohyeon')).toBe(b);
  });

  it('고른 사람이 없거나 모르는 역이어도 요청과 링크를 버리지 않는다', () => {
    const link = { key: 'a', token: 't', hub: 'konkuk', expiresAt: '2026-12-18T06:00:00+09:00', seen: false };
    const old = { items: [pass('b')], saved: [link], lost: false };
    expect(parseBox(JSON.stringify(old))).toEqual(old);
    const strange = { items: [{ ...pass('b'), me: 'nowhere' }], saved: [{ ...link, me: 3 }], lost: false };
    expect(parseBox(JSON.stringify(strange))).toEqual(old);
  });

  it('거절된 통행첩만 알린다', () => {
    expect(settleRejected(box(pass('a')), pass('a')).lost).toBe(true);
    expect(settleRejected(box(ret('b')), ret('b')).lost).toBe(false);
  });

  it('저장한 요청을 그대로 다시 읽고, 망가진 값은 버린다', () => {
    const b = box(pass('a', true), ret('b'));
    expect(parseBox(JSON.stringify(b))).toEqual(b);
    for (const raw of [null, '', '{', 'null', '[]', '{"items":3}']) {
      expect(parseBox(raw)).toEqual(EMPTY_BOX);
    }
    const broken = { items: [{ kind: 'pass' }, { ...pass('x'), firstTriedAt: null }, ret('ok')] };
    expect(parseBox(JSON.stringify(broken)).items).toEqual([ret('ok')]);
  });
});
